import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ACTION_LABELS } from "@/lib/documents/constants";
import { formatDateTime } from "@/lib/settings";

export type TxRow = {
  id: string; action: string; from_department_id: string | null; to_department_id: string | null; previous_assignee_id: string | null;
  new_assignee_id: string | null; from_status: string | null; to_status: string | null; performed_by: string | null; remarks: string | null; created_at: string;
};

export function Timeline({
  rows, depts, names, attachmentsByTx, timezone,
}: { rows: TxRow[]; depts: Map<string, { name: string }>; names: Map<string, string>; attachmentsByTx: Map<string, string[]>; timezone: string }) {
  const d = (id: string | null) => (id ? depts.get(id)?.name ?? "—" : "—");
  const n = (id: string | null) => (id ? names.get(id) ?? "—" : "—");
  return (
    <Table className="min-w-[860px]">
      <THead><TR><TH>Date and time</TH><TH>Action</TH><TH>Previous dept.</TH><TH>Receiving dept.</TH><TH>Previous assignee</TH><TH>New assignee</TH><TH>Processed by</TH><TH>Remarks / attachments</TH></TR></THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id}>
            <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at, timezone)}</TD>
            <TD className="font-medium">{ACTION_LABELS[r.action] ?? r.action}{r.from_status && r.to_status && r.from_status !== r.to_status && <span className="block text-xs font-normal text-muted-foreground">{r.from_status} → {r.to_status}</span>}</TD>
            <TD>{r.action === "forwarded" || r.action === "received" || r.action === "transfer_accepted" || r.action === "transfer_rejected" ? d(r.from_department_id) : "—"}</TD>
            <TD>{d(r.to_department_id)}</TD>
            <TD>{n(r.previous_assignee_id)}</TD>
            <TD>{n(r.new_assignee_id)}</TD>
            <TD>{n(r.performed_by)}</TD>
            <TD className="max-w-64 whitespace-pre-wrap break-words">{r.remarks ?? "—"}{attachmentsByTx.get(r.id)?.map((f) => <span key={f} className="block text-xs text-muted-foreground">📎 {f}</span>)}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
