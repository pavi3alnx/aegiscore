import type { Prisma, RoleName } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
export const person = { id: true, displayName: true, email: true } as const;
export const details = {
  requester: { select: person },
  assignments: {
    orderBy: { stage: "asc" as const },
    include: { approver: { select: person }, decision: true },
  },
} as const;
export async function activeRole(
  tx: Prisma.TransactionClient,
  id: string,
  role: RoleName,
) {
  if (
    !(await tx.user.findFirst({
      where: { id, isActive: true, roles: { some: { role: { name: role } } } },
      select: { id: true },
    }))
  )
    throw new ApiError(403, "FORBIDDEN", "Active role required");
}
export function snapshot(r: {
  status: string;
  activeStage: number | null;
  version: number;
}) {
  return { status: r.status, activeStage: r.activeStage, version: r.version };
}
