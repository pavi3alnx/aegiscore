import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Identity } from "../auth/auth.js";
import { ApiError } from "../../lib/errors.js";
import { details } from "./data.js";
import { identifier, pagination } from "./validation.js";
export async function ownRequests(
  db: PrismaClient,
  userId: string,
  query: Record<string, unknown>,
) {
  const { limit, cursor } = pagination(query);
  const rows = await db.request.findMany({
    where: { requesterId: userId, ...(cursor ? { id: { gt: cursor } } : {}) },
    orderBy: { id: "asc" },
    take: limit + 1,
    include: details,
  });
  return {
    requests: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}
export async function approvalInbox(
  db: PrismaClient,
  userId: string,
  query: Record<string, unknown>,
) {
  const { limit, cursor } = pagination(query);
  const rows = await db.request.findMany({
    where: {
      status: "PENDING",
      ...(cursor ? { id: { gt: cursor } } : {}),
      OR: [1, 2].map((stage) => ({
        activeStage: stage,
        assignments: { some: { stage, approverId: userId, decision: null } },
      })),
    },
    orderBy: { id: "asc" },
    take: limit + 1,
    include: details,
  });
  return {
    requests: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}
export async function requestHistory(
  db: PrismaClient,
  identity: Identity,
  id: unknown,
) {
  const requestId = identifier(id);
  // Repeatable-read snapshot keeps state, decisions and events consistent during a concurrent decision.
  return db.$transaction(
    async (tx) => {
      const request = await tx.request.findUnique({
        where: { id: requestId },
        include: details,
      });
      if (
        !request ||
        !(
          identity.roles.includes("ADMIN") ||
          request.requesterId === identity.id ||
          (identity.roles.includes("APPROVER") &&
            request.assignments.some((a) => a.approverId === identity.id))
        )
      )
        throw new ApiError(404, "NOT_FOUND", "Request not found");
      const auditEvents = await tx.auditEvent.findMany({
        where: { requestId },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      });
      return {
        request,
        decisions: request.assignments.flatMap((a) =>
          a.decision ? [a.decision] : [],
        ),
        auditEvents,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
