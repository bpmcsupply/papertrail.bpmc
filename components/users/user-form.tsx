"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Check, Copy, Loader2, RefreshCw } from "lucide-react";
import { createUserSchema, updateUserSchema, type CreateUserInput, type UpdateUserInput } from "@/lib/validations/user";
import { createUserAction, updateUserAction } from "@/app/(app)/users/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/ui/field";

type Option = { id: string; name: string };
type Props = {
  userId: string | null;
  initial: UpdateUserInput & { email?: string; password?: string };
  roles: Option[];
  departments: (Option & { code: string })[];
  /** Departments the current admin cannot change (kept checked, not editable). */
  lockedDepartmentIds: string[];
};

function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  const pw = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  return /[A-Za-z]/.test(pw) && /\d/.test(pw) ? pw : generatePassword();
}

export function UserForm({ userId, initial, roles, departments, lockedDepartmentIds }: Props) {
  const router = useRouter();
  const creating = userId === null;
  const [pending, startTransition] = useTransition();
  const [created, setCreated] = useState<{ id: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const locked = new Set(lockedDepartmentIds);

  const form = useForm<CreateUserInput>({
    resolver: zodResolver(creating ? createUserSchema : updateUserSchema) as never,
    defaultValues: { email: "", password: creating ? "" : "x".repeat(12) + "1", ...initial } as CreateUserInput,
  });
  const { register, handleSubmit, watch, setValue, formState: { errors } } = form;
  const selected = watch("departmentIds") ?? [];
  const primary = watch("primaryDepartmentId");

  const toggleDept = (id: string, on: boolean) => {
    const next = on ? [...selected, id] : selected.filter((d) => d !== id);
    setValue("departmentIds", next, { shouldValidate: true });
    if (primary && !next.includes(primary)) setValue("primaryDepartmentId", "");
  };

  const onSubmit = (values: CreateUserInput) =>
    startTransition(async () => {
      if (creating) {
        const res = await callAction(() => createUserAction(values));
        if (!res.ok) return void toast.error(res.error);
        toast.success(res.message);
        setCreated({ id: res.data!.id, password: values.password });
      } else {
        const { email: _e, password: _p, ...rest } = values;
        void _e; void _p;
        const res = await callAction(() => updateUserAction(userId, rest));
        if (!res.ok) return void toast.error(res.error);
        toast.success(res.message);
        router.refresh();
      }
    });

  if (created) {
    return (
      <div role="status" className="space-y-4 rounded-lg border bg-accent p-5">
        <h3 className="text-base font-semibold">Account created</h3>
        <p className="text-sm">Give the user this initial password through a secure channel. It is shown only once, and they must change it the first time they sign in.</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 break-all rounded-md border bg-card px-3 py-2 text-sm">{created.password}</code>
          <Button type="button" variant="outline" size="icon" aria-label="Copy password"
            onClick={async () => { await navigator.clipboard.writeText(created.password); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        <div className="flex gap-2">
          <Button asChild><Link href={`/users/${created.id}`}>Open user</Link></Button>
          <Button variant="outline" asChild><Link href="/users/new" onClick={() => setCreated(null)}>Create another</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}><Input id="fullName" autoComplete="off" {...register("fullName")} /></Field>
      <Field label="Email" htmlFor="email" error={errors.email?.message} hint={creating ? "Used to sign in. Cannot be changed later." : undefined}>
        <Input id="email" type="email" disabled={!creating} {...register("email")} />
      </Field>
      <Field label="Username" htmlFor="username" error={errors.username?.message} hint="Optional"><Input id="username" autoComplete="off" {...register("username")} /></Field>
      <Field label="Employee ID" htmlFor="employeeId" error={errors.employeeId?.message}><Input id="employeeId" {...register("employeeId")} /></Field>
      <Field label="Position" htmlFor="positionTitle" error={errors.positionTitle?.message}><Input id="positionTitle" {...register("positionTitle")} /></Field>
      <Field label="Contact number" htmlFor="contactNumber" error={errors.contactNumber?.message}><Input id="contactNumber" type="tel" {...register("contactNumber")} /></Field>
      <Field label="Role" htmlFor="roleId" error={errors.roleId?.message}>
        <Select id="roleId" {...register("roleId")}>
          <option value="">Choose a role…</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
      </Field>

      {creating ? (
        <Field label="Initial password" htmlFor="password" error={errors.password?.message} hint="At least 12 characters with a letter and a number.">
          <div className="flex gap-2">
            <Input id="password" type="text" autoComplete="off" spellCheck={false} {...register("password")} />
            <Button type="button" variant="outline" size="icon" aria-label="Generate a password"
              onClick={() => setValue("password", generatePassword(), { shouldValidate: true })}><RefreshCw /></Button>
          </div>
        </Field>
      ) : <div />}

      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">Departments</legend>
        {departments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active departments yet. Create one first.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {departments.map((d) => {
              const isLocked = locked.has(d.id);
              return (
                <label key={d.id} className="flex min-h-11 items-center gap-2.5 rounded-md border bg-card px-3 text-sm">
                  <input type="checkbox" className="size-5 accent-[hsl(var(--primary))]" checked={selected.includes(d.id)} disabled={isLocked}
                    onChange={(e) => toggleDept(d.id, e.target.checked)} />
                  <span className="min-w-0 truncate">{d.name} <span className="text-muted-foreground">({d.code})</span></span>
                </label>
              );
            })}
          </div>
        )}
        {errors.departmentIds && <p role="alert" className="mt-1 text-sm text-destructive">{errors.departmentIds.message}</p>}
        {locked.size > 0 && <p className="mt-1 text-xs text-muted-foreground">Departments you do not manage are shown checked and cannot be changed.</p>}
      </fieldset>

      <Field label="Primary department" htmlFor="primaryDepartmentId" hint="Shown in the header and used as the default for registration.">
        <Select id="primaryDepartmentId" {...register("primaryDepartmentId")}>
          <option value="">First selected department</option>
          {departments.filter((d) => selected.includes(d.id)).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>

      {creating && (
        <div className="flex items-end pb-1">
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <input type="checkbox" className="size-5 accent-[hsl(var(--primary))]" {...register("isActive")} /> Activate the account immediately
          </label>
        </div>
      )}

      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {creating ? "Create user" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
