"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Archive, BadgeCheck, CheckCheck, Loader2, MessageSquarePlus, PackageCheck, Send, ListChecks } from "lucide-react";
import { closeTrailAction, forwardToProvinceAction, logIssueAction, markReturnedAction, moveWithinProvinceAction, updateTrailStatusAction } from "@/app/(app)/documents/trail-actions";
import { workflowAction } from "@/app/(app)/documents/actions";
import { markDoneAction } from "@/app/(app)/documents/lifecycle-actions";
import { callAction } from "@/lib/actions/client";
import { ISSUE_TYPES } from "@/lib/documents/trail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type TrailFlags = { forward: boolean; returned: boolean; status: boolean; done: boolean; issue: boolean; note: boolean; close: boolean; archive: boolean };
type Kind = keyof TrailFlags;

const DEFS: Record<Kind, { label: string; icon: React.ReactNode; title: string; text: string; confirm: string; variant?: "default" | "destructive" }> = {
  forward: { label: "Forward to Provincial Government", icon: <Send />, title: "Forward to the Provincial Government", text: "Records where and when the document was sent. If it was returned earlier, this starts a new forwarding.", confirm: "Record forwarding" },
  returned: { label: "Record return", icon: <PackageCheck />, title: "The finished document came back", text: "Records the date the processed document was returned to the hospital.", confirm: "Record return" },
  status: { label: "Update progress", icon: <ListChecks />, title: "Update progress", text: "A note on where the document stands while it is with the Provincial Government, or record that it was passed on to another Provincial department.", confirm: "Update" },
  done: { label: "Mark as DONE", icon: <BadgeCheck />, title: "Are you sure you want to mark this document as DONE?", text: "Your name, department and the time are recorded permanently in the Paper Trail. Only mark it DONE when the required action or processing has really been completed.", confirm: "Yes, mark as DONE" },
  issue: { label: "Record a problem", icon: <AlertTriangle />, title: "Record a problem or follow-up", text: "Use this for a delay, a missing document, a correction needed or anything else that needs following up. If the paper is at the Provincial Government, it is returned to the hospital automatically. The problem stays open until you resolve it.", confirm: "Record problem" },
  note: { label: "Add note", icon: <MessageSquarePlus />, title: "Add a note", text: "Added to the timeline.", confirm: "Add note" },
  close: { label: "Close", icon: <CheckCheck />, title: "Close this document?", text: "Marks it completed (filed). All problems must be resolved first.", confirm: "Close document" },
  archive: { label: "Archive", icon: <Archive />, title: "Archive this document?", text: "Archived documents are kept for the record and can no longer be changed.", confirm: "Archive" },
};
const MOVE = "__move";
const ORDER: Kind[] = ["forward", "returned", "status", "done", "issue", "note", "close", "archive"];

export function TrailActions({ docId, flags, today, offices, currentOffice, currentContact }: {
  docId: string; flags: TrailFlags; today: string; offices: string[]; currentOffice: string; currentContact: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const available = ORDER.filter((k) => flags[k]);
  if (available.length === 0) return null;
  const def = kind ? DEFS[kind] : null;

  const open = (k: Kind) => { setKind(k); setV({ office: currentOffice, contact: currentContact, date: today, status: "Under Review", issueType: ISSUE_TYPES[0], followUp: "" }); };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  const submit = () => {
    if (!kind) return;
    startTransition(async () => {
      const r = v.remarks ?? "";
      const res = await callAction(() => {
        switch (kind) {
          case "forward": return forwardToProvinceAction(docId, { office: v.office ?? "", contact: v.contact ?? "", dateForwarded: v.date ?? "", remarks: r });
          case "returned": return markReturnedAction(docId, { dateReturned: v.date ?? "", remarks: r });
          case "status": return v.status === MOVE ? moveWithinProvinceAction(docId, { office: v.moveOffice ?? "", contact: v.moveContact ?? "", remarks: r }) : updateTrailStatusAction(docId, { status: v.status, remarks: r });
          case "issue": return logIssueAction(docId, { issueType: v.issueType, description: v.description ?? "", followUpDate: v.followUp ?? "" });
          case "done": return markDoneAction(docId, { remarks: r });
          case "close": return closeTrailAction(docId, { remarks: r });
          case "note": return workflowAction(docId, { action: "remark", remarks: r });
          case "archive": return workflowAction(docId, { action: "archive", remarks: r });
        }
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      setKind(null);
      router.refresh();
    });
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {available.map((k) => (
          <Button key={k} type="button" size="sm" variant={k === "forward" || k === "returned" ? "default" : "outline"} onClick={() => open(k)}>{DEFS[k].icon} {DEFS[k].label}</Button>
        ))}
      </div>
      <Dialog open={!!def} onOpenChange={(o) => !pending && !o && setKind(null)}>
        <DialogContent>
          {def && kind && (
            <>
              <DialogTitle>{def.title}</DialogTitle>
              <DialogDescription>{def.text}</DialogDescription>
              <div className="mt-4 space-y-4">
                {kind === "forward" && (<>
                  <Field label="Provincial Government office or department" htmlFor="t-office"><Select id="t-office" value={v.office ?? ""} onChange={set("office")}><option value="">Select a department…</option>{offices.map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>
                  <Field label="Person or office who received it (if known)" htmlFor="t-contact"><Input id="t-contact" value={v.contact ?? ""} onChange={set("contact")} /></Field>
                </>)}
                {(kind === "forward" || kind === "returned") && (
                  <Field label={kind === "forward" ? "Date forwarded" : "Date returned to the hospital"} htmlFor="t-date"><Input id="t-date" type="date" value={v.date ?? ""} onChange={set("date")} /></Field>)}
                {kind === "status" && (
                  <Field label="Progress" htmlFor="t-status"><Select id="t-status" value={v.status} onChange={set("status")}><option value="Under Review">Being processed by Provincial Government</option><option value="Pending">Waiting / follow-up needed</option><option value={MOVE}>Passed on to another Provincial department</option></Select></Field>)}
                {kind === "status" && v.status === MOVE && (<>
                  <Field label="Passed on to" htmlFor="t-move"><Select id="t-move" value={v.moveOffice ?? ""} onChange={set("moveOffice")}><option value="">Select a department…</option>{offices.filter((o) => o.trim().toLowerCase() !== currentOffice.trim().toLowerCase()).map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>
                  <Field label="Person or office who received it (if known)" htmlFor="t-move-contact"><Input id="t-move-contact" value={v.moveContact ?? ""} onChange={set("moveContact")} /></Field>
                </>)}
                {kind === "issue" && (<>
                  <Field label="Type of problem" htmlFor="t-type"><Select id="t-type" value={v.issueType} onChange={set("issueType")}>{ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
                  <Field label="What is the problem?" htmlFor="t-desc"><Textarea id="t-desc" className="min-h-24" value={v.description ?? ""} onChange={set("description")} /></Field>
                  <Field label="Follow up by (optional)" htmlFor="t-follow" hint="You will see it in the follow-up list when this date arrives"><Input id="t-follow" type="date" min={today} value={v.followUp ?? ""} onChange={set("followUp")} /></Field>
                </>)}
                {kind !== "issue" && (
                  <Field label={kind === "note" ? "Note" : "Remarks (optional)"} htmlFor="t-remarks"><Textarea id="t-remarks" className="min-h-20" value={v.remarks ?? ""} onChange={set("remarks")} /></Field>)}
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
