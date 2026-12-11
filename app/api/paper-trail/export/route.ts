import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeAudit } from "@/lib/audit";
import { toCsv, type CsvColumn } from "@/lib/reports/csv";
import { TRAIL_COLUMNS, byOffice, trailLabel, type TrailRow } from "@/lib/documents/trail";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VIEW_PERMS = ["documents.view", "documents.view_all", "documents.view_registry", "documents.register"];

const DOC_COLUMNS: CsvColumn[] = [
  { key: "tracking_number", label: "Tracking number" }, { key: "title", label: "Document title or description" }, { key: "reference_number", label: "Reference number" },
  { key: "province_office", label: "Provincial Government office" }, { key: "provincial_contact", label: "Received by" },
  { key: "date_received", label: "Date received by hospital" }, { key: "date_forwarded", label: "Date forwarded" }, { key: "date_returned", label: "Date returned" },
  { key: "days_outstanding", label: "Days outstanding" }, { key: "turnaround_days", label: "Turnaround (days)" }, { key: "status_label", label: "Status" },
  { key: "open_issues", label: "Open problems" }, { key: "next_follow_up", label: "Next follow-up" }, { key: "remarks", label: "Remarks" },
];
const OFFICE_COLUMNS: CsvColumn[] = [
  { key: "office", label: "Provincial Government office" }, { key: "forwarded", label: "Forwarded" }, { key: "outstanding", label: "Still outstanding" },
  { key: "returned", label: "Returned" }, { key: "avgTurnaroundDays", label: "Average turnaround (days)" }, { key: "oldestOutstandingDays", label: "Oldest outstanding (days)" }, { key: "openIssues", label: "Open problems" },
];

/** CSV export of the paper trail. Rows come through RLS, so a user can only export what they may already see. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  if (!VIEW_PERMS.some((p) => (user.permissions as string[]).includes(p))) return new NextResponse("Forbidden", { status: 403 });

  const sp = request.nextUrl.searchParams;
  const type = sp.get("type") === "offices" ? "offices" : "documents";
  const from = DATE.test(sp.get("from") ?? "") ? sp.get("from")! : "";
  const to = DATE.test(sp.get("to") ?? "") ? sp.get("to")! : "";
  const status = ["Registered", "Forwarded", "Under Review", "Pending", "Returned", "DONE", "Completed", "Archived"].includes(sp.get("status") ?? "") ? sp.get("status")! : "";

  const supabase = await createClient();
  let q = supabase.from("paper_trail_v").select(TRAIL_COLUMNS).order("date_forwarded", { ascending: false, nullsFirst: false }).limit(5000);
  if (from) q = q.gte("date_forwarded", from);
  if (to) q = q.lte("date_forwarded", to);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) { console.error("[paper-trail] export failed", error.code, error.message); return new NextResponse("The report could not be generated", { status: 500 }); }

  const rows = (data ?? []) as unknown as TrailRow[];
  const csv = type === "offices"
    ? toCsv(OFFICE_COLUMNS, byOffice(rows) as unknown as Record<string, unknown>[])
    : toCsv(DOC_COLUMNS, rows.map((r) => ({ ...r, status_label: trailLabel(r.status) })) as unknown as Record<string, unknown>[]);
  await writeAudit({ userId: user.id, action: "report.exported", module: "paper_trail", details: { report: `paper_trail_${type}`, format: "csv", from, to, rows: rows.length } });
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="paper-trail-${type}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
