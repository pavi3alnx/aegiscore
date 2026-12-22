import type { RequestHandler } from "express";
import type { RoleName } from "../generated/prisma/client.js";
import { ApiError } from "../lib/errors.js";
export function requireRoles(...roles: RoleName[]): RequestHandler {
  if (!roles.length) throw new Error("At least one role is required");
  return (req, _res, next) => {
    if (!req.identity)
      throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
    if (!roles.some((role) => req.identity!.roles.includes(role)))
      throw new ApiError(403, "FORBIDDEN", "Insufficient permissions");
    next();
  };
}
