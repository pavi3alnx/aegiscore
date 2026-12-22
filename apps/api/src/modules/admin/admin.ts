import { Router } from "express";
import type {
  PrismaClient,
  RequestStatus,
} from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { requireRoles } from "../../middleware/authorize.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses = new Set<RequestStatus>(["PENDING", "APPROVED", "REJECTED"]);
const allowedFilters = new Set([
  "category",
  "stage",
  "state",
  "date",
  "from",
  "to",
  "limit",
  "cursor",
]);

function dateOnly(value: unknown, name: string) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value
  )
    throw new ApiError(400, "INVALID_INPUT", `Invalid ${name} date`);
  return new Date(`${value}T00:00:00.000Z`);
}

export function adminRoutes(db: PrismaClient) {
  const router = Router();
  router.use(requireRoles("ADMIN"));

  router.get("/overview", async (_req, res) => {
    const result = await db.$transaction(
      async (tx) => {
        const [
          totalRequests,
          pendingRequests,
          approvedRequests,
          rejectedRequests,
          activeUsers,
          grouped,
        ] = await Promise.all([
          tx.request.count(),
          tx.request.count({ where: { status: "PENDING" } }),
          tx.request.count({ where: { status: "APPROVED" } }),
          tx.request.count({ where: { status: "REJECTED" } }),
          tx.user.count({ where: { isActive: true } }),
          tx.request.groupBy({ by: ["status"], _count: { _all: true } }),
        ]);
        const byStatus = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
        for (const row of grouped) byStatus[row.status] = row._count._all;
        return {
          totalRequests,
          pendingRequests,
          approvedRequests,
          rejectedRequests,
          activeUsers,
          byStatus,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
    res.json(result);
  });

  return router;
}

export function auditRoutes(db: PrismaClient) {
  const router = Router();
  router.use(requireRoles("ADMIN"));
  router.get("/", async (req, res) => {
    const query = req.query as Record<string, unknown>;
    if (Object.keys(query).some((key) => !allowedFilters.has(key)))
      throw new ApiError(400, "INVALID_INPUT", "Unknown audit filter");
    const category = query.category;
    const stage = query.stage;
    const state = query.state;
    const date = query.date;
    const from = query.from;
    const to = query.to;
    const limitValue = query.limit ?? "20";
    const limit = typeof limitValue === "string" ? Number(limitValue) : NaN;
    const cursor = query.cursor;
    if (
      (category !== undefined &&
        (typeof category !== "string" ||
          !category.trim() ||
          category.trim().length > 100)) ||
      (stage !== undefined && stage !== "1" && stage !== "2") ||
      (state !== undefined &&
        (typeof state !== "string" || !statuses.has(state as RequestStatus))) ||
      typeof limitValue !== "string" ||
      !/^\d+$/.test(limitValue) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (cursor !== undefined &&
        (typeof cursor !== "string" || !uuid.test(cursor)))
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Invalid audit filters or pagination",
      );
    if (
      (date !== undefined && (from !== undefined || to !== undefined)) ||
      (from === undefined) !== (to === undefined)
    )
      throw new ApiError(400, "INVALID_INPUT", "Use date or both from and to");

    const rangeStart =
      date !== undefined
        ? dateOnly(date, "date")
        : from !== undefined
          ? dateOnly(from, "from")
          : undefined;
    const rangeEnd =
      date !== undefined
        ? rangeStart
        : to !== undefined
          ? dateOnly(to, "to")
          : undefined;
    if (rangeStart && rangeEnd && rangeStart > rangeEnd)
      throw new ApiError(400, "INVALID_INPUT", "Audit date range is reversed");
    const endExclusive = rangeEnd
      ? new Date(rangeEnd.getTime() + 24 * 60 * 60 * 1000)
      : undefined;
    const rows = await db.auditEvent.findMany({
      where: {
        ...(typeof category === "string"
          ? { request: { category: category.trim() } }
          : {}),
        ...(typeof stage === "string" ? { stage: Number(stage) } : {}),
        ...(typeof state === "string"
          ? { newState: { path: ["status"], equals: state } }
          : {}),
        ...(rangeStart || endExclusive
          ? {
              occurredAt: {
                ...(rangeStart ? { gte: rangeStart } : {}),
                ...(endExclusive ? { lt: endExclusive } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(typeof cursor === "string"
        ? { cursor: { id: cursor }, skip: 1 }
        : {}),
      include: {
        actor: { select: { id: true, displayName: true } },
        request: {
          select: { id: true, reference: true, category: true, amount: true },
        },
      },
    });
    const events = rows.slice(0, limit);
    res.json({
      events,
      nextCursor: rows.length > limit ? events[events.length - 1].id : null,
    });
  });
  return router;
}
