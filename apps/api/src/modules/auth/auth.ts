import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import type { PrismaClient, RoleName } from "../../generated/prisma/client.js";
import type { AuthConfig } from "../../lib/config.js";
import { ApiError } from "../../lib/errors.js";
const identitySelect = {
  id: true,
  email: true,
  displayName: true,
  isActive: true,
  roles: { select: { role: { select: { name: true } } } },
} as const;
export type Identity = {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  roles: RoleName[];
};
declare global {
  namespace Express {
    interface Request {
      identity?: Identity;
      token?: { hash: string; expiresAt: Date };
    }
  }
}
export function createAuth(db: PrismaClient, config: AuthConfig) {
  // Equal-cost bcrypt verification for unknown users; no reusable plaintext credential.
  const dummyHash = bcrypt.hash(randomBytes(32).toString("hex"), 12);
  const invalid = () =>
    new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  const login: RequestHandler = async (req, res) => {
    const { email, password } = req.body ?? {};
    if (
      typeof email !== "string" ||
      !email.trim() ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== "string" ||
      !password ||
      Buffer.byteLength(password) > 72
    )
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Valid email and password are required",
      );
    const user = await db.user.findUnique({
      where: { email: email.trim() },
      select: { ...identitySelect, passwordHash: true },
    });
    const matches = await bcrypt.compare(
      password,
      user?.passwordHash ?? (await dummyHash),
    );
    if (!user || !matches || !user.isActive) throw invalid();
    const accessToken = jwt.sign({}, config.secret, {
      jwtid: randomUUID(),
      algorithm: "HS256",
      subject: user.id,
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: config.ttl,
    });
    res.set("Cache-Control", "no-store").json({
      accessToken,
      tokenType: "Bearer",
      expiresIn: config.ttl,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        roles: user.roles.map((r) => r.role.name),
      },
    });
  };
  const authenticate: RequestHandler = async (req, res, next) => {
    const header = req.get("authorization");
    const match = header?.match(/^Bearer ([^\s]+)$/i);
    if (!match || match[1].length > 4096)
      throw new ApiError(
        401,
        "UNAUTHENTICATED",
        "A valid bearer token is required",
      );
    let subject: string;
    let expiresAt: Date;
    try {
      const payload = jwt.verify(match[1], config.secret, {
        algorithms: ["HS256"],
        issuer: config.issuer,
        audience: config.audience,
        maxAge: config.ttl,
      });
      if (
        typeof payload === "string" ||
        typeof payload.exp !== "number" ||
        typeof payload.iat !== "number" ||
        typeof payload.sub !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          payload.sub,
        )
      )
        throw new Error("Invalid claims");
      subject = payload.sub;
      expiresAt = new Date(payload.exp * 1000);
    } catch {
      throw new ApiError(
        401,
        "UNAUTHENTICATED",
        "A valid bearer token is required",
      );
    }
    const hash = createHash("sha256").update(match[1]).digest("hex");
    if (await db.revokedToken.findUnique({ where: { tokenHash: hash } }))
      throw new ApiError(
        401,
        "UNAUTHENTICATED",
        "A valid bearer token is required",
      );
    req.token = { hash, expiresAt };
    const user = await db.user.findUnique({
      where: { id: subject },
      select: identitySelect,
    });
    if (!user?.isActive)
      throw new ApiError(
        401,
        "UNAUTHENTICATED",
        "A valid bearer token is required",
      );
    req.identity = {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      isActive: user.isActive,
      roles: user.roles.map((r) => r.role.name),
    };
    res.set("Cache-Control", "no-store");
    next();
  };
  const logout: RequestHandler = async (req, res) => {
    await db.$transaction(async (tx) => {
      await tx.revokedToken.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      await tx.revokedToken.upsert({
        where: { tokenHash: req.token!.hash },
        update: {},
        create: { tokenHash: req.token!.hash, expiresAt: req.token!.expiresAt },
      });
    });
    res.status(204).end();
  };
  return { login, authenticate, logout };
}
