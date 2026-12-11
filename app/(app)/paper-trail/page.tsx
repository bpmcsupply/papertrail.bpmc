import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, BadgeCheck, CalendarClock, FilePlus2, Hourglass, Inbox, PackageCheck, Send } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { QueueTable } from "@/components/documents/queue-table";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { TRAIL_COLUMNS, isWithProvince, summarize, todayIn, type TrailRow } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Paper Trail" };
const MAX_ROWS = 3000;

export default async function PaperTrailPage() {
  const user = await requirePermission(...MODULES["paper-trail"].anyOf);
  const supabase = await createClient();
  const org = await getOrgSettings();
  const { data, error } = await supabase.from("paper_trail_v").select(TRAIL_COLUMNS).order("last_action_at", { ascending: false }).limit(MAX_ROWS);
  if (error && isSetupError(error.code)) return (<><PageHeader title="Paper Trail" /><SetupNotice code={error.code} /></>);

  const rows = (data ?? []) as unknown as TrailRow[];
  const today = todayIn(org.timezone);
  const s = summarize(rows, today);
  const waiting = rows.filter(isWithProvince).sort((a, b) => (b.days_outstanding ?? 0) - (a.days_outstanding ?? 0)).slice(0, 10);
  const problems = rows.filter((r) => r.open_issues > 0).sort((a, b) => (a.next_follow_up ?? "9999") < (b.next_follow_up ?? "9999") ? -1 : 1).slice(0, 10);

  return (
    <>
      <PageHeader title="Paper Trail" description="Documents the hospital has forwarded to the Provincial Government, what has come back, and what needs following up."
        actions={can(user, "documents.register") ? <Button asChild><Link href="/documents/new"><FilePlus2 /> Record a document</Link></Button> : undefined} />
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load documents: {error.message}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Waiting at the Provincial Government" value={s.withProvince} icon={Send} hint={s.oldestOutstandingDays !== null ? `Oldest: ${s.oldestOutstandingDays} days` : "Forwarded, not yet returned"} />
        <StatCard label="Returned to the hospital" value={s.returnedNotClosed} icon={PackageCheck} hint={s.avgTurnaroundDays !== null ? `Average turnaround ${s.avgTurnaroundDays} days` : "Not yet closed"} />
        <StatCard label="Recorded, not yet forwarded" value={s.notForwarded} icon={Inbox} />
        <StatCard label="Documents with an open problem" value={s.withOpenIssues} icon={AlertTriangle} />
        <StatCard label="Follow-ups due today or overdue" value={s.followUpsDue} icon={CalendarClock} />
        <StatCard label="Marked DONE" value={s.done} icon={BadgeCheck} />
        <StatCard label="Completed (closed)" value={s.closed} icon={Hourglass} />
      </div>
      {rows.length >= MAX_ROWS && <p className="mt-3 text-xs text-muted-foreground">Showing figures for the {MAX_ROWS} most recently active documents.</p>}

      <Card className="mt-6">
        <CardHeader><CardTitle>Waiting at the Provincial Government</CardTitle><CardDescription>Longest outstanding first. <Link className="text-primary underline" href="/outgoing-documents">See all</Link></CardDescription></CardHeader>
        <QueueTable rows={waiting} today={today} empty="Nothing is waiting at the Provincial Government." />
      </Card>
      <Card className="mt-6">
        <CardHeader><CardTitle>Problems needing follow-up</CardTitle><CardDescription>Earliest follow-up date first. <Link className="text-primary underline" href="/document-routing">Open the follow-up queue</Link></CardDescription></CardHeader>
        <QueueTable rows={problems} today={today} empty="No open problems." />
      </Card>
    </>
  );
}
