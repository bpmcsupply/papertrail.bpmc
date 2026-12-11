import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeAudit } from "@/lib/audit";
import { getOrgSettings } from "@/lib/settings";
import { parseReportFilters } from "@/lib/reports/params";
import { csvOf, describe, findReport, pdfOf } from "@/lib/reports/run";

/** CSV / PDF export of one report. Needs reports.export plus permission for that specific report; RLS limits the rows. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const { type } = await params;
  const def = findReport(type);
  if (!def) return new NextResponse("Unknown report", { status: 404 });
  if (!user.permissions.includes("reports.export") || !def.anyOf.some((p) => user.permissions.includes(p))) return new NextResponse("Forbidden", { status: 403 });

  const format = request.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const filters = parseReportFilters(Object.fromEntries(request.nextUrl.searchParams.entries()));
  const org = await getOrgSettings();
  const sb = await createClient();
  let res;
  try { res = await def.load({ sb, tz: org.timezone, filters }); }
  catch (e) { console.error("[reports] export failed", def.key, (e as { code?: string }).code, (e as Error).message); return new NextResponse("The report could not be generated", { status: 500 }); }

  await writeAudit({ userId: user.id, action: "report.exported", module: "reports", recordId: def.key, details: { report: def.key, format, filters, rows: res.rows.length, truncated: res.truncated } });
  const stamp = new Date().toISOString().slice(0, 10);
  const headers = { "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="${def.key}-${stamp}.${format}"`, ...(res.truncated ? { "X-Report-Truncated": "true" } : {}) };
  if (format === "csv") return new NextResponse(csvOf(res), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  const pdf = pdfOf(def, res, org.name, org.timezone, await describe(sb, def, filters));
  return new NextResponse(new Uint8Array(pdf), { headers: { ...headers, "Content-Type": "application/pdf" } });
}
