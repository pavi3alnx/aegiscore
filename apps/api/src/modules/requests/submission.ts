import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { activeRole, details, snapshot } from "./data.js";
import { submission } from "./validation.js";
export async function submitRequest(
  db: PrismaClient,
  actorId: string,
  input: unknown,
) {
  const data = submission(input);
  if (data.assignments.some((a) => a.approverId === actorId))
    throw new ApiError(
      400,
      "INVALID_APPROVER",
      "Requester cannot be assigned as approver",
    );
  return db.$transaction(async (tx) => {
    await activeRole(tx, actorId, "REQUESTER");
    for (const a of data.assignments) {
      if (
        !(await tx.user.findFirst({
          where: {
            id: a.approverId,
            isActive: true,
            roles: { some: { role: { name: "APPROVER" } } },
          },
          select: { id: true },
        }))
      )
        throw new ApiError(
          400,
          "INVALID_APPROVER",
          "Selected approvers must be active APPROVER users",
        );
    }
    const { assignments, ...fields } = data;
    const request = await tx.request.create({
      data: {
        ...fields,
        requesterId: actorId,
        status: "PENDING",
        activeStage: 1,
        assignments: { create: assignments },
      },
      include: details,
    });
    await tx.auditEvent.create({
      data: {
        requestId: request.id,
        actorId,
        action: "REQUEST_SUBMITTED",
        newState: snapshot(request),
      },
    });
    return request;
  });
}
