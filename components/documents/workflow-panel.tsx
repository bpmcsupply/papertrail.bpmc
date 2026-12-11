"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, Ban, CheckCheck, Forward, Inbox, MessageSquarePlus, PackageCheck, ShieldCheck, ShieldQuestion, UserPlus, Loader2, Undo2, ListChecks } from "lucide-react";
import { workflowAction } from "@/app/(app)/documents/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Person = { id: string; name: string };
export type WorkflowFlags = Partial<Record<"forward" | "receive" | "reject_transfer" | "assign" | "status" | "request_approval" | "decide" | "return" | "release" | "complete" | "archive" | "remark", boolean>>;
type Field_ = "department" | "assignee" | "assignee_optional" | "status" | "approver" | "decision";

const DEFS: Record<string, { label: string; icon: React.ReactNode; title: string; text: string; fields: Field_[]; remarks: "none" | "optional" | "required"; variant?: "default" | "destructive"; confirm: string }> = {
  receive: { label: "Receive", icon: <Inbox />, title: "Receive this document?", text: "Confirming receipt moves custody to your department. The document’s total age keeps counting; your department’s own aging starts now.", fields: ["assignee_optional"], remarks: "optional", confirm: "Confirm receipt" },
  reject_transfer: { label: "Reject transfer", icon: <Ban />, title: "Reject this transfer?", text: "The document stays with the sending department, which is notified with your reason.", fields: [], remarks: "required", variant: "destructive", confirm: "Reject transfer" },
  forward: { label: "Forward", icon: <Forward />, title: "Forward to another department", text: "Custody stays with you until the other department confirms receipt.", fields: ["department"], remarks: "optional", confirm: "Forward document" },
  assign: { label: "Assign", icon: <UserPlus />, title: "Assign to an employee", text: "Choose who is responsible for this document in your department.", fields: ["assignee"], remarks: "optional", confirm: "Assign" },
  status: { label: "Update status", icon: <ListChecks />, title: "Update status", text: "Marks the start of a new workflow stage.", fields: ["status"], remarks: "optional", confirm: "Update status" },
  request_approval: { label: "Request approval", icon: <ShieldQuestion />, title: "Request approval", text: "Choose a colleague in your department who is allowed to approve documents.", fields: ["approver"], remarks: "optional", confirm: "Request approval" },
  decide: { label: "Approve / reject", icon: <ShieldCheck />, title: "Decide on this approval", text: "A reason is required to reject or return the document. Rejecting closes it.", fields: ["decision"], remarks: "optional", confirm: "Submit decision" },
  return: { label: "Return for correction", icon: <Undo2 />, title: "Return for correction", text: "The document stays open with status “Returned”.", fields: ["assignee_optional"], remarks: "required", confirm: "Return document" },
  release: { label: "Release", icon: <PackageCheck />, title: "Release this document?", text: "It will leave the active list and its aging stops. This cannot be undone.", fields: [], remarks: "optional", confirm: "Release document" },
  complete: { label: "Mark completed", icon: <CheckCheck />, title: "Mark this document completed?", text: "It will leave the active list and its aging stops. This cannot be undone.", fields: [], remarks: "optional", confirm: "Mark completed" },
  archive: { label: "Archive", icon: <Archive />, title: "Archive this document?", text: "Archived documents are kept for the record and can no longer be changed.", fields: [], remarks: "optional", confirm: "Archive document" },
  remark: { label: "Add remark", icon: <MessageSquarePlus />, title: "Add a remark", text: "The remark is recorded in the movement timeline.", fields: [], remarks: "required", confirm: "Add remark" },
};
const ORDER = ["receive", "reject_transfer", "assign", "status", "request_approval", "decide", "forward", "return", "release", "complete", "archive", "remark"];

export function WorkflowPanel({
  docId, flags, departments, deptMembers, approvers, receivingMembers,
}: { docId: string; flags: WorkflowFlags; departments: Person[]; deptMembers: Person[]; approvers: Person[]; receivingMembers: Person[] }) {
  const router = useRouter();
  const [active, setActive] = useState<string | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const def = active ? DEFS[active] : null;
  const available = ORDER.filter((k) => flags[k as keyof WorkflowFlags]);
  if (available.length === 0) return null;

  const open = (k: string) => { setActive(k); setV({ decision: "approved", status: "Under Review" }); };
  const submit = () => {
    if (!active) return;
    const body: Record<string, unknown> = { action: active, remarks: v.remarks ?? "" };
    if (active === "forward") body.toDepartmentId = v.department ?? "";
    if (active === "assign") body.assigneeId = v.assignee ?? "";
    if (active === "receive" || active === "return") body.assigneeId = v.assignee ?? "";
    if (active === "status") body.status = v.status;
    if (active === "request_approval") body.approverId = v.approver ?? "";
    if (active === "decide") body.decision = v.decision;
    startTransition(async () => {
      const res = await workflowAction(docId, body);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      setActive(null);
      router.refresh();
    });
  };

  const people = active === "receive" ? receivingMembers : deptMembers;
  const set = (k: string) => (e: React.ChangeEvent<HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {available.map((k) => (
          <Button key={k} type="button" size="sm" variant={k === "receive" || k === "decide" ? "default" : DEFS[k].variant === "destructive" ? "destructive" : "outline"} onClick={() => open(k)}>
            {DEFS[k].icon} {DEFS[k].label}
          </Button>
        ))}
      </div>
      <Dialog open={!!def} onOpenChange={(o) => !pending && !o && setActive(null)}>
        <DialogContent>
          {def && (
            <>
              <DialogTitle>{def.title}</DialogTitle>
              <DialogDescription>{def.text}</DialogDescription>
              <div className="mt-4 space-y-4">
                {def.fields.includes("department") && (
                  <Field label="Receiving department" htmlFor="wf-dept"><Select id="wf-dept" value={v.department ?? ""} onChange={set("department")}><option value="">Choose a department…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>)}
                {(def.fields.includes("assignee") || def.fields.includes("assignee_optional")) && (
                  <Field label={def.fields.includes("assignee") ? "Assign to" : "Assign to (optional)"} htmlFor="wf-assignee"><Select id="wf-assignee" value={v.assignee ?? ""} onChange={set("assignee")}><option value="">{def.fields.includes("assignee") ? "Choose an employee…" : "Leave unassigned"}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>)}
                {def.fields.includes("status") && (
                  <Field label="New status" htmlFor="wf-status"><Select id="wf-status" value={v.status ?? "Under Review"} onChange={set("status")}><option>Pending</option><option>Under Review</option></Select></Field>)}
                {def.fields.includes("approver") && (
                  <Field label="Approver" htmlFor="wf-approver" hint={approvers.length === 0 ? "No one else in your department is allowed to approve." : undefined}><Select id="wf-approver" value={v.approver ?? ""} onChange={set("approver")}><option value="">Choose an approver…</option>{approvers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>)}
                {def.fields.includes("decision") && (
                  <Field label="Decision" htmlFor="wf-decision"><Select id="wf-decision" value={v.decision ?? "approved"} onChange={set("decision")}><option value="approved">Approve</option><option value="returned">Return for correction</option><option value="rejected">Reject (closes the document)</option></Select></Field>)}
                {def.remarks !== "none" && (
                  <Field label={def.remarks === "required" ? "Remarks (required)" : "Remarks (optional)"} htmlFor="wf-remarks"><Textarea id="wf-remarks" className="min-h-20" value={v.remarks ?? ""} onChange={set("remarks")} /></Field>)}
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
                <Button type="button" variant={def.variant ?? "default"} onClick={submit} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />}{def.confirm}</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

