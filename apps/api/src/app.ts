import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { PrismaClient } from "./generated/prisma/client.js";
import type { AuthConfig } from "./lib/config.js";
import { ApiError, errorHandler } from "./lib/errors.js";
import { createAuth } from "./modules/auth/auth.js";
import { userRoutes } from "./modules/users/users.js";
import { requestRoutes, approvalRoutes } from "./modules/requests/routes.js";
import { adminRoutes, auditRoutes } from "./modules/admin/admin.js";
export function createApp(db: PrismaClient, config: AuthConfig) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "16kb" }));
  const auth = createAuth(db, config);
  app.post(
    "/api/v1/auth/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json({
          error: { code: "RATE_LIMITED", message: "Too many login attempts" },
        });
      },
    }),
    auth.login,
  );
  app.post("/api/v1/auth/logout", auth.authenticate, auth.logout);
  app.get("/api/v1/users/me", auth.authenticate, (req, res) => {
    res.json({ user: req.identity });
  });
  app.use("/api/v1/users", auth.authenticate, userRoutes(db));
  app.use("/api/v1/admin", auth.authenticate, adminRoutes(db));
  app.use("/api/v1/audit", auth.authenticate, auditRoutes(db));
  app.use("/api/v1/requests", auth.authenticate, requestRoutes(db));
  app.use("/api/v1/approvals", auth.authenticate, approvalRoutes(db));
  app.use(() => {
    throw new ApiError(404, "NOT_FOUND", "Route not found");
  });
  app.use(errorHandler);
  return app;
}
