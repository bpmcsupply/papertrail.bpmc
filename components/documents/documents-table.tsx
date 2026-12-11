import Link from "next/link";
import { FileX2 } from "lucide-react";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PriorityBadge, StatusBadge } from "./status-badge";
import { formatDateTime } from "@/lib/settings";

export type DocRow = {
  id: string; tracking_number: string; title: string; document_type_id: string | null; direction: string;
  current_department_id: string | null; in_transit_to_department_id: string | null; current_assignee_id: string | null;
  date_received: string; priority: string; status: string; confidentiality: string;
};
export type Lookups = { depts: Map<string, { name: string }>; types: Map<string, string>; names: Map<string, string>; timezone: string };

export function DocumentsTable({ rows, lookups, emptyTitle = "No documents found", emptyHint }: { rows: DocRow[]; lookups: Lookups; emptyTitle?: string; emptyHint?: string }) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-14 text-center">
        <FileX2 className="size-6 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium">{emptyTitle}</p>
        {emptyHint && <p className="text-sm text-muted-foreground">{emptyHint}</p>}
      </div>
    );
  }
  return (
    <Table className="min-w-[860px]">
      <THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Department</TH><TH>Assigned to</TH><TH>Received</TH><TH>Priority</TH><TH>Status</TH></TR></THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id}>
            <TD className="whitespace-nowrap font-medium"><Link href={`/documents/${r.id}`} className="text-primary hover:underline">{r.tracking_number}</Link></TD>
            <TD className="max-w-72">
              <span className="block truncate font-medium" title={r.title}>{r.title}</span>
              <span className="block text-xs capitalize text-muted-foreground">{r.document_type_id ? lookups.types.get(r.document_type_id) : "No category"} · {r.direction}</span>
            </TD>
            <TD>
              {r.current_department_id ? lookups.depts.get(r.current_department_id)?.name ?? "—" : "—"}
              {r.in_transit_to_department_id && <span className="block text-xs text-indigo-800">→ to {lookups.depts.get(r.in_transit_to_department_id)?.name ?? "another department"}</span>}
            </TD>
            <TD>{r.current_assignee_id ? lookups.names.get(r.current_assignee_id) ?? "Assigned" : <span className="text-muted-foreground">Unassigned</span>}</TD>
            <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.date_received, lookups.timezone)}</TD>
            <TD><PriorityBadge priority={r.priority} /></TD>
            <TD><StatusBadge status={r.status} /></TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

export const DOC_COLUMNS =
  "id, tracking_number, title, document_type_id, direction, current_department_id, in_transit_to_department_id, current_assignee_id, date_received, priority, status, confidentiality";
