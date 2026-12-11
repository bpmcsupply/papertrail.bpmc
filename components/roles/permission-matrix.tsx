"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveRolePermissionsAction } from "@/app/(app)/roles/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export type MatrixPermission = { key: string; module: string; description: string; sensitive: boolean };

export function PermissionMatrix({
  roleId, permissions, granted, editable,
}: { roleId: string; permissions: MatrixPermission[]; granted: string[]; editable: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set(granted));
  const [pending, startTransition] = useTransition();
  const modules = [...new Set(permissions.map((p) => p.module))];

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key); else next.delete(key);
    setSelected(next);
  };
  const toggleModule = (m: string, on: boolean) => {
    const next = new Set(selected);
    permissions.filter((p) => p.module === m).forEach((p) => (on ? next.add(p.key) : next.delete(p.key)));
    setSelected(next);
  };

  const save = () =>
    startTransition(async () => {
      const res = await callAction(() => saveRolePermissionsAction(roleId, [...selected]));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      router.refresh();
    });

  const sensitiveOn = permissions.filter((p) => p.sensitive && selected.has(p.key) && !granted.includes(p.key));

  return (
    <div className="space-y-6">
      {modules.map((m) => {
        const items = permissions.filter((p) => p.module === m);
        const all = items.every((p) => selected.has(p.key));
        return (
          <fieldset key={m} className="rounded-lg border">
            <legend className="sr-only">{m} permissions</legend>
            <div className="flex items-center justify-between border-b bg-muted/60 px-4 py-2.5">
              <h3 className="text-sm font-semibold capitalize">{m}</h3>
              {editable && (
                <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => toggleModule(m, !all)}>
                  {all ? "Clear all" : "Select all"}
                </button>
              )}
            </div>
            <ul className="divide-y">
              {items.map((p) => (
                <li key={p.key}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5">
                    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]" checked={selected.has(p.key)} disabled={!editable}
                      onChange={(e) => toggle(p.key, e.target.checked)} />
                    <span className="min-w-0">
                      <span className="block text-sm">{p.description} {p.sensitive && <Badge variant="destructive" className="ml-1 align-middle">Sensitive</Badge>}</span>
                      <span className="block text-xs text-muted-foreground">{p.key}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        );
      })}

      {editable && (
        <div className="sticky bottom-0 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
          {sensitiveOn.length > 0 && (
            <p role="status" className="mb-2 text-sm text-destructive">You are granting sensitive permissions: {sensitiveOn.map((p) => p.key).join(", ")}.</p>
          )}
          <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save permissions</Button>
        </div>
      )}
    </div>
  );
}
