import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import request, { type Response } from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { createAuth } from "../src/modules/auth/auth.js";
import { requireRoles } from "../src/middleware/authorize.js";
import { errorHandler } from "../src/lib/errors.js";
import { readAuthConfig } from "../src/lib/config.js";
import { prisma } from "../src/lib/prisma.js";
import express from "express";
const config = {
  secret: randomBytes(48).toString("hex"),
  issuer: "auth-tests",
  audience: "auth-tests",
  ttl: 900,
};
test("authentication and database-backed authorization", async (t) => {
  assert.equal(process.env.NODE_ENV, "development");
  const password = process.env.SEED_PASSWORD;
  assert(password);
  const app = createApp(prisma, config);
  const original = await prisma.user.findUniqueOrThrow({
    where: { email: "requester@aegiscore.example" },
    include: { roles: true },
  });
  const approver = await prisma.user.findUniqueOrThrow({
    where: { email: "approver-one@aegiscore.example" },
  });
  let requesterToken = "";
  let approverToken = "";
  let adminToken = "";
  try {
    await t.test("successful login and safe response", async () => {
      for (const [name, save] of [
        [
          "requester",
          (v: string) => {
            requesterToken = v;
          },
        ],
        [
          "approver-one",
          (v: string) => {
            approverToken = v;
          },
        ],
        [
          "admin",
          (v: string) => {
            adminToken = v;
          },
        ],
      ] as const) {
        const res: Response = await request(app)
          .post("/api/v1/auth/login")
          .send({
            email: `${name}@aegiscore.example`,
            password,
            roles: ["ADMIN"],
          })
          .expect(200);
        save(res.body.accessToken);
        assert.equal(res.headers["cache-control"], "no-store");
        assert(!JSON.stringify(res.body).includes("passwordHash"));
        assert(!JSON.stringify(res.body).includes(password));
      }
    });
    await t.test(
      "incorrect password and unknown email return identical errors",
      async () => {
        const wrong = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: original.email, password: "incorrect" })
          .expect(401);
        const unknown = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "unknown@aegiscore.example", password })
          .expect(401);
        assert.deepEqual(wrong.body, unknown.body);
      },
    );
    await t.test("missing credentials and malformed JSON", async () => {
      await request(app).post("/api/v1/auth/login").send({}).expect(400);
      await request(app)
        .post("/api/v1/auth/login")
        .set("Content-Type", "application/json")
        .send("{")
        .expect(400);
    });
    await t.test("missing invalid and expired tokens", async () => {
      await request(app).get("/api/v1/users/me").expect(401);
      await request(app)
        .get("/api/v1/users/me")
        .auth("invalid", { type: "bearer" })
        .expect(401);
      const expired = jwt.sign({}, config.secret, {
        subject: original.id,
        issuer: config.issuer,
        audience: config.audience,
        expiresIn: -1,
      });
      await request(app)
        .get("/api/v1/users/me")
        .auth(expired, { type: "bearer" })
        .expect(401);
      const wrongAudience = jwt.sign({}, config.secret, {
        subject: original.id,
        issuer: config.issuer,
        audience: "other",
        expiresIn: 900,
      });
      await request(app)
        .get("/api/v1/users/me")
        .auth(wrongAudience, { type: "bearer" })
        .expect(401);
    });
    await t.test(
      "requester approver admin and multiple-role permissions",
      async () => {
        const harness = express();
        const auth = createAuth(prisma, config);
        for (const role of ["REQUESTER", "APPROVER", "ADMIN"] as const)
          harness.get(
            `/${role}`,
            auth.authenticate,
            requireRoles(role),
            (_req, res) => {
              res.json({ ok: true });
            },
          );
        harness.use(errorHandler);
        for (const [token, allowed] of [
          [requesterToken, ["REQUESTER"]],
          [approverToken, ["APPROVER"]],
          [adminToken, ["ADMIN", "REQUESTER"]],
        ] as const) {
          for (const role of ["REQUESTER", "APPROVER", "ADMIN"])
            await request(harness)
              .get(`/${role}`)
              .auth(token, { type: "bearer" })
              .expect(
                (allowed as readonly string[]).includes(role) ? 200 : 403,
              );
        }
        await request(app)
          .get("/api/v1/users")
          .auth(requesterToken, { type: "bearer" })
          .expect(403);
        await request(app)
          .get("/api/v1/users")
          .auth(approverToken, { type: "bearer" })
          .expect(403);
        const users = await request(app)
          .get("/api/v1/users")
          .auth(adminToken, { type: "bearer" })
          .expect(200);
        assert(!JSON.stringify(users.body).includes("passwordHash"));
      },
    );
    await t.test(
      "admin role updates take effect for already-issued tokens",
      async () => {
        await request(app)
          .put(`/api/v1/users/${original.id}/roles`)
          .auth(requesterToken, { type: "bearer" })
          .send({ roles: ["ADMIN"] })
          .expect(403);
        await request(app)
          .put(`/api/v1/users/${original.id}/roles`)
          .auth(adminToken, { type: "bearer" })
          .send({ roles: ["NOT_A_ROLE"] })
          .expect(400);
        await request(app)
          .put(`/api/v1/users/${original.id}/roles`)
          .auth(adminToken, { type: "bearer" })
          .send({ roles: ["APPROVER"] })
          .expect(200);
        const me = await request(app)
          .get("/api/v1/users/me")
          .auth(requesterToken, { type: "bearer" })
          .expect(200);
        assert.deepEqual(me.body.user.roles, ["APPROVER"]);
      },
    );
    await t.test("inactive user denied login and existing token", async () => {
      await prisma.user.update({
        where: { id: original.id },
        data: { isActive: false },
      });
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: original.email, password })
        .expect(401);
      await request(app)
        .get("/api/v1/users/me")
        .auth(requesterToken, { type: "bearer" })
        .expect(401);
    });
    await t.test("configuration rejects missing or weak secrets", () => {
      assert.throws(() => readAuthConfig({}));
      assert.throws(() => readAuthConfig({ JWT_SECRET: "short" }));
      assert.throws(() =>
        readAuthConfig({
          JWT_SECRET: config.secret,
          JWT_ISSUER: "i",
          JWT_AUDIENCE: "a",
          JWT_TTL_SECONDS: "0",
        }),
      );
    });
  } finally {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: original.id },
        data: { isActive: original.isActive },
      });
      await tx.userRole.deleteMany({ where: { userId: original.id } });
      await tx.userRole.createMany({
        data: original.roles.map((r) => ({
          userId: r.userId,
          roleId: r.roleId,
        })),
      });
    });
    await prisma.$disconnect();
  }
});
