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
  const body = (amount = "9999") => ({
    type: "EXPENSE",
    category: "TRAVEL",
    reason: "Travel to customer office",
    amount,
  });
  const submitRequest = (amount = "9999", key?: string) => {
    const res = request(app)
      .post("/api/v1/requests")
      .auth(token(owner.id), { type: "bearer" });
    if (key) res.set("Idempotency-Key", key);
    return res.send(body(amount));
  };
  const submit = async (amount = "9999", key?: string) =>
    (await submitRequest(amount, key).expect(201)).body.request;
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
          { assignments: [{ stage: 1, approverId: one.id }] },
        ]) {
          await request(app)
            .post("/api/v1/requests")
            .auth(token(owner.id), { type: "bearer" })
            .send({ ...body(), ...patch })
            .expect(400);
        }
        await request(app).post("/api/v1/requests").send(body()).expect(401);
        await prisma.user.update({
          where: { id: one.id },
          data: { isActive: true },
        });
        await request(app)
          .post("/api/v1/requests")
          .auth(token(one.id), { type: "bearer" })
          .send(body())
          .expect(403);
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
      "threshold boundaries, automatic assignments and initial audit state",
      async () => {
        const rows = [];
        for (const amount of ["9999", "10000", "10001"]) {
          const r = await submit(amount);
          rows.push(r);
          assert.equal(r.requiredStages, amount === "10001" ? 2 : 1);
          assert.equal(r.assignments.length, r.requiredStages);
          assert(
            !r.assignments.some(
              (a: { approverId: string }) => a.approverId === owner.id,
            ),
          );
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
    await t.test(
      "least-loaded selection counts waiting stages and uses stable ID ties",
      async () => {
        const role = await prisma.role.findUniqueOrThrow({
          where: { name: "APPROVER" },
        });
        const candidates = await Promise.all(
          ["least-a", "least-b"].map((name) =>
            prisma.user.create({
              data: {
                email: `${name}-${randomUUID()}@test.local`,
                displayName: name,
                passwordHash: owner.passwordHash,
                roles: { create: { roleId: role.id } },
              },
            }),
          ),
        );
        const previous = await prisma.user.findMany({
          where: {
            isActive: true,
            roles: { some: { role: { name: "APPROVER" } } },
          },
        });
        await prisma.user.updateMany({
          where: { id: { in: previous.map((u) => u.id) } },
          data: { isActive: false },
        });
        await prisma.user.updateMany({
          where: { id: { in: candidates.map((u) => u.id) } },
          data: { isActive: true },
        });
        try {
          const first = await submit("10001");
          assert.deepEqual(
            first.assignments.map((a: { approverId: string }) => a.approverId),
            candidates.map((u) => u.id).sort(),
          );
          const stageOne = first.assignments[0].approverId;
          const next = await submit("9999");
          assert(
            candidates.some((u) => u.id === next.assignments[0].approverId),
          );
          await decide(first.id, stageOne, 1).expect(201);
          const waitingStageTwoStillCounts =
            await prisma.approvalAssignment.count({
              where: {
                approverId: first.assignments[1].approverId,
                decision: null,
                request: { status: "PENDING" },
              },
            });
          assert.equal(waitingStageTwoStillCounts, 1);
          const beforeSelection = await Promise.all(
            candidates.map(async (candidate) => ({
              id: candidate.id,
              load: await prisma.approvalAssignment.count({
                where: {
                  approverId: candidate.id,
                  decision: null,
                  request: { status: "PENDING" },
                },
              }),
            })),
          );
          const least = beforeSelection.sort(
            (a, b) => a.load - b.load || a.id.localeCompare(b.id),
          )[0];
          const afterDecision = await submit("9999");
          assert.equal(afterDecision.assignments[0].approverId, least.id);
        } finally {
          for (const user of previous)
            await prisma.user.update({
              where: { id: user.id },
              data: { isActive: user.isActive },
            });
          await prisma.user.updateMany({
            where: { id: { in: candidates.map((u) => u.id) } },
            data: { isActive: false },
          });
        }
      },
    );
    await t.test(
      "requester and inactive approvers are excluded; insufficient pool rolls back",
      async () => {
        const role = await prisma.role.findUniqueOrThrow({
          where: { name: "APPROVER" },
        });
        const active = await prisma.user.create({
          data: {
            email: `single-${randomUUID()}@test.local`,
            displayName: "Single active",
            passwordHash: owner.passwordHash,
            roles: { create: { roleId: role.id } },
          },
        });
        const inactive = await prisma.user.create({
          data: {
            email: `inactive-${randomUUID()}@test.local`,
            displayName: "Inactive",
            passwordHash: owner.passwordHash,
            isActive: false,
            roles: { create: { roleId: role.id } },
          },
        });
        const previous = await prisma.user.findMany({
          where: {
            isActive: true,
            roles: { some: { role: { name: "APPROVER" } } },
          },
        });
        await prisma.user.updateMany({
          where: { id: { in: previous.map((u) => u.id) } },
          data: { isActive: false },
        });
        await prisma.user.update({
          where: { id: active.id },
          data: { isActive: true },
        });
        await prisma.userRole.create({
          data: { userId: owner.id, roleId: role.id },
        });
        try {
          const beforeRequests = await prisma.request.count();
          const beforeEvents = await prisma.auditEvent.count();
          const single = await submit("9999");
          assert.equal(single.assignments[0].approverId, active.id);
          assert.notEqual(single.assignments[0].approverId, owner.id);
          await submitRequest("10001")
            .expect(409)
            .expect((res) =>
              assert.equal(res.body.error.code, "INSUFFICIENT_APPROVERS"),
            );
          assert.equal(await prisma.request.count(), beforeRequests + 1);
          assert.equal(await prisma.auditEvent.count(), beforeEvents + 1);
          assert.notEqual(inactive.id, single.assignments[0].approverId);
        } finally {
          for (const user of previous)
            await prisma.user.update({
              where: { id: user.id },
              data: { isActive: user.isActive },
            });
          await prisma.userRole.delete({
            where: { userId_roleId: { userId: owner.id, roleId: role.id } },
          });
        }
      },
    );
    await t.test(
      "concurrent submissions serialize workload assignment and preserve idempotency",
      async () => {
        const role = await prisma.role.findUniqueOrThrow({
          where: { name: "APPROVER" },
        });
        const candidates = await Promise.all(
          ["race-a", "race-b"].map((name) =>
            prisma.user.create({
              data: {
                email: `${name}-${randomUUID()}@test.local`,
                displayName: name,
                passwordHash: owner.passwordHash,
                roles: { create: { roleId: role.id } },
              },
            }),
          ),
        );
        const ids = candidates.map((u) => u.id).sort();
        const previous = await prisma.user.findMany({
          where: {
            isActive: true,
            roles: { some: { role: { name: "APPROVER" } } },
          },
        });
        await prisma.user.updateMany({
          where: { id: { in: previous.map((u) => u.id) } },
          data: { isActive: false },
        });
        await prisma.user.updateMany({
          where: { id: { in: ids } },
          data: { isActive: true },
        });
        try {
          const key = randomUUID();
          const responses = await Promise.all([
            submitRequest("9999", key).expect(201),
            submitRequest("9999").expect(201),
            submitRequest("9999").expect(201),
          ]);
          const assigned = responses.map(
            (res) => res.body.request.assignments[0].approverId,
          );
          // Promise scheduling can decide which request acquires the shared lock
          // first; the serialized workload rule guarantees the same final balance.
          assert.deepEqual(assigned.sort(), [ids[0], ids[0], ids[1]].sort());
          const replay = await submitRequest("9999", key).expect(201);
          assert.deepEqual(replay.body, responses[0].body);
        } finally {
          for (const user of previous)
            await prisma.user.update({
              where: { id: user.id },
              data: { isActive: user.isActive },
            });
          await prisma.user.updateMany({
            where: { id: { in: ids } },
            data: { isActive: false },
          });
        }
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
      await decide(r.id, r.assignments[0].approverId, 1).expect(201);
    });
    await t.test(
      "inbox isolates assignees and single-stage approval terminates",
      async () => {
        const r = await submit();
        const firstApprover = r.assignments[0].approverId;
        const otherApprover = one.id === firstApprover ? two.id : one.id;
        await request(app)
          .get("/api/v1/approvals/inbox")
          .auth(token(owner.id), { type: "bearer" })
          .expect(403);
        const inbox = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(firstApprover), { type: "bearer" })
          .expect(200);
        assert(inbox.body.requests.some((x: { id: string }) => x.id === r.id));
        const other = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(otherApprover), { type: "bearer" })
          .expect(200);
        assert(!other.body.requests.some((x: { id: string }) => x.id === r.id));
        const waiting = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(otherApprover), { type: "bearer" })
          .expect(200);
        assert(
          !waiting.body.requests.some((x: { id: string }) => x.id === r.id),
        );
        await decide(r.id, otherApprover, 1).expect(403);
        await decide(r.id, firstApprover, 1)
          .expect(201)
          .expect((res) => {
            assert.equal(res.body.request.status, "APPROVED");
            assert.equal(res.body.request.activeStage, null);
            assert.equal(res.body.request.version, 2);
          });
        await decide(r.id, firstApprover, 1).expect(409);
        await decide(r.id, firstApprover, 2).expect(409);
        const completed = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(firstApprover), { type: "bearer" })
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
        const r = await submit("10001");
        const firstApprover = r.assignments[0].approverId;
        const secondApprover = r.assignments[1].approverId;
        await decide(r.id, secondApprover, 1).expect(403);
        await decide(r.id, firstApprover, 1)
          .expect(201)
          .expect((res) => {
            assert.equal(res.body.request.status, "PENDING");
            assert.equal(res.body.request.activeStage, 2);
            assert.equal(res.body.request.version, 2);
          });
        await decide(r.id, firstApprover, 2).expect(403);
        await decide(r.id, secondApprover, 1).expect(409);
        const inbox = await request(app)
          .get("/api/v1/approvals/inbox?limit=100")
          .auth(token(secondApprover), { type: "bearer" })
          .expect(200);
        assert(inbox.body.requests.some((x: { id: string }) => x.id === r.id));
        await decide(r.id, secondApprover, 2).expect(201);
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
          const r = await submit("10001");
          const firstApprover = r.assignments[0].approverId;
          const secondApprover = r.assignments[1].approverId;
          if (stage === 2) await decide(r.id, firstApprover, 1).expect(201);
          const actor = stage === 1 ? firstApprover : secondApprover;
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
        await history(r.id, admin.id).expect(200);
        await history(r.id, r.assignments[0].approverId).expect(200);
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
          await decide(r.id, r.assignments[0].approverId, 1).expect(500);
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
          const actor = r.assignments[0].approverId;
          const results = await Promise.allSettled([
            decideRequest(prisma, actor, r.id, { decision: "APPROVE" }, '"1"'),
            decideRequest(
              peer,
              actor,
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
