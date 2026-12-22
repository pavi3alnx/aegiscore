import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { demoUsers } from "../src/lib/demo-users.js";
const config = {
  secret: randomBytes(48).toString("hex"),
  issuer: "hardening",
  audience: "hardening",
  ttl: 900,
};
test("business-rule hardening", async (t) => {
  assert.equal(process.env.NODE_ENV, "development");
  const users = await prisma.user.findMany({
    where: { email: { endsWith: "@aegiscore.example" } },
  });
  const owner = users.find((u) => u.email.startsWith("requester@"))!;
  const admin = users.find((u) => u.email.startsWith("admin@"))!;
  const one = users.find((u) => u.email.startsWith("approver-one@"))!;
  const two = users.find((u) => u.email.startsWith("approver-two@"))!;
  const app = createApp(prisma, config);
  const token = (id: string) =>
    jwt.sign({}, config.secret, {
      subject: id,
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: 900,
    });
  const body = (type = "EXPENSE", amount = "9999") => ({
    type,
    category: " Travel / equipment ",
    reason: "Customer visit",
    amount,
  });
  const send = (data: object, key?: string, actor = owner.id) => {
    const r = request(app)
      .post("/api/v1/requests")
      .auth(token(actor), { type: "bearer" });
    if (key !== undefined) r.set("Idempotency-Key", key);
    return r.send(data);
  };
  const roles = (id: string, names: string[]) =>
    request(app)
      .put(`/api/v1/users/${id}/roles`)
      .auth(token(admin.id), { type: "bearer" })
      .send({ roles: names });
  try {
    await t.test(
      "free-text category boundaries and both type thresholds",
      async () => {
        for (const type of ["EXPENSE", "ACCESS"])
          for (const amount of ["9999", "10000", "10001"]) {
            const r = await send(body(type, amount)).expect(201);
            assert.equal(
              r.body.request.requiredStages,
              amount === "10001" ? 2 : 1,
            );
            assert.equal(r.body.request.category, "Travel / equipment");
          }
        for (const category of [null, 123, {}, [], "", "   ", "x".repeat(101)])
          await send({ ...body(), category }).expect(400);
        await send({ ...body(), category: "x".repeat(100) }).expect(201);
      },
    );
    await t.test(
      "idempotency scopes keys, replays original outcome and rejects mismatches",
      async () => {
        const key = randomUUID();
        const first = await send(body(), key).expect(201);
        const assigned = first.body.request.assignments[0].approverId;
        await request(app)
          .post(`/api/v1/requests/${first.body.request.id}/decisions`)
          .auth(token(assigned), { type: "bearer" })
          .set("If-Match", '"1"')
          .send({ decision: "APPROVE" })
          .expect(201);
        const again = await send(body(), key).expect(201);
        assert.deepEqual(again.body, first.body);
        assert.equal(again.headers.etag, first.headers.etag);
        await send({ ...body(), reason: "Other reason" }, key)
          .expect(409)
          .expect((r) =>
            assert.equal(r.body.error.code, "IDEMPOTENCY_CONFLICT"),
          );
        const separate = await send(body(), randomUUID()).expect(201);
        assert.notEqual(separate.body.request.id, first.body.request.id);
        const other = await send(body(), key, admin.id).expect(201);
        assert.notEqual(other.body.request.id, first.body.request.id);
        assert.equal(
          await prisma.submissionReceipt.count({
            where: { requesterId: owner.id, key },
          }),
          1,
        );
        assert.equal(
          await prisma.auditEvent.count({
            where: {
              requestId: first.body.request.id,
              action: "REQUEST_SUBMITTED",
            },
          }),
          1,
        );
        for (const invalid of ["short", "bad key with spaces", "x".repeat(129)])
          await send(body(), invalid).expect(400);
      },
    );
    await t.test(
      "concurrent identical keys create one request and one audit event",
      async () => {
        const key = randomUUID();
        const before = await prisma.request.count();
        const responses = await Promise.all([
          send(body(), key),
          send(body(), key),
          send(body(), key),
        ]);
        assert(responses.every((r) => r.status === 201));
        assert.equal(new Set(responses.map((r) => r.body.request.id)).size, 1);
        assert.equal(await prisma.request.count(), before + 1);
        assert.equal(
          await prisma.auditEvent.count({
            where: { requestId: responses[0].body.request.id },
          }),
          1,
        );
      },
    );
    await t.test(
      "failed submission does not reserve key; normalized retries replay",
      async () => {
        const key = randomUUID();
        await send({ ...body(), reason: " " }, key).expect(400);
        assert.equal(
          await prisma.submissionReceipt.count({
            where: { requesterId: owner.id, key },
          }),
          0,
        );
        await send(
          { ...body(), assignments: [{ stage: 1, approverId: randomUUID() }] },
          key,
        ).expect(400);
        assert.equal(
          await prisma.submissionReceipt.count({
            where: { requesterId: owner.id, key },
          }),
          0,
        );
        const first = await send(body(), key).expect(201);
        const second = await send(
          { ...body(), category: "Travel / equipment", amount: "9999.00" },
          key,
        ).expect(201);
        assert.deepEqual(first.body, second.body);
      },
    );
    await t.test(
      "pending assignments protect stage one and waiting stage two; role removal races safely",
      async () => {
        const role = await prisma.role.findUniqueOrThrow({
          where: { name: "APPROVER" },
        });
        const fresh = await prisma.user.create({
          data: {
            email: `test-${randomUUID()}@business.example`,
            displayName: "Isolated role-removal fixture",
            passwordHash: owner.passwordHash,
            roles: { create: { roleId: role.id } },
          },
        });
        await roles(fresh.id, []).expect(200);
        await roles(fresh.id, ["APPROVER"]).expect(200);
        const r = await send(body("EXPENSE", "10001")).expect(201);
        await roles(fresh.id, [])
          .expect(409)
          .expect((r) =>
            assert.equal(r.body.error.code, "PENDING_APPROVAL_ASSIGNMENTS"),
          );
        const assigned = r.body.request.assignments.map(
          (a: { approverId: string }) => a.approverId,
        );
        for (const id of assigned) await roles(id, []).expect(409);
        const firstApprover = assigned[0];
        const secondApprover = assigned[1];
        const outcomes = await Promise.all([
          roles(fresh.id, []),
          request(app)
            .post(`/api/v1/requests/${r.body.request.id}/decisions`)
            .auth(token(firstApprover), { type: "bearer" })
            .set("If-Match", '"1"')
            .send({ decision: "APPROVE" }),
        ]);
        assert.equal(outcomes[1].status, 201);
        assert([200, 409].includes(outcomes[0].status));
        await roles(fresh.id, []).expect(200);
        await roles(secondApprover, []).expect(409);
        await request(app)
          .post(`/api/v1/requests/${r.body.request.id}/decisions`)
          .auth(token(secondApprover), { type: "bearer" })
          .set("If-Match", '"2"')
          .send({
            decision: "REJECT",
            rejectionReason: "Test terminal rejection",
          })
          .expect(201);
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
        try {
          for (const demoAdmin of demoAdmins)
            await prisma.user.update({
              where: { id: demoAdmin.id },
              data: { isActive: false },
            });
          await roles(admin.id, ["REQUESTER"])
            .expect(409)
            .expect((r) =>
              assert.equal(r.body.error.code, "LAST_ACTIVE_ADMIN"),
            );
        } finally {
          for (const demoAdmin of demoAdmins)
            await prisma.user.update({
              where: { id: demoAdmin.id },
              data: { isActive: demoAdmin.isActive },
            });
        }
      },
    );
  } finally {
    await prisma.$disconnect();
  }
});
