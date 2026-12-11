// Pure throttling rules (no I/O) so they can be unit-tested. Counting is done in lib/auth/throttle.ts.

export const LOGIN_WINDOW_MIN = 15;
export const LOGIN_MAX_PER_EMAIL = 5;   // failed sign-ins per account per window
export const LOGIN_MAX_PER_IP = 20;     // failed sign-ins per address per window
export const RESET_WINDOW_MIN = 60;
export const RESET_MAX_PER_EMAIL = 3;   // reset e-mails per address per window
export const RESET_MAX_PER_IP = 10;

export type Decision = { blocked: boolean; reason?: "email" | "ip" };

export function decide(emailCount: number, ipCount: number | null, maxEmail: number, maxIp: number): Decision {
  if (emailCount >= maxEmail) return { blocked: true, reason: "email" };
  if (ipCount !== null && ipCount >= maxIp) return { blocked: true, reason: "ip" };
  return { blocked: false };
}
export const sinceIso = (minutes: number, now = Date.now()) => new Date(now - minutes * 60_000).toISOString();
export const THROTTLE_MESSAGE = `Too many attempts. Please wait ${LOGIN_WINDOW_MIN} minutes and try again, or contact your administrator.`;
