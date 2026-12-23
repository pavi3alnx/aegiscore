import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

const config = {
  secret: randomBytes(48).toString("hex"),
  issuer: "admin-request-test",
  audience: "admin-request-test",
  ttl: 900,
};

test("admin request access and protected transactional reassignment", async () => {
  assert.equal(process.env.NODE_ENV, "development");
  const owner = await prisma.user.findUniqueOrThrow({
    where: { email: "requester@aegiscore.example" },
  });
  const admin = await prisma.user.findUniqueOrThrow({
    where: { email: "admin@aegiscore.example" },
  });
  const candidates = await prisma.user.findMany({
    where: { isActive: true, roles: { some: { role: { name: "APPROVER" } } } },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const token = (id: string) =>
    jwt.sign({}, config.secret, {
      subject: id,
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: 900,
    });
  const app = createApp(prisma, config);
  const response = await request(app)
    .post("/api/v1/requests")
    .auth(token(owner.id), { type: "bearer" })
    .set("Idempotency-Key", randomUUID())
    .send({
      type: "EXPENSE",
      category: "ADMIN_REASSIGNMENT_TEST",
      amount: "10001.00",
      reason: "Focused test of administrator reassignment and audit history.",
    })
    .expect(201);
  const created = response.body.request;

  await request(app)
    .get("/api/v1/admin/requests?status=PENDING")
    .auth(token(admin.id), { type: "bearer" })
    .expect(200)
    .expect(({ body }) => {
      assert(
        body.requests.some((item: { id: string }) => item.id === created.id),
      );
    });
  await request(app)
    .get("/api/v1/admin/requests")
    .auth(token(owner.id), { type: "bearer" })
    .expect(403);

  const detail = await request(app)
    .get(`/api/v1/admin/requests/${created.id}`)
    .auth(token(admin.id), { type: "bearer" })
    .expect(200);
  assert.equal(detail.body.request.requester.email, owner.email);
  const currentStageOne = detail.body.request.assignments.find(
    (assignment: { stage: number }) => assignment.stage === 1,
  );
  const currentStageTwo = detail.body.request.assignments.find(
    (assignment: { stage: number }) => assignment.stage === 2,
  );
  const replacement = candidates.find(
    (candidate) =>
      candidate.id !== owner.id &&
      !detail.body.request.assignments.some(
        (assignment: { approverId: string }) =>
          assignment.approverId === candidate.id,
      ),
  );
  assert(replacement, "test database should contain an unused active approver");
  await request(app)
    .put(`/api/v1/admin/requests/${created.id}/assignments/1`)
    .auth(token(admin.id), { type: "bearer" })
    .set("If-Match", `"${created.version}"`)
    .send({ approverId: owner.id })
    .expect(400);
  const inactiveCandidate = candidates.find(
    (candidate) =>
      candidate.id !== owner.id &&
      !detail.body.request.assignments.some(
        (assignment: { approverId: string }) =>
          assignment.approverId === candidate.id,
      ),
  );
  assert(inactiveCandidate);
  await prisma.user.update({
    where: { id: inactiveCandidate.id },
    data: { isActive: false },
  });
  try {
    await request(app)
      .put(`/api/v1/admin/requests/${created.id}/assignments/1`)
      .auth(token(admin.id), { type: "bearer" })
      .set("If-Match", `"${created.version}"`)
      .send({ approverId: inactiveCandidate.id })
      .expect(400);
  } finally {
    await prisma.user.update({
      where: { id: inactiveCandidate.id },
      data: { isActive: true },
    });
  }

  await request(app)
    .put(`/api/v1/admin/requests/${created.id}/assignments/2`)
    .auth(token(admin.id), { type: "bearer" })
    .set("If-Match", `"${created.version}"`)
    .send({ approverId: replacement.id })
    .expect(200);
  const updated = await request(app)
    .get(`/api/v1/admin/requests/${created.id}`)
    .auth(token(admin.id), { type: "bearer" })
    .expect(200);
  const stageTwo = updated.body.request.assignments.find(
    (assignment: { stage: number }) => assignment.stage === 2,
  );
  assert.equal(stageTwo.approverId, replacement.id);
  assert.equal(updated.body.request.version, created.version + 1);
  const audit = updated.body.auditEvents.find(
    (event: { action: string }) => event.action === "APPROVER_REASSIGNED",
  );
  assert.equal(audit.stage, 2);
  assert.equal(audit.actor.id, admin.id);
  assert.equal(audit.newState.previousApproverId, currentStageTwo.approverId);
  assert.equal(audit.newState.newApproverId, replacement.id);
  await request(app)
    .put(`/api/v1/admin/requests/${created.id}/assignments/1`)
    .auth(token(admin.id), { type: "bearer" })
    .set("If-Match", `"${created.version}"`)
    .send({ approverId: replacement.id })
    .expect(409);
  await request(app)
    .put(`/api/v1/admin/requests/${created.id}/assignments/1`)
    .auth(token(admin.id), { type: "bearer" })
    .set("If-Match", `"${updated.body.request.version}"`)
    .send({ approverId: replacement.id })
    .expect(409);

  const approved = await request(app)
    .post(`/api/v1/requests/${created.id}/decisions`)
    .auth(token(currentStageOne.approverId), { type: "bearer" })
    .set("If-Match", `"${updated.body.request.version}"`)
    .send({ decision: "APPROVE" })
    .expect(201);
  await request(app)
    .put(`/api/v1/admin/requests/${created.id}/assignments/1`)
    .auth(token(admin.id), { type: "bearer" })
    .set("If-Match", `"${approved.body.request.version}"`)
    .send({ approverId: replacement.id })
    .expect(409);
});
