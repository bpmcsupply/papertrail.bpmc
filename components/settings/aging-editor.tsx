"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveScheduleAction, saveThresholdsAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ThresholdRow = { key: string; label: string; maxDays: number | null; color: string };
export type ScheduleRule = { key: string; day: number; notify: string[]; mark?: string; escalate?: boolean };
const TARGETS: [string, string][] = [["assignee", "Employee who forwarded it"], ["department_head", "Head of the hospital department"], ["admins", "Administrators"]];

export function ThresholdsEditor({ initial, canEdit }: { initial: ThresholdRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [pending, startTransition] = useTransition();
  let min = 0;
  const mins = rows.map((r) => { const m = min; if (r.maxDays !== null) min = r.maxDays + 1; return m; });
  const patch = (i: number, p: Partial<ThresholdRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const save = () => startTransition(async () => {
    const res = await callAction(() => saveThresholdsAction({ rows }));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message);
    router.refresh();
  });

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <th className="py-2 pr-3">Colour</th><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">From day</th><th className="py-2">To day</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r, i) => {
              const last = i === rows.length - 1;
              return (
                <tr key={r.key}>
                  <td className="py-2 pr-3"><input type="color" aria-label={`Colour for ${r.label}`} value={r.color} disabled={!canEdit} onChange={(e) => patch(i, { color: e.target.value })} className="h-10 w-12 rounded border bg-card p-1" /></td>
                  <td className="py-2 pr-3"><Input aria-label={`Name of category ${i + 1}`} value={r.label} disabled={!canEdit} onChange={(e) => patch(i, { label: e.target.value })} /></td>
                  <td className="py-2 pr-3 tabular-nums">{mins[i]}</td>
                  <td className="py-2">{last ? <span className="text-muted-foreground">No limit</span>
                    : <Input aria-label={`Last day of ${r.label}`} type="number" min={mins[i]} className="w-24" value={r.maxDays ?? ""} disabled={!canEdit}
                        onChange={(e) => patch(i, { maxDays: e.target.value === "" ? null : Number(e.target.value) })} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Each range starts the day after the previous one ends, so there are never gaps or overlaps.</p>
      {canEdit && <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save thresholds</Button>}
    </div>
  );
}

export function ScheduleEditor({ initial, canEdit }: { initial: ScheduleRule[]; canEdit: boolean }) {
  const router = useRouter();
  const [rules, setRules] = useState(initial);
  const [pending, startTransition] = useTransition();
  const patch = (i: number, p: Partial<ScheduleRule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const save = () => startTransition(async () => {
    const res = await callAction(() => saveScheduleAction({ rules: rules.map(({ key, day, notify }) => ({ key, day, notify })) }));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message);
    router.refresh();
  });

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {rules.map((r, i) => (
          <li key={r.key} className="rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor={`day-${r.key}`} className="text-sm font-medium">On day</label>
              <Input id={`day-${r.key}`} type="number" min={1} max={365} className="w-24" value={r.day} disabled={!canEdit} onChange={(e) => patch(i, { day: Number(e.target.value) })} />
              <span className="text-sm text-muted-foreground">
                {r.mark ? `Marks the document ${r.mark}. ` : ""}{r.escalate ? "Escalates. " : ""}
              </span>
            </div>
            <fieldset className="mt-3 flex flex-wrap gap-2">
              <legend className="sr-only">Who is notified on day {r.day}</legend>
              {TARGETS.map(([t, label]) => (
                <label key={t} className="flex min-h-11 items-center gap-2 rounded-md border bg-card px-3 text-sm">
                  <input type="checkbox" className="size-5 accent-[hsl(var(--primary))]" disabled={!canEdit} checked={r.notify.includes(t)}
                    onChange={(e) => patch(i, { notify: e.target.checked ? [...r.notify, t] : r.notify.filter((x) => x !== t) })} />
                  {label}
                </label>
              ))}
            </fieldset>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Each document is notified at most once per step and recipient. Days must increase down the list.</p>
      {canEdit && <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save schedule</Button>}
    </div>
  );
}
