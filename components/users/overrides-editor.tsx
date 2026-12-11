"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveOverridesAction } from "@/app/(app)/users/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

type Mode = "inherit" | "grant" | "revoke";
export type PermissionRow = { key: string; module: string; description: string; byRole: boolean; mode: Mode };

export function OverridesEditor({ userId, rows }: { userId: string; rows: PermissionRow[] }) {
  const router = useRouter();
  const [modes, setModes] = useState<Record<string, Mode>>(() => Object.fromEntries(rows.map((r) => [r.key, r.mode])));
  const [pending, startTransition] = useTransition();
  const modules = [...new Set(rows.map((r) => r.module))];

  const save = () =>
    startTransition(async () => {
      const grants = rows.filter((r) => modes[r.key] === "grant").map((r) => r.key);
      const revokes = rows.filter((r) => modes[r.key] === "revoke").map((r) => r.key);
      const res = await callAction(() => saveOverridesAction(userId, grants, revokes));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      router.refresh();
    });

  return (
    <div className="space-y-5">
      {modules.map((m) => (
        <fieldset key={m}>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m}</legend>
          <ul className="divide-y rounded-md border">
            {rows.filter((r) => r.module === m).map((r) => (
              <li key={r.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{r.description}</p>
                  <p className="text-xs text-muted-foreground">{r.key} · role default: {r.byRole ? "allowed" : "not allowed"}</p>
                </div>
                <label className="sr-only" htmlFor={`ov-${r.key}`}>Override for {r.key}</label>
                <Select id={`ov-${r.key}`} className="sm:w-44" value={modes[r.key]} onChange={(e) => setModes({ ...modes, [r.key]: e.target.value as Mode })}>
                  <option value="inherit">Use role default</option>
                  <option value="grant">Always allow</option>
                  <option value="revoke">Always deny</option>
                </Select>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
      <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save individual permissions</Button>
    </div>
  );
}
