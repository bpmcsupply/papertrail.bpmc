import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ACTION_LABELS } from "@/lib/documents/constants";
import { trailLabel } from "@/lib/documents/trail";
import { formatDateTimeExact } from "@/lib/settings";

export type TxRow = {
  id: string; action: string; from_status: string | null; to_status: string | null; performed_by: string | null; remarks: string | null; created_at: string;
  performed_by_name?: string | null; performed_by_department_name?: string | null;
};

/**
 * What happened to the document, in order: previous and new status, who did it, their department, the exact
 * time and any remarks. Permanent: nothing here can be edited or removed. Rows written before the name and
 * department snapshots existed show the user's current name and no department.
 */
export function TrailTimeline({ rows, names, attachmentsByTx, timezone }: { rows: TxRow[]; names: Map<string, string>; attachmentsByTx: Map<string, string[]>; timezone: string }) {
  return (
    <Table className="min-w-[860px]">
      <THead><TR><TH>Date and time</TH><TH>What happened</TH><TH>Previous → new status</TH><TH>Details / remarks</TH><TH>Recorded by</TH><TH>Department</TH></TR></THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id}>
            <TD className="whitespace-nowrap text-muted-foreground">{formatDateTimeExact(r.created_at, timezone)}</TD>
            <TD className="font-medium">{ACTION_LABELS[r.action] ?? r.action}</TD>
            <TD className="text-xs">{r.from_status && r.to_status ? (r.from_status === r.to_status ? <span className="text-muted-foreground">{trailLabel(r.to_status)}</span> : <>{trailLabel(r.from_status)} → <strong>{trailLabel(r.to_status)}</strong></>) : "—"}</TD>
            <TD className="max-w-96 whitespace-pre-wrap break-words">{r.remarks ?? "—"}{attachmentsByTx.get(r.id)?.map((f) => <span key={f} className="block text-xs text-muted-foreground">📎 {f}</span>)}</TD>
            <TD>{r.performed_by_name ?? (r.performed_by ? names.get(r.performed_by) ?? "—" : "—")}</TD>
            <TD>{r.performed_by_department_name ?? "—"}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
