import bcrypt from "bcrypt";
import { readFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma.js";
import { Prisma, RoleName } from "../src/generated/prisma/client.js";
import {
  demoCredentialsPath,
  demoUsers,
  parseDemoCredentials,
} from "../src/lib/demo-users.js";

const testProfiles = [
  {
    email: "admin@aegiscore.example",
    displayName: "admin",
    roles: ["ADMIN", "REQUESTER"],
  },
  {
    email: "requester@aegiscore.example",
    displayName: "requester",
    roles: ["REQUESTER"],
  },
  {
    email: "approver-one@aegiscore.example",
    displayName: "approver-one",
    roles: ["APPROVER"],
  },
  {
    email: "approver-two@aegiscore.example",
    displayName: "approver-two",
    roles: ["APPROVER"],
  },
] as const;

function verifiedDatabaseName() {
  const rawUrl = process.env.DATABASE_URL;
  const confirmedName = process.env.SEED_TARGET_DATABASE;
  if (!rawUrl || !confirmedName)
    throw new Error("DATABASE_URL and SEED_TARGET_DATABASE are required");
  let actualName: string;
  try {
    const url = new URL(rawUrl);
    if (!new Set(["postgres:", "postgresql:"]).has(url.protocol))
      throw new Error();
    actualName = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL");
  }
  if (!actualName || actualName !== confirmedName || actualName === "aegiscore")
    throw new Error(
      "Refusing seed because the confirmed target database does not match a dedicated database",
    );
  return actualName;
}

async function main() {
  if (process.env.NODE_ENV !== "development")
    throw new Error("Seed requires NODE_ENV=development");
  verifiedDatabaseName();
  const fixturePassword = process.env.SEED_PASSWORD;
  if (!fixturePassword || Buffer.byteLength(fixturePassword, "utf8") > 72)
    throw new Error("SEED_PASSWORD must be set and no more than 72 bytes");
  const credentials = parseDemoCredentials(
    await readFile(demoCredentialsPath, "utf8").catch(() => {
      throw new Error("Run npm run db:demo-credentials before seeding");
    }),
  );
  const fixtureHash = await bcrypt.hash(fixturePassword, 12);

  await prisma.$transaction(async (tx) => {
    const roleIds = new Map<RoleName, string>();
    for (const name of Object.values(RoleName)) {
      const role = await tx.role.upsert({
        where: { name },
        update: {},
        create: { name },
      });
      roleIds.set(name, role.id);
    }

    const fixtures = [];
    for (const profile of testProfiles) {
      const user = await tx.user.upsert({
        where: { email: profile.email },
        update: { passwordHash: fixtureHash, isActive: true },
        create: {
          email: profile.email,
          displayName: profile.displayName,
          passwordHash: fixtureHash,
        },
      });
      fixtures.push(user);
      for (const roleName of profile.roles) {
        const roleId = roleIds.get(roleName as RoleName)!;
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: user.id, roleId } },
          update: {},
          create: { userId: user.id, roleId },
        });
      }
      await tx.userRole.deleteMany({
        where: {
          userId: user.id,
          roleId: { notIn: profile.roles.map((name) => roleIds.get(name)!) },
        },
      });
    }

    for (const profile of demoUsers) {
      const password = credentials.get(profile.email)!;
      const passwordHash = await bcrypt.hash(password, 12);
      const user = await tx.user.upsert({
        where: { email: profile.email },
        update: {
          displayName: profile.displayName,
          passwordHash,
          isActive: true,
        },
        create: {
          email: profile.email,
          displayName: profile.displayName,
          passwordHash,
          isActive: true,
        },
      });
      const roleId = roleIds.get(profile.role as RoleName)!;
      await tx.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId } },
        update: {},
        create: { userId: user.id, roleId },
      });
      await tx.userRole.deleteMany({
        where: { userId: user.id, roleId: { not: roleId } },
      });
    }

    for (let index = 0; index < 4; index++) {
      const id = `00000000-0000-4000-8000-00000000000${index + 1}`;
      if (await tx.request.findUnique({ where: { id } })) continue;
      const amount = ["9999", "10000", "10001", "250"][index];
      const requiredStages = index === 2 ? 2 : 1;
      const rejected = index === 3;
      const request = await tx.request.create({
        data: {
          id,
          requesterId: fixtures[1].id,
          type: index === 2 ? "ACCESS" : "EXPENSE",
          category: index === 2 ? "SYSTEM_ACCESS" : "TRAVEL",
          reason: "Development integration fixture",
          amount: new Prisma.Decimal(amount),
          requiredStages,
          activeStage: rejected ? null : 1,
          status: rejected ? "REJECTED" : "PENDING",
        },
      });
      let firstAssignment = "";
      for (let stage = 1; stage <= requiredStages; stage++) {
        const assignment = await tx.approvalAssignment.create({
          data: {
            requestId: id,
            stage,
            approverId: fixtures[stage + 1].id,
          },
        });
        if (stage === 1) firstAssignment = assignment.id;
      }
      await tx.auditEvent.create({
        data: {
          actorId: fixtures[1].id,
          requestId: id,
          action: "REQUEST_SUBMITTED",
          occurredAt: request.submittedAt,
          newState: { status: "PENDING", activeStage: 1 },
        },
      });
      if (rejected) {
        const decision = await tx.approvalDecision.create({
          data: {
            assignmentId: firstAssignment,
            actorId: fixtures[2].id,
            stage: 1,
            outcome: "REJECTED",
            rejectionReason: "Sample request lacks supporting evidence",
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: fixtures[2].id,
            requestId: id,
            stage: 1,
            action: "REQUEST_REJECTED",
            occurredAt: decision.decidedAt,
            previousState: { status: "PENDING", activeStage: 1 },
            newState: { status: "REJECTED", activeStage: null },
          },
        });
      }
    }
  });

  console.log(
    "Development seed complete: 10 demo accounts and 4 retained integration fixtures.",
  );
}

main()
  .catch(() => {
    console.error(
      "Seed failed; check the confirmed development database and local credential file.",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
