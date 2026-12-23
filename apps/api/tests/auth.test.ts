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
import { demoUsers } from "../src/lib/demo-users.js";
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
  const adminOriginal = await prisma.user.findUniqueOrThrow({
    where: { email: "admin@aegiscore.example" },
    include: { roles: true },
  });
  const approver = await prisma.user.findUniqueOrThrow({
    where: { email: "approver-one@aegiscore.example" },
  });
  const demoAdmins = await prisma.user.findMany({
    where: {
      email: {
        in: demoUsers
          .filter((profile) => profile.role === "ADMIN")
          .map((profile) => profile.email),
      },
    },
    select: { id: true, isActive: true },
  });
  let requesterToken = "";
  let approverToken = "";
  let adminToken = "";
  try {
    // Keep this suite's legacy last-admin scenario deterministic while preserving
    // and restoring the active demo-admin state from the isolated test database.
    for (const demoAdmin of demoAdmins)
      await prisma.user.update({
        where: { id: demoAdmin.id },
        data: { isActive: false },
      });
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
        assert.equal(typeof users.body.users[0].isActive, "boolean");
        await request(app).get("/api/v1/admin/overview").expect(401);
        await request(app).get("/api/v1/audit").expect(401);
        for (const token of [requesterToken, approverToken]) {
          await request(app)
            .get("/api/v1/admin/overview")
            .auth(token, { type: "bearer" })
            .expect(403);
          await request(app)
            .get("/api/v1/audit")
            .auth(token, { type: "bearer" })
            .expect(403);
        }
        const overview = await request(app)
          .get("/api/v1/admin/overview")
          .auth(adminToken, { type: "bearer" })
          .expect(200);
        assert.equal(overview.body.totalRequests, await prisma.request.count());
        assert.equal(
          overview.body.pendingRequests,
          await prisma.request.count({ where: { status: "PENDING" } }),
        );
        assert.equal(
          overview.body.activeUsers,
          await prisma.user.count({ where: { isActive: true } }),
        );
        const auditFixture = await prisma.auditEvent.findFirstOrThrow({
          where: { stage: { not: null } },
          include: { request: true },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        });
        const eventState = auditFixture.newState as { status?: string };
        const eventDate = auditFixture.occurredAt.toISOString().slice(0, 10);
        const filtered = await request(app)
          .get(
            `/api/v1/audit?category=${encodeURIComponent(auditFixture.request.category)}&stage=${auditFixture.stage}&state=${eventState.status}&date=${eventDate}`,
          )
          .auth(adminToken, { type: "bearer" })
          .expect(200);
        assert(
          filtered.body.events.some(
            (event: { id: string }) => event.id === auditFixture.id,
          ),
        );
        const dateRange = await request(app)
          .get(`/api/v1/audit?from=${eventDate}&to=${eventDate}`)
          .auth(adminToken, { type: "bearer" })
          .expect(200);
        assert(
          dateRange.body.events.some(
            (event: { id: string }) => event.id === auditFixture.id,
          ),
        );
        await request(app)
          .get("/api/v1/audit?stage=3")
          .auth(adminToken, { type: "bearer" })
          .expect(400);
        await request(app)
          .get("/api/v1/audit?from=2026-03-03&to=2026-03-02")
          .auth(adminToken, { type: "bearer" })
          .expect(400);
        await request(app)
          .get("/api/v1/audit?from=2026-03-02")
          .auth(adminToken, { type: "bearer" })
          .expect(400);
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
    await t.test(
      "last admin self-removal is rejected and role updates preserving admin succeed",
      async () => {
        await request(app)
          .put(`/api/v1/users/${adminOriginal.id}/roles`)
          .auth(adminToken, { type: "bearer" })
          .send({ roles: ["REQUESTER"] })
          .expect(409)
          .expect((res) =>
            assert.equal(res.body.error.code, "LAST_ACTIVE_ADMIN"),
          );
        await request(app)
          .put(`/api/v1/users/${adminOriginal.id}/roles`)
          .auth(adminToken, { type: "bearer" })
          .send({ roles: ["ADMIN", "REQUESTER"] })
          .expect(200);
      },
    );
    await t.test(
      "another admin can remove a role and concurrent removals preserve one admin",
      async () => {
        await prisma.user.update({
          where: { id: original.id },
          data: { isActive: true },
        });
        await request(app)
          .put(`/api/v1/users/${original.id}/roles`)
          .auth(adminToken, { type: "bearer" })
          .send({ roles: ["ADMIN"] })
          .expect(200);
        const other = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: original.email, password })
          .expect(200);
        await request(app)
          .put(`/api/v1/users/${adminOriginal.id}/roles`)
          .auth(other.body.accessToken, { type: "bearer" })
          .send({ roles: ["REQUESTER"] })
          .expect(200);
        await request(app)
          .put(`/api/v1/users/${original.id}/roles`)
          .auth(other.body.accessToken, { type: "bearer" })
          .send({ roles: [] })
          .expect(409);
        await request(app)
          .put(`/api/v1/users/${adminOriginal.id}/roles`)
          .auth(other.body.accessToken, { type: "bearer" })
          .send({ roles: ["ADMIN", "REQUESTER"] })
          .expect(200);
        const results = await Promise.all([
          request(app)
            .put(`/api/v1/users/${adminOriginal.id}/roles`)
            .auth(adminToken, { type: "bearer" })
            .send({ roles: ["REQUESTER"] }),
          request(app)
            .put(`/api/v1/users/${original.id}/roles`)
            .auth(other.body.accessToken, { type: "bearer" })
            .send({ roles: ["REQUESTER"] }),
        ]);
        assert.equal(results.filter((r) => r.status === 200).length, 1);
        assert(results.every((r) => [200, 403, 409].includes(r.status)));
        assert.equal(
          await prisma.user.count({
            where: {
              isActive: true,
              roles: { some: { role: { name: "ADMIN" } } },
            },
          }),
          1,
        );
      },
    );
    await t.test(
      "logout revokes only the presented token and cleans expired records",
      async () => {
        const first = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: approver.email, password })
          .expect(200);
        const second = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: approver.email, password })
          .expect(200);
        assert.notEqual(first.body.accessToken, second.body.accessToken);
        await request(app).post("/api/v1/auth/logout").expect(401);
        await request(app)
          .post("/api/v1/auth/logout")
          .auth("invalid", { type: "bearer" })
          .expect(401);
        const expired = jwt.sign({}, config.secret, {
          subject: approver.id,
          issuer: config.issuer,
          audience: config.audience,
          expiresIn: -1,
        });
        await request(app)
          .post("/api/v1/auth/logout")
          .auth(expired, { type: "bearer" })
          .expect(401);
        const staleHash = randomBytes(32).toString("hex");
        await prisma.revokedToken.create({
          data: { tokenHash: staleHash, expiresAt: new Date(0) },
        });
        await request(app)
          .post("/api/v1/auth/logout")
          .auth(first.body.accessToken, { type: "bearer" })
          .expect(204);
        assert.equal(
          await prisma.revokedToken.findUnique({
            where: { tokenHash: staleHash },
          }),
          null,
        );
        await request(app)
          .get("/api/v1/users/me")
          .auth(first.body.accessToken, { type: "bearer" })
          .expect(401);
        await request(app)
          .post("/api/v1/auth/logout")
          .auth(first.body.accessToken, { type: "bearer" })
          .expect(401);
        await request(app)
          .get("/api/v1/users/me")
          .auth(second.body.accessToken, { type: "bearer" })
          .expect(200);
        // A fresh app instance shares persistent revocation state.
        await request(createApp(prisma, config))
          .get("/api/v1/users/me")
          .auth(first.body.accessToken, { type: "bearer" })
          .expect(401);
      },
    );
    await t.test(
      "login rate limit returns consistent 429 after twenty attempts",
      async () => {
        const limited = createApp(prisma, config);
        for (let i = 0; i < 20; i++)
          await request(limited)
            .post("/api/v1/auth/login")
            .send({})
            .expect(400);
        const blocked = await request(limited)
          .post("/api/v1/auth/login")
          .send({})
          .expect(429);
        assert.equal(blocked.body.error.code, "RATE_LIMITED");
        assert(blocked.headers["retry-after"]);
      },
    );
    await t.test("configuration rejects missing or weak secrets", () => {
      assert.throws(() => readAuthConfig({}));
      assert.throws(() => readAuthConfig({ JWT_SECRET: "short" }));
      assert.equal(
        readAuthConfig({
          JWT_SECRET: config.secret,
          JWT_ISSUER: "i",
          JWT_AUDIENCE: "a",
        }).ttl,
        3600,
      );
      assert.equal(
        readAuthConfig({
          JWT_SECRET: config.secret,
          JWT_ISSUER: "i",
          JWT_AUDIENCE: "a",
          JWT_TTL_SECONDS: "900",
        }).ttl,
        900,
      );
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
    for (const demoAdmin of demoAdmins)
      await prisma.user.update({
        where: { id: demoAdmin.id },
        data: { isActive: demoAdmin.isActive },
      });
    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: adminOriginal.id } });
      await tx.userRole.createMany({
        data: adminOriginal.roles.map((r) => ({
          userId: r.userId,
          roleId: r.roleId,
        })),
      });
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
