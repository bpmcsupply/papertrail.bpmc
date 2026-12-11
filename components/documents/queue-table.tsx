import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "./status-badge";
import { trailLabel, type TrailRow } from "@/lib/documents/trail";

/** Compact table used by the dashboard and the follow-up queue. */
export function QueueTable({ rows, today, empty }: { rows: TrailRow[]; today: string; empty: string }) {
  if (rows.length === 0) return <p className="px-5 pb-5 text-sm text-muted-foreground">{empty}</p>;
  return (
    <Table className="min-w-[760px]">
      <THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Provincial Government office</TH><TH>Forwarded</TH><TH>Outstanding</TH><TH>Status</TH><TH>Problems</TH></TR></THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id}>
            <TD className="whitespace-nowrap font-medium"><Link href={`/documents/${r.id}`} className="text-primary hover:underline">{r.tracking_number}</Link></TD>
            <TD className="max-w-64"><span className="block truncate" title={r.title}>{r.title}</span>{r.reference_number && <span className="block text-xs text-muted-foreground">Ref. {r.reference_number}</span>}</TD>
            <TD>{r.province_office ?? "—"}</TD>
            <TD className="whitespace-nowrap text-muted-foreground">{r.date_forwarded ?? "Not yet"}</TD>
            <TD className="whitespace-nowrap font-medium">{r.days_outstanding !== null ? `${r.days_outstanding} day${r.days_outstanding === 1 ? "" : "s"}` : "—"}</TD>
            <TD><StatusBadge status={r.status} label={trailLabel(r.status)} /></TD>
            <TD>{r.open_issues > 0 ? <span className="inline-flex items-center gap-1 text-xs font-medium text-orange-800"><TriangleAlert className="size-3.5" aria-hidden="true" />{r.open_issues}{r.next_follow_up ? <span className={r.next_follow_up <= today ? "text-destructive" : ""}> · by {r.next_follow_up}</span> : null}</span> : "—"}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
