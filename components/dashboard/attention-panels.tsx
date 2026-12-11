import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AgingBadge } from "@/components/aging/aging-badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Attention, AttentionRow } from "@/lib/dashboard/load";

function Panel({ title, description, data, href, empty, line }: { title: string; description: string; data: Attention; href: string; empty: string; line: (r: AttentionRow) => React.ReactNode }) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div><CardTitle className="text-base">{title}</CardTitle><CardDescription>{description}</CardDescription></div>
          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-sm font-semibold tabular-nums" aria-label={`${data.count} documents`}>{data.count}</span>
        </div>
      </CardHeader>
      {data.rows.length === 0 ? <p className="px-6 pb-5 text-sm text-muted-foreground">{empty}</p> : (
        <ul className="divide-y border-t">
          {data.rows.map((r) => (
            <li key={r.id}>
              <Link href={`/documents/${r.id}`} className="block px-6 py-2.5 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="block truncate text-sm font-medium">{r.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span className="font-mono">{r.tracking_number}</span>{line(r)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.count > data.rows.length && <Link href={href} className="mt-auto flex items-center justify-end gap-1 border-t px-6 py-2.5 text-sm font-medium text-primary hover:underline">View all {data.count} <ChevronRight className="size-4" aria-hidden="true" /></Link>}
    </Card>
  );
}

export function AttentionPanels({ a }: { a: Record<"overdue" | "approaching" | "followup" | "issues", Attention> }) {
  const waiting = (r: AttentionRow) => <><span>{r.outstanding_days ?? 0} days at the Provincial Government</span><AgingBadge label={r.category_label} color={r.category_color} /></>;
  const issue = (r: AttentionRow) => <span>{r.open_issues} open problem{r.open_issues === 1 ? "" : "s"}{r.next_follow_up ? ` · follow up ${r.next_follow_up}` : ""}</span>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Overdue" description="Past the overdue threshold" data={a.overdue} href="/dashboard?group=overdue#monitor" empty="Nothing is overdue." line={waiting} />
      <Panel title="Approaching the limit" description="Nearing the overdue threshold" data={a.approaching} href="/dashboard?group=approaching#monitor" empty="Nothing is approaching the limit." line={waiting} />
      <Panel title="Follow-up due" description="Follow-up date reached" data={a.followup} href="/dashboard?group=followup#monitor" empty="No follow-ups are due." line={issue} />
      <Panel title="Unresolved issues" description="Returned or with an open problem" data={a.issues} href="/dashboard?group=issues#monitor" empty="No unresolved issues." line={issue} />
    </div>
  );
}
