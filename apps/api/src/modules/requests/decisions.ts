import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { activeRole, details, snapshot } from "./data.js";
import { identifier, decision } from "./validation.js";
export async function decideRequest(
  db: PrismaClient,
  actorId: string,
  id: unknown,
  input: unknown,
  match: string | undefined,
) {
  const requestId = identifier(id);
  const command = decision(input, match);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(73103, 1)`;
    // Lock before reading state. Parameterized UUID input; no interpolated SQL text.
    await tx.$queryRaw`SELECT id FROM requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    await activeRole(tx, actorId, "APPROVER");
    const before = await tx.request.findUnique({
      where: { id: requestId },
      include: details,
    });
    if (!before) throw new ApiError(404, "NOT_FOUND", "Request not found");
    if (before.requesterId === actorId)
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Requester cannot decide their own request",
      );
    if (!before.assignments.some((a) => a.approverId === actorId))
      throw new ApiError(403, "FORBIDDEN", "Request is not assigned to you");
    if (before.status !== "PENDING" || before.version !== command.version)
      throw new ApiError(
        409,
        "STALE_REQUEST",
        "Request state has changed; reload before deciding",
      );
    const stage = before.activeStage!;
    const assignment = before.assignments.find((a) => a.stage === stage);
    if (!assignment || assignment.approverId !== actorId)
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the current assigned approver can decide",
      );
    if (
      assignment.decision ||
      before.assignments.some(
        (a) =>
          a.stage < stage &&
          (a.decision?.outcome !== "APPROVED" ||
            a.decision.actorId === actorId),
      )
    )
      throw new ApiError(
        409,
        "INVALID_STAGE",
        "Stage has already been decided or previous approval is missing",
      );
    if (
      before.assignments.length !== before.requiredStages ||
      new Set(before.assignments.map((a) => a.approverId)).size !==
        before.requiredStages ||
      before.assignments.some((a) => a.approverId === before.requesterId)
    )
      throw new ApiError(
        409,
        "INVALID_ASSIGNMENTS",
        "Request assignments are inconsistent",
      );
    const rejected = command.decision === "REJECT";
    const final = stage === before.requiredStages;
    const status = rejected ? "REJECTED" : final ? "APPROVED" : "PENDING";
    const activeStage = status === "PENDING" ? stage + 1 : null;
    const changed = await tx.request.updateMany({
      where: {
        id: requestId,
        version: command.version,
        status: "PENDING",
        activeStage: stage,
      },
      data: { status, activeStage, version: { increment: 1 } },
    });
    if (changed.count !== 1)
      throw new ApiError(
        409,
        "STALE_REQUEST",
        "Request state has changed; reload before deciding",
      );
    const result = await tx.approvalDecision.create({
      data: {
        assignmentId: assignment.id,
        actorId,
        stage,
        outcome: rejected ? "REJECTED" : "APPROVED",
        rejectionReason: command.rejectionReason,
      },
    });
    const after = await tx.request.findUniqueOrThrow({
      where: { id: requestId },
      include: details,
    });
    const actions = rejected
      ? ["REQUEST_REJECTED" as const]
      : [
          "APPROVAL_GRANTED" as const,
          final
            ? ("REQUEST_APPROVED" as const)
            : ("APPROVAL_STAGE_ADVANCED" as const),
        ];
    await tx.auditEvent.createMany({
      data: actions.map((action) => ({
        requestId,
        actorId,
        action,
        stage,
        occurredAt: result.decidedAt,
        previousState: snapshot(before),
        newState: snapshot(after),
      })),
    });
    return { request: after, decision: result };
  });
}
