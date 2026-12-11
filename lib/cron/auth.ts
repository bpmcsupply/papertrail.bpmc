import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Authenticates a scheduled-job request. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
 * Fails closed: no secret, a short secret, or a missing header never authorizes. Comparison is
 * constant-time (both sides are hashed first so lengths cannot leak).
 */
export function isAuthorizedCron(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16) return false;
  if (!authorization || !authorization.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(authorization.slice(7)).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}
