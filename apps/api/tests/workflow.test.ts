import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { decideRequest } from "../src/modules/requests/decisions.js";
const config = {
  secret: randomBytes(48).toString("hex"),
  issuer: "workflow-test",
  audience: "workflow-test",
  ttl: 900,
};
test("request workflow, isolation and concurrency", async (t) => {
  assert.equal(process.env.NODE_ENV, "development");
  const users = await prisma.user.findMany({
    where: { email: { endsWith: "@aegiscore.example" } },
  });
  const owner = users.find((u) => u.email.startsWith("requester@"))!;
  const admin = users.find((u) => u.email.startsWith("admin@"))!;
  const one = users.find((u) => u.email.startsWith("approver-one@"))!;
  const two = users.find((u) => u.email.startsWith("approver-two@"))!;
  const token = (id: string) =>
    jwt.sign({}, config.secret, {
      subject: id,
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: 900,
    });
  const app = createApp(prisma, config);
  const body = (amount = "9999", second = false) => ({
    type: "EXPENSE",
    category: "TRAVEL",
    reason: "Travel to customer office",
    amount,
    assignments: [
      { stage: 1, approverId: one.id },
      ...(second ? [{ stage: 2, approverId: two.id }] : []),
    ],
  });
  const submit = async (amount = "9999", second = false) => {
    const res = await request(app)
      .post("/api/v1/requests")
      .auth(token(owner.id), { type: "bearer" })
      .send(body(amount, second))
      .expect(201);
    return res.body.request;
  };
  const decide = (
    id: string,
    actor: string,
    version: number,
    decision = "APPROVE",
    rejectionReason?: string,
  ) =>
    request(app)
      .post(`/api/v1/requests/${id}/decisions`)
      .auth(token(actor), { type: "bearer" })
      .set("If-Match", `"${version}"`)
      .send({
        decision,
        ...(rejectionReason === undefined ? {} : { rejectionReason }),
      });
  const history = (id: string, actor = owner.id) =>
    request(app)
      .get(`/api/v1/requests/${id}/history`)
      .auth(token(actor), { type: "bearer" });
  const peer = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    log: [],
  });
  try {
    await t.test(
      "eligible approver lookup enforces active roles, safe fields and pagination",
      async () => {
        await request(app).get("/api/v1/approvers").expect(401);
        await request(app)
          .get("/api/v1/approvers")
          .auth(token(one.id), { type: "bearer" })
          .expect(403);
        const page = await request(app)
          .get("/api/v1/approvers?limit=1")
          .auth(token(owner.id), { type: "bearer" })
          .expect(200);
        assert.equal(page.body.approvers.length, 1);
        assert(page.body.nextCursor);
        assert(!JSON.stringify(page.body).includes("password"));
        assert.notEqual(page.body.approvers[0].id, owner.id);
        const next = await request(app)
          .get(`/api/v1/approvers?limit=1&cursor=${page.body.nextCursor}`)
          .auth(token(owner.id), { type: "bearer" })
          .expect(200);
        assert.notEqual(next.body.approvers[0].id, page.body.approvers[0].id);
        await prisma.user.update({
          where: { id: two.id },
          data: { isActive: false },
        });
        try {
          const eligible = await request(app)
            .get("/api/v1/approvers?limit=100")
            .auth(token(owner.id), { type: "bearer" })
            .expect(200);
          assert(
            !eligible.body.approvers.some(
              (u: { id: string }) => u.id === two.id,
            ),
          );
          assert(
            !eligible.body.approvers.some(
              (u: { id: string }) => u.id === admin.id,
            ),
          );
        } finally {
          await prisma.user.update({
            where: { id: two.id },
            data: { isActive: two.isActive },
          });
        }
      },
    );
    await t.test(
      "submission validation and authorization create no misleading audit events",
      async () => {
        const before = await prisma.auditEvent.count();
        for (const patch of [
          { category: " " },
          { category: "!!!" },
          { amount: "0" },
          { amount: "-1" },
          { amount: "1.001" },
          { amount: 1 },
          { reason: " " },
          { reason: "x".repeat(2001) },
          { type: "OTHER" },
          { reference: "forged" },
          { version: 900 },
          { status: "APPROVED" },
          { requesterId: admin.id },
          { auditEvents: [] },
        ]) {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send({ ...body(), ...patch })
            .expect(400);
        }
        await request(app).post("/api/v1/requests").send(body()).expect(401);
        await request(app)
          .post("/api/v1/requests")
          .auth(token(one.id), { type: "bearer" })
          .send(body())
          .expect(403);
        for (const approverId of [
          randomUUID(),
          owner.id,
          owner.id.toUpperCase(),
          admin.id,
          "bad-id",
        ])
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send({ ...body(), assignments: [{ stage: 1, approverId }] })
            .expect(400);
        await request(app)
          .post("/api/v1/requests")
          .auth(token(owner.id), { type: "bearer" })
          .send({
            ...body("10001", true),
            assignments: [
              { stage: 1, approverId: one.id },
              { stage: 2, approverId: one.id },
            ],
          })
          .expect(400);
        await request(app)
          .post("/api/v1/requests")
          .auth(token(owner.id), { type: "bearer" })
          .send(body("10001"))
          .expect(400);
        await prisma.user.update({
          where: { id: two.id },
          data: { isActive: false },
        });
        try {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send(body("10001", true))
            .expect(400);
        } finally {
          await prisma.user.update({
            where: { id: two.id },
            data: { isActive: two.isActive },
          });
        }
        await prisma.user.update({
          where: { id: owner.id },
          data: { isActive: false },
        });
        try {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send(body())
            .expect(401);
        } finally {
          await prisma.user.update({
            where: { id: owner.id },
            data: { isActive: owner.isActive },
          });
        }
        assert.equal(await prisma.auditEvent.count(), before);
      },
    );
    await t.test(
      "threshold boundaries, unique references and initial audit state",
      async () => {
        const rows = [];
        for (const amount of ["9999", "10000", "10001"]) {
          const r = await submit(amount, amount === "10001");
          rows.push(r);
          assert.equal(r.requiredStages, amount === "10001" ? 2 : 1);
          assert.equal(r.assignments.length, r.requiredStages);
          assert.equal(r.version, 1);
          assert.equal(r.status, "PENDING");
          assert.equal(r.activeStage, 1);
          const h = await history(r.id).expect(200);
          assert.equal(h.body.auditEvents.length, 1);
          assert.equal(h.body.auditEvents[0].action, "REQUEST_SUBMITTED");
          assert.equal(h.body.auditEvents[0].previousState, null);
          assert.equal(h.body.auditEvents[0].actorId, owner.id);
          assert.match(r.reference, /^AEG-REQ-/);
        }
        assert.equal(new Set(rows.map((r) => r.reference)).size, 3);
      },
    );
    await t.test("ACCESS requests and untrusted decision fields", async () => {
      const res = await request(app)
        .post("/api/v1/requests")
        .auth(token(owner.id), { type: "bearer" })
        .send({ ...body("0.01"), type: "ACCESS" })
        .expect(201);
      const r = res.body.request;
      assert.equal(r.type, "ACCESS");
      assert.equal(r.amount, "0.01");
      for (const extra of [
        { version: 1 },
        { actorId: owner.id },
        { stage: 2 },
        { status: "APPROVED" },
      ]) {
        await request(app)
          .post(`/api/v1/requests/${r.id}/decisions`)
          .auth(token(one.id), { type: "bearer" })
          .set("If-Match", '"1"')
          .send({ decision: "APPROVE", ...extra })
          .expect(400);
      }
      assert.equal(
        await prisma.auditEvent.count({ where: { requestId: r.id } }),
        1,
      );
      await decide(r.id, one.id, 1).expect(201);
    });
    await t.test(
      "inbox isolates assignees and single-stage approval terminates",
      async () => {
        const r = await submit();
        await request(app)
          .get("/api/v1/approvals/inbox")
          .auth(token(owner.id), { type: "bearer" })
          .expect(403);
        const inbox = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(one.id), { type: "bearer" })
          .expect(200);
        assert(inbox.body.requests.some((x: { id: string }) => x.id === r.id));
        const other = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(two.id), { type: "bearer" })
          .expect(200);
        assert(!other.body.requests.some((x: { id: string }) => x.id === r.id));
        const waiting = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(two.id), { type: "bearer" })
          .expect(200);
        assert(
          !waiting.body.requests.some((x: { id: string }) => x.id === r.id),
        );
        await decide(r.id, two.id, 1).expect(403);
        await decide(r.id, one.id, 1)
          .expect(201)
          .expect((res) => {
            assert.equal(res.body.request.status, "APPROVED");
            assert.equal(res.body.request.activeStage, null);
            assert.equal(res.body.request.version, 2);
          });
        await decide(r.id, one.id, 1).expect(409);
        await decide(r.id, one.id, 2).expect(409);
        const completed = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(one.id), { type: "bearer" })
          .expect(200);
        assert(
          !completed.body.requests.some((x: { id: string }) => x.id === r.id),
        );
        const h = await history(r.id).expect(200);
        assert.equal(h.body.decisions.length, 1);
        assert.deepEqual(
          new Set(h.body.auditEvents.map((e: { action: string }) => e.action)),
          new Set([
            "REQUEST_SUBMITTED",
            "APPROVAL_GRANTED",
            "REQUEST_APPROVED",
          ]),
        );
        assert.equal(h.body.auditEvents.length, 3);
      },
    );
    await t.test(
      "two-stage approval, stale versions and stage-two visibility",
      async () => {
        const r = await submit("10001", true);
        await decide(r.id, two.id, 1).expect(403);
        await decide(r.id, one.id, 1)
          .expect(201)
          .expect((res) => {
            assert.equal(res.body.request.status, "PENDING");
            assert.equal(res.body.request.activeStage, 2);
            assert.equal(res.body.request.version, 2);
          });
        await decide(r.id, one.id, 2).expect(403);
        await decide(r.id, two.id, 1).expect(409);
        const inbox = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(two.id), { type: "bearer" })
          .expect(200);
        assert(inbox.body.requests.some((x: { id: string }) => x.id === r.id));
        await decide(r.id, two.id, 2).expect(201);
        const h = await history(r.id).expect(200);
        assert.equal(h.body.request.version, 3);
        assert.equal(h.body.request.status, "APPROVED");
        assert.equal(h.body.decisions.length, 2);
        assert.equal(h.body.auditEvents.length, 5);
        assert(
          h.body.auditEvents.some(
            (e: { action: string }) => e.action === "APPROVAL_STAGE_ADVANCED",
          ),
        );
      },
    );
    await t.test(
      "rejection requires reason, terminates either stage, and history exposes it",
      async () => {
        for (const stage of [1, 2]) {
          const r = await submit("10001", true);
          if (stage === 2) await decide(r.id, one.id, 1).expect(201);
          const actor = stage === 1 ? one.id : two.id;
          await decide(r.id, actor, stage, "REJECT").expect(400);
          await decide(r.id, actor, stage, "REJECT", "   ").expect(400);
          const reason = "Missing supporting evidence";
          await decide(r.id, actor, stage, "REJECT", reason).expect(201);
          await decide(r.id, actor, stage + 1).expect(409);
          const h = await history(r.id).expect(200);
          assert.equal(h.body.request.status, "REJECTED");
          assert.equal(h.body.request.activeStage, null);
          assert(
            h.body.decisions.some(
              (d: { rejectionReason: string }) => d.rejectionReason === reason,
            ),
          );
          assert.equal(h.body.auditEvents.length, stage === 1 ? 2 : 4);
        }
      },
    );
    await t.test(
      "ownership, admin/assigned visibility, safe output and pagination",
      async () => {
        const r = await submit();
        await history(r.id, two.id).expect(404);
        await history(r.id, one.id).expect(200);
        await history(r.id, admin.id).expect(200);
        const list = await request(app)
          .get("/api/v1/requests?limit=1")
          .auth(token(owner.id), { type: "bearer" })
          .expect(200);
        assert.equal(list.body.requests.length, 1);
        assert(
          list.body.requests.every(
            (x: { requesterId: string }) => x.requesterId === owner.id,
          ),
        );
        assert(list.body.nextCursor);
        const next = await request(app)
          .get(`/api/v1/requests?limit=1&cursor=${list.body.nextCursor}`)
          .auth(token(owner.id), { type: "bearer" })
          .expect(200);
        assert.notEqual(next.body.requests[0].id, list.body.requests[0].id);
        const adminList = await request(app)
          .get("/api/v1/requests")
          .auth(token(admin.id), { type: "bearer" })
          .expect(200);
        assert(
          !adminList.body.requests.some((x: { id: string }) => x.id === r.id),
        );
        await request(app)
          .get(`/api/v1/requests?requesterId=${admin.id}`)
          .auth(token(owner.id), { type: "bearer" })
          .expect(400);
        assert(
          !JSON.stringify((await history(r.id)).body).includes("passwordHash"),
        );
        await history(randomUUID()).expect(404);
        await request(app)
          .post(`/api/v1/requests/${r.id}/decisions`)
          .auth(token(one.id), { type: "bearer" })
          .send({ decision: "APPROVE" })
          .expect(428);
      },
    );
    await t.test(
      "self-decision blocked even with APPROVER role and forged stored assignment",
      async () => {
        const r = await submit();
        const role = await prisma.role.findUniqueOrThrow({
          where: { name: "APPROVER" },
        });
        await prisma.userRole.create({
          data: { userId: owner.id, roleId: role.id },
        });
        try {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send({
              ...body(),
              assignments: [{ stage: 1, approverId: owner.id }],
            })
            .expect(400);
          await prisma.approvalAssignment.update({
            where: { requestId_stage: { requestId: r.id, stage: 1 } },
            data: { approverId: owner.id },
          });
          await decide(r.id, owner.id, 1).expect(403);
          assert.equal(
            await prisma.auditEvent.count({ where: { requestId: r.id } }),
            1,
          );
        } finally {
          await prisma.approvalAssignment.update({
            where: { requestId_stage: { requestId: r.id, stage: 1 } },
            data: { approverId: one.id },
          });
          await prisma.userRole.delete({
            where: { userId_roleId: { userId: owner.id, roleId: role.id } },
          });
        }
      },
    );
    await t.test(
      "audit insertion failure rolls back submission and decision",
      async () => {
        const r = await submit();
        const beforeRequests = await prisma.request.count();
        const beforeEvents = await prisma.auditEvent.count();
        await prisma.$executeRaw`CREATE FUNCTION test_fail_workflow_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Simulated audit persistence failure'; END; $$`;
        await prisma.$executeRaw`CREATE TRIGGER test_fail_workflow_audit BEFORE INSERT ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION test_fail_workflow_audit()`;
        try {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send(body())
            .expect(500);
          await decide(r.id, one.id, 1).expect(500);
          assert.equal(await prisma.request.count(), beforeRequests);
          assert.equal(await prisma.auditEvent.count(), beforeEvents);
          const unchanged = await history(r.id).expect(200);
          assert.equal(unchanged.body.request.version, 1);
          assert.equal(unchanged.body.request.status, "PENDING");
          assert.equal(unchanged.body.decisions.length, 0);
        } finally {
          await prisma.$executeRaw`DROP TRIGGER test_fail_workflow_audit ON audit_events`;
          await prisma.$executeRaw`DROP FUNCTION test_fail_workflow_audit()`;
        }
      },
    );
    await t.test(
      "independent database clients race duplicate and opposing decisions safely",
      async () => {
        for (const opposing of [false, true]) {
          const r = await submit();
          const results = await Promise.allSettled([
            decideRequest(prisma, one.id, r.id, { decision: "APPROVE" }, '"1"'),
            decideRequest(
              peer,
              one.id,
              r.id,
              {
                decision: opposing ? "REJECT" : "APPROVE",
                ...(opposing ? { rejectionReason: "Evidence missing" } : {}),
              },
              '"1"',
            ),
          ]);
          assert.equal(
            results.filter((r) => r.status === "fulfilled").length,
            1,
          );
          const failure = results.find((r) => r.status === "rejected");
          assert(failure?.status === "rejected");
          assert.equal(failure.reason.status, 409);
          const h = await history(r.id).expect(200);
          assert.equal(h.body.decisions.length, 1);
          assert.equal(h.body.request.version, 2);
          assert.equal(
            h.body.auditEvents.length,
            h.body.request.status === "APPROVED" ? 3 : 2,
          );
          assert.equal(h.body.decisions[0].outcome, h.body.request.status);
        }
      },
    );
  } finally {
    await peer.$disconnect();
    await prisma.$disconnect();
  }
});
