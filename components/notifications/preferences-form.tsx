"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveNotificationPrefsAction } from "@/app/(app)/notifications/actions";
import { callAction } from "@/lib/actions/client";
import { Button } from "@/components/ui/button";

export function PreferencesForm({ inApp, email, emailAvailable }: { inApp: boolean; email: boolean; emailAvailable: boolean }) {
  const router = useRouter();
  const [v, setV] = useState({ inApp, email });
  const [pending, startTransition] = useTransition();
  const save = () => startTransition(async () => {
    const res = await callAction(() => saveNotificationPrefsAction(v));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message); router.refresh();
  });
  const box = "size-5 accent-[hsl(var(--primary))]";
  return (
    <div className="space-y-3">
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className={box} checked={v.inApp} onChange={(e) => setV({ ...v, inApp: e.target.checked })} /> Show notifications in the app</label>
      <label className={`flex min-h-11 items-center gap-2.5 text-sm font-medium ${emailAvailable ? "" : "opacity-60"}`}>
        <input type="checkbox" className={box} disabled={!emailAvailable} checked={v.email} onChange={(e) => setV({ ...v, email: e.target.checked })} /> Also email me
      </label>
      {!emailAvailable && <p className="text-xs text-muted-foreground">Email notifications are turned off for the organization. An administrator can enable them in System settings.</p>}
      <Button type="button" onClick={save} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save preferences</Button>
    </div>
  );
}
