import { pagination } from "./validation.js";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { requireRoles } from "../../middleware/authorize.js";
import { submitRequest } from "./submission.js";
import { decideRequest } from "./decisions.js";
import { ownRequests, requestHistory, approvalInbox } from "./queries.js";
export function requestRoutes(db: PrismaClient) {
  const router = Router();
  router.post("/", requireRoles("REQUESTER"), async (req, res) => {
    const result = await submitRequest(
      db,
      req.identity!.id,
      req.body,
      req.get("idempotency-key"),
    );
    res
      .status(201)
      .set("ETag", `"${result.version}"`)
      .json({ request: result.request });
  });
  router.get("/", requireRoles("REQUESTER"), async (req, res) => {
    res.json(await ownRequests(db, req.identity!.id, req.query));
  });
  router.get("/:id/history", async (req, res) => {
    const result = await requestHistory(db, req.identity!, req.params.id);
    res.set("ETag", `"${result.request.version}"`).json(result);
  });
  router.post("/:id/decisions", requireRoles("APPROVER"), async (req, res) => {
    const result = await decideRequest(
      db,
      req.identity!.id,
      req.params.id,
      req.body,
      req.get("if-match"),
    );
    res.status(201).set("ETag", `"${result.request.version}"`).json(result);
  });
  return router;
}
export function approvalRoutes(db: PrismaClient) {
  const router = Router();
  router.get("/inbox", requireRoles("APPROVER"), async (req, res) => {
    res.json(await approvalInbox(db, req.identity!.id, req.query));
  });
  return router;
}

export function approverRoutes(db: PrismaClient) {
  const router = Router();
  router.get("/", requireRoles("REQUESTER"), async (req, res) => {
    const { limit, cursor } = pagination(req.query);
    const users = await db.user.findMany({
      where: {
        isActive: true,
        id: { not: req.identity!.id, ...(cursor ? { gt: cursor } : {}) },
        roles: { some: { role: { name: "APPROVER" } } },
      },
      orderBy: { id: "asc" },
      take: limit + 1,
      select: { id: true, displayName: true },
    });
    res.json({
      approvers: users.slice(0, limit),
      nextCursor: users.length > limit ? users[limit - 1].id : null,
    });
  });
  return router;
}
