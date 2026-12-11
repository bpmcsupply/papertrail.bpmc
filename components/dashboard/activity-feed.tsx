import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/settings";
import type { Activity } from "@/lib/dashboard/load";

/** Latest document history (what happened, to which paper, by whom). Only papers the user may see appear. */
export function ActivityFeed({ items, tz }: { items: Activity[]; tz: string }) {
  return (
    <Card className="h-full">
      <CardHeader className="pb-2"><CardTitle className="text-base">Recent activity</CardTitle><CardDescription>Latest actions on papers you can access.</CardDescription></CardHeader>
      {items.length === 0 ? <p className="px-6 pb-6 text-sm text-muted-foreground">No activity recorded yet.</p> : (
        <ol className="relative mx-6 mb-5 mt-1 space-y-4 border-l pl-5">
          {items.map((a) => (
            <li key={a.id} className="relative">
              <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-background bg-primary" aria-hidden="true" />
              <p className="text-sm font-medium">{a.action}{a.to_status ? <span className="font-normal text-muted-foreground"> → {a.to_status}</span> : null}</p>
              <p className="text-xs text-muted-foreground">
                <Link href={`/documents/${a.document_id}`} className="font-mono text-primary hover:underline">{a.tracking_number}</Link> · {a.by} · <time dateTime={a.when}>{formatDateTime(a.when, tz)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
