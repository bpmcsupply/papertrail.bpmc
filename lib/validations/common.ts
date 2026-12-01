import { z } from "zod";

export const optionalText = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
export const optionalEmail = z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email address").max(254)]);
export const optionalUuid = z.union([z.literal(""), z.string().uuid()]);

export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128, "Use at most 128 characters")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Include at least one letter and one number");

/** Strip characters that have meaning inside a PostgREST .or() filter. */
export function sanitizeSearch(q: string | undefined): string {
  return (q ?? "").replace(/[,()%*\\:"'`;]/g, " ").trim().slice(0, 80);
}

export function toNull(v: string | undefined | null): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

export function parsePage(v: string | undefined): number {
  const n = Number.parseInt(v ?? "1", 10);
  return Number.isFinite(n) && n > 0 && n < 100000 ? n : 1;
}
