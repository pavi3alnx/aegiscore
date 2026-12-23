export interface AuthConfig {
  secret: string;
  issuer: string;
  audience: string;
  ttl: number;
}
export function readAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): AuthConfig {
  const secret = env.JWT_SECRET;
  if (
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    /placeholder|change-me|replace/i.test(secret)
  )
    throw new Error(
      "JWT_SECRET must be a non-placeholder secret of at least 32 bytes",
    );
  const ttl = Number(env.JWT_TTL_SECONDS ?? "3600");
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 3600)
    throw new Error("JWT_TTL_SECONDS must be an integer from 60 to 3600");
  const issuer = env.JWT_ISSUER?.trim();
  const audience = env.JWT_AUDIENCE?.trim();
  if (!issuer || !audience)
    throw new Error("JWT_ISSUER and JWT_AUDIENCE are required");
  return { secret, issuer, audience, ttl };
}
