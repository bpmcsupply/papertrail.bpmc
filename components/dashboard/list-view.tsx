import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PriorityBadge, StatusBadge } from "@/components/documents/status-badge";

export type Metric = { label: string; value: number | null; icon: LucideIcon; href?: string };
export type DocLine = { id: string; tracking_number: string; title: string; status: string; priority: string; note?: string };

/** The dashboard figures as one compact list: one row per figure, linking to where the detail lives. */
export function MetricList({ metrics }: { metrics: Metric[] }) {
  return (
    <Card>
      <ul className="divide-y">
        {metrics.map((m) => {
          const body = (
            <>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><m.icon className="size-4" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 truncate text-sm">{m.label}</span>
              <span className="text-lg font-semibold tabular-nums">{m.value ?? "—"}</span>
              {m.href && <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />}
            </>
          );
          return (
            <li key={m.label}>
              {m.href
                ? <Link href={m.href} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">{body}</Link>
                : <div className="flex items-center gap-3 px-4 py-3">{body}</div>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A short list of documents, each row opening the document. */
export function DocumentList({ title, description, rows, empty }: { title: string; description: string; rows: DocLine[]; empty: string }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? <p className="px-6 pb-6 text-sm text-muted-foreground">{empty}</p> : (
          <ul className="divide-y border-t">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/documents/${r.id}`} className="flex flex-col gap-1 px-6 py-3 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{r.title}</span><span className="block font-mono text-xs text-muted-foreground">{r.tracking_number}{r.note ? ` · ${r.note}` : ""}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><PriorityBadge priority={r.priority} /><StatusBadge status={r.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
