import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { RoleName } from "../../generated/prisma/client.js";
import { requireRoles } from "../../middleware/authorize.js";
import { ApiError } from "../../lib/errors.js";
export function userRoutes(db: PrismaClient) {
  const router = Router();
  router.use(requireRoles("ADMIN"));
  router.get("/", async (req, res) => {
    const limit = Number(req.query.limit ?? 20);
    const cursor = req.query.cursor;
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (cursor !== undefined &&
        (typeof cursor !== "string" || !/^[0-9a-f-]{36}$/i.test(cursor)))
    )
      throw new ApiError(400, "INVALID_INPUT", "Invalid pagination");
    const users = await db.user.findMany({
      take: limit + 1,
      ...(typeof cursor === "string"
        ? { cursor: { id: cursor }, skip: 1 }
        : {}),
      orderBy: { id: "asc" },
      select: {
        id: true,
        email: true,
        displayName: true,
        isActive: true,
        roles: { select: { role: { select: { name: true } } } },
      },
    });
    res.json({
      users: users
        .slice(0, limit)
        .map((u) => ({ ...u, roles: u.roles.map((r) => r.role.name) })),
      nextCursor: users.length > limit ? users[limit - 1].id : null,
    });
  });
  router.put("/:id/roles", async (req, res) => {
    const id = req.params.id;
    const roles: unknown = req.body?.roles;
    if (
      typeof id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      ) ||
      !Array.isArray(roles) ||
      !roles.every((r) => Object.values(RoleName).includes(r)) ||
      new Set(roles).size !== roles.length
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Valid user ID and unique roles are required",
      );
    const names = roles as RoleName[];
    await db.$transaction(async (tx) => {
      // All API role replacements share this transaction-scoped lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73103, 1)`;
      const caller = await tx.user.findFirst({
        where: {
          id: req.identity!.id,
          isActive: true,
          roles: { some: { role: { name: "ADMIN" } } },
        },
        select: { id: true },
      });
      if (!caller)
        throw new ApiError(403, "FORBIDDEN", "Insufficient permissions");
      if (!(await tx.user.findUnique({ where: { id }, select: { id: true } })))
        throw new ApiError(404, "NOT_FOUND", "User not found");
      const records = await tx.role.findMany({
        where: { name: { in: names } },
      });
      if (records.length !== names.length)
        throw new ApiError(
          500,
          "ROLE_CONFIGURATION",
          "Role configuration unavailable",
        );
      const remaining = await tx.user.count({
        where: {
          isActive: true,
          ...(names.includes("ADMIN") ? {} : { id: { not: id } }),
          roles: { some: { role: { name: "ADMIN" } } },
        },
      });
      if (remaining === 0)
        throw new ApiError(
          409,
          "LAST_ACTIVE_ADMIN",
          "At least one active administrator must remain",
        );
      if (
        !names.includes("APPROVER") &&
        (await tx.approvalAssignment.findFirst({
          where: {
            approverId: id,
            decision: null,
            request: { status: "PENDING" },
          },
          select: { id: true },
        }))
      )
        throw new ApiError(
          409,
          "PENDING_APPROVAL_ASSIGNMENTS",
          "Resolve pending approval assignments before removing APPROVER",
        );
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({
        data: records.map((role) => ({ userId: id, roleId: role.id })),
      });
    });
    res.json({ userId: id, roles: names });
  });
  return router;
}
