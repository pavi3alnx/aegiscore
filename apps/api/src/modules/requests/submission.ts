import type { PrismaClient, Prisma } from "../../generated/prisma/client.js";
import { createHash } from "node:crypto";
import { ApiError } from "../../lib/errors.js";
import { activeRole, details, snapshot } from "./data.js";
import { submission } from "./validation.js";
export async function submitRequest(
  db: PrismaClient,
  actorId: string,
  input: unknown,
  key?: string,
) {
  const data = submission(input);
  if (key !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(key))
    throw new ApiError(
      400,
      "INVALID_IDEMPOTENCY_KEY",
      "Idempotency-Key must be 8-128 ASCII letters, digits or . _ : - and start with a letter or digit",
    );
  const payloadHash = createHash("sha256")
    .update(JSON.stringify({ ...data, amount: data.amount.toFixed(2) }))
    .digest("hex");
  if (data.assignments.some((a) => a.approverId === actorId))
    throw new ApiError(
      400,
      "INVALID_APPROVER",
      "Requester cannot be assigned as approver",
    );
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(73103, 1)`;
    await activeRole(tx, actorId, "REQUESTER");
    if (key) {
      const receipt = await tx.submissionReceipt.findUnique({
        where: { requesterId_key: { requesterId: actorId, key } },
      });
      if (receipt) {
        if (receipt.payloadHash !== payloadHash)
          throw new ApiError(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Idempotency-Key was already used for a different submission",
          );
        const request = receipt.response as Prisma.JsonObject;
        return { request, version: Number(request.version) };
      }
    }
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
    const response = JSON.parse(JSON.stringify(request)) as Prisma.JsonObject;
    if (key)
      await tx.submissionReceipt.create({
        data: {
          requesterId: actorId,
          key,
          payloadHash,
          requestId: request.id,
          response,
        },
      });
    return { request: response, version: request.version };
  });
}
