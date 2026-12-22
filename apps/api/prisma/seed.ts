import bcrypt from "bcrypt";
import { prisma } from "../src/lib/prisma.js";
import { Prisma, RoleName } from "../src/generated/prisma/client.js";
async function main() {
 if (process.env.NODE_ENV !== "development") throw new Error("Seed requires NODE_ENV=development and a development-only database");
 const password = process.env.SEED_PASSWORD;
 if (!password) throw new Error("SEED_PASSWORD is required");
 const passwordHash = await bcrypt.hash(password, 12);
 await prisma.$transaction(async (tx) => {
  const roles = new Map<string, string>();
  for (const name of Object.values(RoleName)) {
   const role = await tx.role.upsert({ where: { name }, update: {}, create: { name } });
   roles.set(name, role.id);
  }
  const users = [];
  const profiles = [ ["admin", ["ADMIN", "REQUESTER"]], ["requester", ["REQUESTER"]], ["approver-one", ["APPROVER"]], ["approver-two", ["APPROVER"]] ] as const;
  for (const [name, names] of profiles) {
   const user = await tx.user.upsert({ where: { email: `${name}@aegiscore.example` }, update: {}, create: { email: `${name}@aegiscore.example`, displayName: name, passwordHash } });
   users.push(user);
   for (const roleName of names) {
    const roleId = roles.get(roleName)!;
    await tx.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId } }, update: {}, create: { userId: user.id, roleId } });
   }
  }
  for (let index = 0; index < 4; index++) {
   const id = `00000000-0000-4000-8000-00000000000${index + 1}`;
   if (await tx.request.findUnique({ where: { id } })) continue;
   const amount = ["9999", "10000", "10001", "250"][index];
   const requiredStages = index === 2 ? 2 : 1;
   const rejected = index === 3;
   // Omit reference and version: PostgreSQL allocates a trusted reference and defaults version to 1.
   // Existing fixture references are preserved by the early return above.
   const request = await tx.request.create({ data: { id, requesterId: users[1].id, type: index === 2 ? "ACCESS" : "EXPENSE", category: index === 2 ? "SYSTEM_ACCESS" : "TRAVEL", reason: "Development demonstration", amount: new Prisma.Decimal(amount), requiredStages, activeStage: rejected ? null : 1, status: rejected ? "REJECTED" : "PENDING" } });
   let firstAssignment = "";
   for (let stage = 1; stage <= requiredStages; stage++) {
    const assignment = await tx.approvalAssignment.create({ data: { requestId: id, stage, approverId: users[stage + 1].id } });
    if (stage === 1) firstAssignment = assignment.id;
   }
   await tx.auditEvent.create({ data: { actorId: users[1].id, requestId: id, action: "REQUEST_SUBMITTED", occurredAt: request.submittedAt, newState: { status: "PENDING", activeStage: 1 } } });
   if (rejected) {
    const decision = await tx.approvalDecision.create({ data: { assignmentId: firstAssignment, actorId: users[2].id, stage: 1, outcome: "REJECTED", rejectionReason: "Sample expense lacks supporting evidence" } });
    await tx.auditEvent.create({ data: { actorId: users[2].id, requestId: id, stage: 1, action: "REQUEST_REJECTED", occurredAt: decision.decidedAt, previousState: { status: "PENDING", activeStage: 1 }, newState: { status: "REJECTED", activeStage: null } } });
   }
  }
 });
 console.log("Development seed complete (existing fixtures preserved).");
}
main().catch(() => { console.error("Seed failed; check development configuration and database availability."); process.exitCode = 1; }).finally(() => prisma.$disconnect());
