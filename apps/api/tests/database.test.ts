import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { prisma } from "../src/lib/prisma.js";
import { Prisma } from "../src/generated/prisma/client.js";
import { demoUsers } from "../src/lib/demo-users.js";
// Requires the development fixtures; every mutation test rolls back.
async function rejectsMutation(
  run: (tx: Prisma.TransactionClient) => Promise<unknown>,
  code: string,
) {
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await run(tx);
      throw new Error("Constraint did not reject mutation");
    }),
    (e: unknown) =>
      (e instanceof Prisma.PrismaClientKnownRequestError && e.code === code) ||
      (code === "P2004" &&
        e instanceof Error &&
        /violates check constraint|Audit events are append-only/.test(
          e.message,
        )),
  );
}
test("database constraints and seeded relationships", async () => {
  try {
    assert.equal(process.env.NODE_ENV, "development");
    const users = await prisma.user.findMany({
      where: { email: { endsWith: "@aegiscore.example" } },
      include: { roles: { include: { role: true } } },
    });
    assert.equal(users.length, 4);
    const demoAccounts = await prisma.user.findMany({
      where: { email: { endsWith: "@example.com" } },
      include: { roles: { include: { role: true } } },
    });
    assert.equal(demoAccounts.length, 10);
    assert(demoAccounts.every((account) => account.isActive));
    assert.equal(
      new Set(demoAccounts.map((account) => account.email)).size,
      10,
    );
    assert.equal(
      new Set(demoAccounts.map((account) => account.passwordHash)).size,
      10,
    );
    for (const profile of demoUsers) {
      const account = demoAccounts.find(
        (item) => item.email === profile.email,
      )!;
      assert.deepEqual(
        account.roles.map((item) => item.role.name),
        [profile.role],
      );
    }
    assert.equal(await prisma.role.count(), 3);
    const admin = users.find((u) => u.email.startsWith("admin@"))!;
    assert.equal(admin.roles.length, 2);
    assert(
      await bcrypt.compare(process.env.SEED_PASSWORD!, admin.passwordHash),
    );
    const requests = await prisma.request.findMany({
      where: {
        id: {
          in: [1, 2, 3, 4].map(
            (n) => `00000000-0000-4000-8000-00000000000${n}`,
          ),
        },
      },
      include: {
        assignments: { include: { decision: true } },
        auditEvents: true,
      },
      orderBy: { amount: "asc" },
    });
    assert.equal(requests.length, 4);
    assert.equal(new Set(requests.map((r) => r.reference)).size, 4);
    for (const request of requests)
      assert.match(request.reference, /^AEG-REQ-\d{4}-\d{5,}$/);
    await rejectsMutation(
      (tx) =>
        tx.request.update({
          where: { id: requests[0].id },
          data: { reference: requests[1].reference },
        }),
      "P2002",
    );
    // Separate connections exercise the sequence under concurrent allocation.
    const allocated = await Promise.all(
      Array.from(
        { length: 12 },
        () =>
          prisma.$queryRaw<
            { reference: string }[]
          >`SELECT next_request_reference() AS reference`,
      ),
    );
    assert.equal(new Set(allocated.map((rows) => rows[0].reference)).size, 12);
    const columns = await prisma.$queryRaw<
      { column_name: string; column_default: string; is_nullable: string }[]
    >`
   SELECT column_name, column_default, is_nullable FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'requests' AND column_name IN ('version', 'reference')`;
    assert.equal(columns.length, 2);
    assert(columns.every((column) => column.is_nullable === "NO"));
    assert.equal(
      columns.find((column) => column.column_name === "version")!
        .column_default,
      "1",
    );
    assert.match(
      columns.find((column) => column.column_name === "reference")!
        .column_default,
      /next_request_reference/,
    );
    const rollback = new Error("rollback reference/default verification");
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const create = () =>
          tx.request.create({
            data: {
              requesterId: admin.id,
              type: "EXPENSE",
              category: "TEST",
              reason: "Default verification",
              amount: "1",
              requiredStages: 1,
              activeStage: 1,
            },
          });
        const first = await create();
        const second = await create();
        assert.equal(first.version, 1);
        assert.equal(second.version, 1);
        assert.match(first.reference, /^AEG-REQ-\d{4}-\d{5,}$/);
        assert.notEqual(first.reference, second.reference);
        throw rollback;
      }),
      (error) => error === rollback,
    );
    for (const r of requests) {
      assert.equal(r.requiredStages, r.amount.greaterThan("10000") ? 2 : 1);
      assert.equal(r.assignments.length, r.requiredStages);
      assert(r.auditEvents.length > 0);
    }
    const rejected = requests.find((r) => r.status === "REJECTED")!;
    assert(rejected.assignments[0].decision?.rejectionReason);
    const r = requests.find((r) => r.amount.equals("10001"))!;
    for (const amount of ["0", "-1"])
      await rejectsMutation(
        (tx) => tx.request.update({ where: { id: r.id }, data: { amount } }),
        "P2004",
      );
    await rejectsMutation(
      (tx) =>
        tx.request.update({ where: { id: r.id }, data: { requiredStages: 1 } }),
      "P2004",
    );
    const a = r.assignments.find((a) => a.stage === 1)!;
    await rejectsMutation(
      (tx) =>
        tx.approvalAssignment.create({
          data: { requestId: r.id, stage: 1, approverId: admin.id },
        }),
      "P2002",
    );
    await rejectsMutation(
      (tx) =>
        tx.approvalAssignment.update({
          where: { requestId_stage: { requestId: r.id, stage: 2 } },
          data: { approverId: a.approverId },
        }),
      "P2002",
    );
    const d = rejected.assignments[0].decision!;
    await rejectsMutation(
      (tx) =>
        tx.approvalDecision.create({
          data: {
            assignmentId: d.assignmentId,
            actorId: d.actorId,
            stage: d.stage,
            outcome: "APPROVED",
          },
        }),
      "P2002",
    );
    await rejectsMutation(
      (tx) =>
        tx.approvalDecision.update({
          where: { id: d.id },
          data: { rejectionReason: " " },
        }),
      "P2004",
    );
    await rejectsMutation(
      (tx) =>
        tx.auditEvent.update({
          where: { id: r.auditEvents[0].id },
          data: { stage: 1 },
        }),
      "P2004",
    );
    await rejectsMutation(
      (tx) => tx.auditEvent.delete({ where: { id: r.auditEvents[0].id } }),
      "P2004",
    );
  } finally {
    await prisma.$disconnect();
  }
});
