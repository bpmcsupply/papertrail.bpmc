// Content-Security-Policy builder (pure; unit-tested). Used by middleware, which adds a fresh nonce to every response.

export type CspMode = "enforce" | "report-only";
export const cspMode = (v: string | undefined): CspMode => (v?.trim().toLowerCase() === "enforce" ? "enforce" : "report-only");
export const cspHeaderName = (m: CspMode) => (m === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only");

export function newNonce(): string {
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  let s = ""; b.forEach((x) => { s += String.fromCharCode(x); });
  return btoa(s);
}

export function buildCsp(opts: { nonce: string; supabaseUrl?: string; dev?: boolean }): string {
  let origin = "", ws = "";
  try { const u = new URL(opts.supabaseUrl ?? ""); origin = u.origin; ws = `wss://${u.host}`; } catch { /* not configured: only 'self' */ }
  const list = (...x: (string | false | undefined)[]) => x.filter(Boolean).join(" ");
  const d = [
    ["default-src", "'self'"],
    // 'strict-dynamic' lets the nonce-approved Next.js scripts load their own chunks; no 'unsafe-inline' for scripts
    ["script-src", list("'self'", `'nonce-${opts.nonce}'`, "'strict-dynamic'", opts.dev && "'unsafe-eval'")],
    ["style-src", "'self' 'unsafe-inline'"],            // Tailwind/Next/Radix emit inline style attributes
    ["img-src", list("'self'", "blob:", "data:", origin)],
    ["font-src", "'self' data:"],
    ["connect-src", list("'self'", origin, ws, opts.dev && "ws://localhost:*")],
    ["media-src", "'self' blob:"],                      // camera preview in the QR scanner
    ["worker-src", "'self' blob:"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ...(opts.dev ? [] : [["upgrade-insecure-requests", ""]]),
  ];
  return d.map(([k, v]) => (v ? `${k} ${v}` : k)).join("; ");
}
