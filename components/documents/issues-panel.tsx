"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Loader2, TriangleAlert } from "lucide-react";
import { resolveIssueAction } from "@/app/(app)/documents/trail-actions";
import { callAction } from "@/lib/actions/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type IssueView = {
  id: string; type: string; description: string; followUp: string | null; status: "Open" | "Resolved";
  resolution: string | null; createdBy: string; createdAt: string; resolvedBy: string | null; resolvedAt: string | null;
};

export function IssuesPanel({ docId, issues, canResolve, today }: { docId: string; issues: IssueView[]; canResolve: boolean; today: string }) {
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  if (issues.length === 0) return <p className="py-2 text-sm text-muted-foreground">No problems recorded.</p>;

  const resolve = () => startTransition(async () => {
    const res = await callAction(() => resolveIssueAction(docId, target!, { resolution: text }));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message); setTarget(null); setText(""); router.refresh();
  });

  return (
    <>
      <ul className="divide-y rounded-md border">
        {issues.map((i) => {
          const overdue = i.status === "Open" && !!i.followUp && i.followUp < today;
          return (
            <li key={i.id} className="space-y-1.5 p-3">
              <div className="flex flex-wrap items-center gap-2">
                {i.status === "Open" ? <TriangleAlert className="size-4 text-orange-600" aria-hidden="true" /> : <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />}
                <span className="text-sm font-medium">{i.type}</span>
                <Badge variant={i.status === "Open" ? "destructive" : "secondary"}>{i.status}</Badge>
                {i.followUp && i.status === "Open" && <Badge variant={overdue ? "destructive" : "accent"}>{overdue ? "Follow-up overdue" : "Follow up by"} {i.followUp}</Badge>}
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{i.description}</p>
              <p className="text-xs text-muted-foreground">Recorded by {i.createdBy} · {i.createdAt}</p>
              {i.status === "Resolved" && <p className="text-xs text-muted-foreground">Resolved by {i.resolvedBy} · {i.resolvedAt}: {i.resolution}</p>}
              {i.status === "Open" && canResolve && <Button type="button" size="sm" variant="outline" onClick={() => { setTarget(i.id); setText(""); }}>Mark as resolved</Button>}
            </li>
          );
        })}
      </ul>
      <Dialog open={!!target} onOpenChange={(o) => !pending && !o && setTarget(null)}>
        <DialogContent>
          <DialogTitle>Resolve this problem</DialogTitle>
          <DialogDescription>Say how it was resolved. The record stays in the timeline.</DialogDescription>
          <div className="mt-4"><Field label="How was it resolved?" htmlFor="resolution"><Textarea id="resolution" className="min-h-24" value={text} onChange={(e) => setText(e.target.value)} /></Field></div>
          <div className="mt-6 flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
            <Button type="button" onClick={resolve} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Mark resolved</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
