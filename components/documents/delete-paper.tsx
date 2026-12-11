"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArchiveRestore, Loader2, Trash2 } from "lucide-react";
import { deleteDocumentAction, restoreDocumentAction } from "@/app/(app)/documents/lifecycle-actions";
import { callAction } from "@/lib/actions/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

// Only rendered for Administrators / Super Administrators (the page checks the role). The server action and the
// database function check the role again, so hiding this button is not what protects the data.
export function DeletePaperButton({ docId, trackingNumber }: { docId: string; trackingNumber: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [pending, startTransition] = useTransition();
  const ready = reason.trim().length >= 5 && understood;

  const submit = () => startTransition(async () => {
    const res = await callAction(() => deleteDocumentAction(docId, { reason }));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message);
    setOpen(false);
    router.push("/document-registry");
    router.refresh();
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!pending) { setOpen(o); if (!o) { setReason(""); setUnderstood(false); } } }}>
      <DialogTrigger asChild><Button type="button" variant="destructive" size="sm"><Trash2 /> Delete paper</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>Delete {trackingNumber}?</DialogTitle>
        <DialogDescription>Are you sure you want to delete this paper? This action will remove it from the active document records.</DialogDescription>
        <p className="mt-2 text-xs text-muted-foreground">Its history and audit trail are kept, and an administrator can restore it from <em>Deleted Papers</em>.</p>
        <div className="mt-4 space-y-4">
          <Field label="Reason for deletion (required)" htmlFor="del-reason"><Textarea id="del-reason" className="min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            I understand this removes the paper from active records.</label>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
          <Button type="button" variant="destructive" onClick={submit} disabled={!ready || pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Delete paper</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RestorePaperButton({ docId, trackingNumber }: { docId: string; trackingNumber: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const submit = () => startTransition(async () => {
    const res = await callAction(() => restoreDocumentAction(docId, { reason }));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message); setOpen(false);
    router.push(`/documents/${docId}`); router.refresh();
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <DialogTrigger asChild><Button type="button"><ArchiveRestore /> Restore paper</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>Restore {trackingNumber}?</DialogTitle>
        <DialogDescription>The paper returns to the active document records with its status and history unchanged. The restoration is recorded.</DialogDescription>
        <div className="mt-4"><Field label="Reason for restoring (required)" htmlFor="res-reason"><Textarea id="res-reason" className="min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
          <Button type="button" onClick={submit} disabled={reason.trim().length < 5 || pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Restore</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
