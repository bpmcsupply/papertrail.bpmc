import { AlertTriangle } from "lucide-react";

const SETUP = new Set(["PGRST200", "PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"]);
export const isSetupError = (code?: string | null) => !!code && SETUP.has(code);

/** Shown instead of a confusing 404 / empty page when the paper-trail migration has not been applied. */
export function SetupNotice({ code, what = "20261201000900_paper_trail_province.sql" }: { code?: string | null; what?: string }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>This page needs database migration <code>{what}</code>{code ? ` (${code})` : ""}. Apply it in order after the earlier migrations, then reload. <code>npm run db:check</code> lists anything missing.</p>
    </div>
  );
}
