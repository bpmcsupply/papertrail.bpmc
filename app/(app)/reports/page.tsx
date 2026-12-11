import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { HBarChart, MonthlyChart } from "@/components/reports/charts";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { canAny, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { REPORTS } from "@/lib/reports/catalog";
import { loadAnalytics, type Analytics } from "@/lib/reports/analytics";

export const metadata: Metadata = { title: MODULES["reports"].title };

export default async function ReportsPage() {
  const user = await requirePermission(...MODULES["reports"].anyOf);
  const org = await getOrgSettings();
  let a: Analytics | null = null; let setup: string | null = null; let failed = false;
  try { a = await loadAnalytics(await createClient(), org.timezone); }
  catch (e) { const code = (e as { code?: string }).code; if (isSetupError(code)) setup = code ?? null; else { failed = true; console.error("[reports] analytics failed", code, (e as Error).message); } }
  if (setup) return (<><PageHeader title="Reports and Analytics" /><SetupNotice code={setup} /></>);

  const mine = REPORTS.filter((r) => canAny(user, r.anyOf));
  const links: { href: string; title: string; description: string; show: boolean }[] = [
    { href: "/reports/aging", title: "Document Aging Report", description: "Waiting time by Provincial office and by employee, with CSV export.", show: canAny(user, MODULES["reports/aging"].anyOf) },
    { href: "/paper-trail/report", title: "Paper Trail Report", description: "Everything forwarded to the Provincial Government, grouped by office.", show: canAny(user, MODULES["paper-trail"].anyOf) },
    { href: "/audit-trail", title: "Audit Trail Report", description: "Search, filter and download the audit trail.", show: canAny(user, MODULES["audit-trail"].anyOf) },
  ];
  return (
    <>
      <PageHeader title="Reports and Analytics" description="Charts of current activity, and every report with date, department and employee filters, CSV, PDF and print." />
      {failed && <p role="alert" className="mb-4 text-sm text-destructive">The charts could not be loaded. The reports below still work.</p>}
      {a && (
        <div className="mb-8 grid gap-4 lg:grid-cols-2">
          <Card className="p-4"><h2 className="mb-3 font-semibold">Registered and marked DONE, last 12 months</h2><MonthlyChart data={a.monthly} /></Card>
          <Card className="p-4"><h2 className="mb-3 font-semibold">Documents by status</h2><HBarChart title="Documents by status" data={a.byStatus} /></Card>
          <Card className="p-4 lg:col-span-2"><h2 className="mb-3 font-semibold">Open documents by department (top 10)</h2><HBarChart title="Open documents by department" data={a.byDepartment} /></Card>
        </div>
      )}
      <h2 className="mb-3 text-lg font-semibold">Reports</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...mine.map((r) => ({ href: `/reports/${r.key}`, title: r.title, description: r.description, show: true })), ...links].filter((l) => l.show).map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Card className="h-full transition-colors hover:bg-accent/40"><CardHeader><CardTitle className="text-base">{l.title}</CardTitle><CardDescription>{l.description}</CardDescription></CardHeader></Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
