import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeAudit } from "@/lib/audit";
import { applyAuditFilters, jsonText, parseAuditFilters } from "@/lib/audit/query";
import { fetchAll } from "@/lib/reports/catalog";
import { toCsv, type CsvColumn } from "@/lib/reports/csv";
import { formatDateTimeExact, getOrgSettings } from "@/lib/settings";

const COLUMNS: CsvColumn[] = [
  { key: "created_at", label: "When" }, { key: "user_name", label: "User" }, { key: "user_role", label: "Role" }, { key: "department_name", label: "Department" },
  { key: "action", label: "Action" }, { key: "module", label: "Module" }, { key: "record_id", label: "Record ID" },
  { key: "previous", label: "Previous values" }, { key: "next", label: "New values" }, { key: "details", label: "Details" }, { key: "ip_address", label: "IP address" }, { key: "id", label: "Audit ID" },
];

/** CSV of the audit trail. Needs audit.export AND a view permission; rows still pass through RLS, so nobody exports more than they can see. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const p = user.permissions;
  if (!p.includes("audit.export") || !(p.includes("audit.view_all") || p.includes("audit.view_department"))) return new NextResponse("Forbidden", { status: 403 });

  const f = parseAuditFilters(Object.fromEntries(request.nextUrl.searchParams.entries()));
  const org = await getOrgSettings();
  const supabase = await createClient();
  let result;
  try {
    result = await fetchAll((a, b) => applyAuditFilters(supabase.from("audit_logs").select("id, user_name, user_role, department_name, action, module, record_id, previous_values, new_values, details, ip_address, created_at"), f, org.timezone).order("seq", { ascending: false }).range(a, b));
  } catch (e) {
    console.error("[audit] export failed", (e as { code?: string }).code, (e as Error).message);
    return new NextResponse("The audit trail could not be exported", { status: 500 });
  }
  const rows = result.rows.map((r) => ({ ...r, created_at: formatDateTimeExact(String(r.created_at), org.timezone), previous: jsonText(r.previous_values, 20000).replace(/\n\s*/g, " "), next: jsonText(r.new_values, 20000).replace(/\n\s*/g, " "), details: jsonText(r.details, 20000).replace(/\n\s*/g, " ") }));
  await writeAudit({ userId: user.id, action: "audit.exported", module: "audit-trail", details: { format: "csv", filters: f, rows: rows.length, truncated: result.truncated } });
  return new NextResponse(toCsv(COLUMNS, rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-trail-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store", ...(result.truncated ? { "X-Report-Truncated": "true" } : {}) },
  });
}
