import type { Metadata } from "next";
import { AlertTriangle, BadgeCheck, CircleAlert, Clock3, FileText, Loader, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { AttentionPanels } from "@/components/dashboard/attention-panels";
import { AutoRefresh } from "@/components/dashboard/auto-refresh";
import { MonitorTable } from "@/components/dashboard/monitor-table";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { ColumnChart, DonutChart, HBarChart, PALETTE } from "@/components/reports/charts";
import { SetupNotice } from "@/components/documents/setup-notice";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { dateKeyIn } from "@/lib/reports/time";
import { GROUP_INFO } from "@/lib/dashboard/groups";
import { loadDashboard, loadMonitor } from "@/lib/dashboard/load";
import { parseMonitor } from "@/lib/dashboard/monitor";

export const metadata: Metadata = { title: "Dashboard" };

function ChartCard({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader><div className="px-6 pb-6">{children}</div></Card>;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission("dashboard.view");
  const params = parseMonitor(await searchParams);
  const org = await getOrgSettings();
  const supabase = await createClient();
  const now = new Date();
  const today = dateKeyIn(now, org.timezone);

  // Every query below uses the signed-in user's own client: Row Level Security limits all counts, charts and rows.
  const [data, monitor] = await Promise.all([loadDashboard(supabase, org.timezone, today), loadMonitor(supabase, params, org.timezone, today)]);

  const setupError = [...data.errors, monitor.error ?? ""].find((e) => /PGRST20[24]|42P01|42703|42883/.test(e));
  if (setupError && data.counts.total === 0) return (<><PageHeader title="Dashboard" /><SetupNotice what="20261201001000_phase5_aging.sql" code={/PGRST20[24]/.exec(setupError)?.[0] ?? "42P01"} /></>);

  const c = data.counts;
  const card = (g: keyof typeof GROUP_INFO) => ({ label: GROUP_INFO[g].label, hint: GROUP_INFO[g].hint, href: `/dashboard?group=${g}#monitor` });

  return (
    <>
      <AutoRefresh seconds={60} />
      <PageHeader
        title={`Welcome, ${user.fullName.split(" ")[0] || "there"}`}
        description={`${user.roleName}${user.primaryDepartment ? ` · ${user.primaryDepartment.name}` : ""} · Updated ${formatDateTime(now, org.timezone)}`}
      />

      {(data.errors.length > 0 || data.chartsTruncated) && (
        <div role="alert" className="mb-5 flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            {data.errors.length > 0 && <p>Some figures could not be loaded, so they may show 0 or be missing. The cause was logged; if this is a new installation, confirm every database migration was applied (<code>npm run db:check</code>).</p>}
            {data.chartsTruncated && <p>The charts use the first 10,000 documents only.</p>}
          </div>
        </div>
      )}

      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <SummaryCard label="Total documents" value={c.total} hint="Every document you can access" icon={FileText} href="/dashboard#monitor" tone="navy" />
        <SummaryCard {...card("pending")} value={c.pending} icon={Clock3} tone="amber" />
        <SummaryCard {...card("progress")} value={c.progress} icon={Loader} tone="blue" />
        <SummaryCard {...card("done")} value={c.done} icon={BadgeCheck} tone="green" />
        <SummaryCard {...card("issues")} value={c.issues} icon={Undo2} tone="slate" />
        <SummaryCard {...card("overdue")} value={c.overdue} icon={CircleAlert} tone="red" />
      </section>

      <section aria-label="Charts" className="mt-6 grid gap-4 lg:grid-cols-2">
        <ChartCard title="Documents by status" description="All documents you can access."><DonutChart title="Documents by status" data={data.slices} /></ChartCard>
        <ChartCard title="Documents forwarded per month" description="Last 12 months, by date forwarded to the Provincial Government.">
          {data.forwarded.every((d) => d.value === 0) ? <p className="py-8 text-center text-sm text-muted-foreground">Nothing has been forwarded in the last 12 months.</p>
            : <ColumnChart title="Documents forwarded per month" data={data.forwarded.map((d) => ({ period: d.label, forwarded: d.value }))} series={[{ key: "forwarded", label: "Forwarded", color: PALETTE[0] }]} />}
        </ChartCard>
        <ChartCard title="Documents by department" description="By originating department (top 8).">
          <HBarChart title="Documents by department" data={data.departments} />
        </ChartCard>
        <ChartCard title="Pending vs. completed" description="Documents received in each of the last 6 months, by where they stand now.">
          {data.vs.every((d) => d.pending + d.completed === 0) ? <p className="py-8 text-center text-sm text-muted-foreground">No documents were received in the last 6 months.</p>
            : <ColumnChart title="Pending vs completed" data={data.vs} series={[{ key: "pending", label: "Pending / in progress", color: "#b45309" }, { key: "completed", label: "Done / completed", color: "#0d9488" }]} />}
        </ChartCard>
      </section>

      <section aria-label="Needs attention" className="mt-6 grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <h2 className="mb-3 text-base font-semibold">Needs attention</h2>
          <AttentionPanels a={data.attention} />
        </div>
        <div className="xl:pt-9"><ActivityFeed items={data.activity} tz={org.timezone} /></div>
      </section>

      <section aria-label="Document monitoring" className="mt-6">
        <MonitorTable p={params} rows={monitor.rows} total={monitor.total} depts={data.depts} tz={org.timezone} error={monitor.error} />
      </section>
    </>
  );
}
