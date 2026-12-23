import { prisma } from "../src/lib/prisma.js";

const fixtureEmails = [
  "admin@aegiscore.example",
  "requester@aegiscore.example",
  "approver-one@aegiscore.example",
  "approver-two@aegiscore.example",
];
const requestIds = Array.from(
  { length: 4 },
  (_, index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
);

function databaseName() {
  const rawUrl = process.env.DATABASE_URL;
  const target = process.env.SEED_TARGET_DATABASE;
  if (!rawUrl || !target)
    throw new Error("DATABASE_URL and SEED_TARGET_DATABASE are required");
  const url = new URL(rawUrl);
  const actual = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new Error("DATABASE_URL must be a PostgreSQL URL");
  if (actual !== target || actual !== "aegiscore_demo")
    throw new Error(
      "Refusing fixture cleanup; explicitly target aegiscore_demo",
    );
  return actual;
}

async function main() {
  if (process.env.NODE_ENV !== "development")
    throw new Error("Fixture cleanup requires development mode");
  databaseName();
  if (!process.argv.includes("--confirm-fixture-cleanup"))
    throw new Error(
      "Pass --confirm-fixture-cleanup to remove only the known integration fixture data",
    );

  await prisma.$transaction(async (tx) => {
    for (const id of requestIds) {
      const request = await tx.request.findUnique({
        where: { id },
        include: { requester: { select: { email: true } } },
      });
      if (!request) continue;
      if (
        request.requester.email !== "requester@aegiscore.example" ||
        ![
          "Development workflow fixture",
          "Development integration fixture",
        ].includes(request.reason)
      )
        throw new Error(
          "A known fixture request ID has different data; no cleanup was applied",
        );
      await tx.auditEvent.deleteMany({ where: { requestId: id } });
      await tx.approvalDecision.deleteMany({
        where: { assignment: { requestId: id } },
      });
      await tx.approvalAssignment.deleteMany({ where: { requestId: id } });
      await tx.submissionReceipt.deleteMany({ where: { requestId: id } });
      await tx.request.delete({ where: { id } });
    }

    for (const email of fixtureEmails) {
      const user = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (!user) continue;
      const [requests, assignments, decisions, events, receipts] =
        await Promise.all([
          tx.request.count({ where: { requesterId: user.id } }),
          tx.approvalAssignment.count({ where: { approverId: user.id } }),
          tx.approvalDecision.count({ where: { actorId: user.id } }),
          tx.auditEvent.count({ where: { actorId: user.id } }),
          tx.submissionReceipt.count({ where: { requesterId: user.id } }),
        ]);
      if (requests + assignments + decisions + events + receipts > 0)
        throw new Error(
          "A known fixture account is linked to other data; no cleanup was applied",
        );
      await tx.userRole.deleteMany({ where: { userId: user.id } });
      await tx.user.delete({ where: { id: user.id } });
    }
  });
  console.log(
    "Removed only the identified legacy fixture requests and accounts from aegiscore_demo.",
  );
}

main()
  .catch(() => {
    console.error(
      "Fixture cleanup stopped safely; inspect the dedicated demo database before retrying.",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
