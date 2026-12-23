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

  router.get("/requests", async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const allowed = new Set(["status", "limit", "cursor"]);
    const limitRaw = query.limit ?? "20";
    const limit = typeof limitRaw === "string" ? Number(limitRaw) : NaN;
    const cursor = query.cursor;
    const status = query.status;
    if (
      Object.keys(query).some((key) => !allowed.has(key)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (status !== undefined &&
        (typeof status !== "string" ||
          !statuses.has(status as RequestStatus))) ||
      (cursor !== undefined &&
        (typeof cursor !== "string" || !uuid.test(cursor)))
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Invalid request filters or pagination",
      );

    const rows = await db.request.findMany({
      where:
        typeof status === "string" ? { status: status as RequestStatus } : {},
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(typeof cursor === "string"
        ? { cursor: { id: cursor }, skip: 1 }
        : {}),
      include: {
        requester: { select: { id: true, displayName: true, email: true } },
        assignments: {
          orderBy: { stage: "asc" },
          include: {
            approver: { select: { id: true, displayName: true, email: true } },
            decision: true,
          },
        },
      },
    });
    const requests = rows.slice(0, limit);
    res.json({
      requests,
      nextCursor: rows.length > limit ? requests[requests.length - 1].id : null,
    });
  });

  router.get("/approvers", async (_req, res) => {
    const approvers = await db.user.findMany({
      where: {
        isActive: true,
        roles: { some: { role: { name: "APPROVER" } } },
      },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { id: true, displayName: true, email: true },
    });
    res.json({ approvers });
  });

  router.get("/requests/:id", async (req, res) => {
    const id = req.params.id;
    if (typeof id !== "string" || !uuid.test(id))
      throw new ApiError(400, "INVALID_INPUT", "Invalid request ID");
    const result = await db.$transaction(
      async (tx) => {
        const request = await tx.request.findUnique({
          where: { id },
          include: {
            requester: { select: { id: true, displayName: true, email: true } },
            assignments: {
              orderBy: { stage: "asc" },
              include: {
                approver: {
                  select: { id: true, displayName: true, email: true },
                },
                decision: {
                  include: {
                    actor: {
                      select: { id: true, displayName: true, email: true },
                    },
                  },
                },
              },
            },
          },
        });
        if (!request) throw new ApiError(404, "NOT_FOUND", "Request not found");
        const auditEvents = await tx.auditEvent.findMany({
          where: { requestId: id },
          orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
          include: {
            actor: { select: { id: true, displayName: true, email: true } },
          },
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
    res.set("ETag", `"${result.request.version}"`).json(result);
  });

  router.put("/requests/:id/assignments/:stage", async (req, res) => {
    const id = req.params.id;
    const stageRaw = req.params.stage;
    const stage = stageRaw === "1" ? 1 : stageRaw === "2" ? 2 : NaN;
    const approverId = req.body?.approverId;
    const ifMatch = req.get("if-match");
    const match = ifMatch && /^"([1-9]\d*)"$/.exec(ifMatch);
    if (
      typeof id !== "string" ||
      !uuid.test(id) ||
      ![1, 2].includes(stage) ||
      typeof approverId !== "string" ||
      !uuid.test(approverId) ||
      !match
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Valid request, stage, approver and If-Match version are required",
      );
    const expectedVersion = Number(match[1]);

    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73103, 1)`;
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const admin = await tx.user.findFirst({
        where: {
          id: req.identity!.id,
          isActive: true,
          roles: { some: { role: { name: "ADMIN" } } },
        },
        select: { id: true },
      });
      if (!admin)
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Active administrator role required",
        );
      const current = await tx.request.findUnique({
        where: { id },
        include: {
          assignments: {
            orderBy: { stage: "asc" },
            include: { decision: true },
          },
        },
      });
      if (!current) throw new ApiError(404, "NOT_FOUND", "Request not found");
      if (current.version !== expectedVersion)
        throw new ApiError(
          409,
          "STALE_REQUEST",
          "Request changed; refresh before reassignment",
        );
      if (current.status !== "PENDING")
        throw new ApiError(
          409,
          "REQUEST_CLOSED",
          "Closed requests cannot be reassigned",
        );
      const assignment = current.assignments.find(
        (item) => item.stage === stage,
      );
      if (!assignment || stage > current.requiredStages)
        throw new ApiError(404, "NOT_FOUND", "Approval stage not found");
      if (assignment.decision)
        throw new ApiError(
          409,
          "STAGE_COMPLETED",
          "A completed approval stage cannot be reassigned",
        );
      if (approverId === current.requesterId)
        throw new ApiError(
          400,
          "INVALID_APPROVER",
          "Requester cannot be assigned as approver",
        );
      if (
        current.assignments.some(
          (item) => item.stage !== stage && item.approverId === approverId,
        )
      )
        throw new ApiError(
          409,
          "DUPLICATE_APPROVER",
          "Two approval stages must have different approvers",
        );
      const eligible = await tx.user.findFirst({
        where: {
          id: approverId,
          isActive: true,
          roles: { some: { role: { name: "APPROVER" } } },
        },
        select: { id: true },
      });
      if (!eligible)
        throw new ApiError(
          400,
          "INVALID_APPROVER",
          "Approver must be an active user with the APPROVER role",
        );
      if (assignment.approverId === approverId)
        throw new ApiError(
          409,
          "ASSIGNMENT_UNCHANGED",
          "Stage already uses this approver",
        );

      const previousApproverId = assignment.approverId;
      const changed = await tx.request.updateMany({
        where: { id, status: "PENDING", version: expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ApiError(
          409,
          "STALE_REQUEST",
          "Request changed; refresh before reassignment",
        );
      await tx.approvalAssignment.update({
        where: { id: assignment.id },
        data: { approverId },
      });
      const updated = await tx.request.findUniqueOrThrow({ where: { id } });
      const event = await tx.auditEvent.create({
        data: {
          requestId: id,
          actorId: req.identity!.id,
          action: "APPROVER_REASSIGNED",
          stage,
          previousState: {
            status: current.status,
            activeStage: current.activeStage,
            version: current.version,
          },
          newState: {
            status: updated.status,
            activeStage: updated.activeStage,
            version: updated.version,
            previousApproverId,
            newApproverId: approverId,
          },
        },
      });
      return {
        assignment: await tx.approvalAssignment.findUniqueOrThrow({
          where: { id: assignment.id },
          include: {
            approver: {
              select: { id: true, displayName: true, email: true },
            },
          },
        }),
        event,
      };
    });
    res.json(result);
  });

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
