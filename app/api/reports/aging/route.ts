import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeAudit } from "@/lib/audit";
import { toCsv, type CsvColumn } from "@/lib/reports/csv";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const OFFICE_COLUMNS: CsvColumn[] = [
  { key: "province_office", label: "Provincial Government office" }, { key: "forwarded", label: "Documents forwarded" }, { key: "awaiting", label: "Still waiting" },
  { key: "overdue", label: "Overdue" }, { key: "critical", label: "Critical" }, { key: "oldest_tracking", label: "Oldest waiting document" }, { key: "oldest_days", label: "Oldest waiting (days)" },
  { key: "returned", label: "Returned" }, { key: "return_rate_pct", label: "Return rate %" }, { key: "avg_turnaround_days", label: "Average turnaround (days)" }, { key: "open_problems", label: "Open problems" },
];
const EMPLOYEE_COLUMNS: CsvColumn[] = [
  { key: "full_name", label: "Forwarded by" }, { key: "forwarded", label: "Documents forwarded" }, { key: "awaiting", label: "Still waiting" },
  { key: "overdue", label: "Overdue" }, { key: "critical", label: "Critical" }, { key: "returned", label: "Returned" }, { key: "avg_turnaround_days", label: "Average turnaround (days)" },
];

/** CSV export of the aging reports. Rows come through RLS, so a user can only export what they may already see. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  if (!user.permissions.includes("reports.export")) return new NextResponse("Forbidden", { status: 403 });

  const sp = request.nextUrl.searchParams;
  const type = sp.get("type") === "employees" ? "employees" : "offices";
  const from = DATE.test(sp.get("from") ?? "") ? sp.get("from")! : null;
  const to = DATE.test(sp.get("to") ?? "") ? sp.get("to")! : null;
  const office = (sp.get("office") ?? "").trim().slice(0, 200) || null;

  const supabase = await createClient();
  const { data, error } = type === "offices"
    ? await supabase.rpc("aging_report_offices", { p_from: from, p_to: to })
    : await supabase.rpc("aging_report_employees", { p_from: from, p_to: to, p_office: office });
  if (error) { console.error("[reports] aging export failed", error.code, error.message); return new NextResponse("The report could not be generated", { status: 500 }); }

  await writeAudit({ userId: user.id, action: "report.exported", module: "reports", details: { report: `aging_${type}`, format: "csv", from, to, office, rows: (data as unknown[]).length } });
  const csv = toCsv(type === "offices" ? OFFICE_COLUMNS : EMPLOYEE_COLUMNS, data as Record<string, unknown>[]);
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="aging-${type}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
