"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, UserPlus } from "lucide-react";
import { setDepartmentMemberAction } from "@/app/(app)/departments/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ConfirmAction } from "@/components/ui/confirm-action";

export function AddMemberForm({ deptId, options }: { deptId: string; options: { id: string; name: string }[] }) {
  const [userId, setUserId] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (options.length === 0) return <p className="text-sm text-muted-foreground">Every active user you can see is already a member.</p>;

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (!userId) return void toast.error("Choose a user to add.");
        startTransition(async () => {
          const res = await callAction(() => setDepartmentMemberAction(deptId, userId, true));
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.message);
          setUserId("");
          router.refresh();
        });
      }}
    >
      <label htmlFor="add-member" className="sr-only">User to add</label>
      <Select id="add-member" value={userId} onChange={(e) => setUserId(e.target.value)} className="sm:max-w-xs">
        <option value="">Select a user…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </Select>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />} Add member
      </Button>
    </form>
  );
}

export function RemoveMemberButton({ deptId, userId, name }: { deptId: string; userId: string; name: string }) {
  return (
    <ConfirmAction
      trigger="Remove"
      variant="destructive"
      title={`Remove ${name}?`}
      description="They will lose department-based access to its documents. Documents already assigned to them are not reassigned."
      confirmLabel="Remove member"
      action={() => setDepartmentMemberAction(deptId, userId, false)}
    />
  );
}
