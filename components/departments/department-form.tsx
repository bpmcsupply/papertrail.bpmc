"use client";

import { callAction } from "@/lib/actions/client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { departmentSchema, type DepartmentInput } from "@/lib/validations/department";
import { saveDepartmentAction } from "@/app/(app)/departments/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

export function DepartmentForm({
  id, initial, headOptions,
}: { id: string | null; initial: DepartmentInput; headOptions: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<DepartmentInput>({
    resolver: zodResolver(departmentSchema), defaultValues: initial,
  });

  const onSubmit = (values: DepartmentInput) =>
    startTransition(async () => {
      const res = await callAction(() => saveDepartmentAction(id, values));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      if (!id && res.data) router.push(`/departments/${res.data.id}`);
      else router.refresh();
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <Field label="Department name" htmlFor="name" error={errors.name?.message}>
        <Input id="name" {...register("name")} />
      </Field>
      <Field label="Department code" htmlFor="code" error={errors.code?.message} hint="Short unique code, e.g. HR or FIN">
        <Input id="code" className="uppercase" {...register("code")} />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Description" htmlFor="description" error={errors.description?.message}>
          <Textarea id="description" {...register("description")} />
        </Field>
      </div>
      <Field label="Department head" htmlFor="headId" error={errors.headId?.message} hint="The head is automatically added as a member.">
        <Select id="headId" {...register("headId")}>
          <option value="">No head assigned</option>
          {headOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </Field>
      <Field label="Contact number" htmlFor="contactNumber" error={errors.contactNumber?.message}>
        <Input id="contactNumber" type="tel" {...register("contactNumber")} />
      </Field>
      <Field label="Contact email" htmlFor="contactEmail" error={errors.contactEmail?.message}>
        <Input id="contactEmail" type="email" {...register("contactEmail")} />
      </Field>
      <div className="flex items-end pb-1">
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" className="size-5 rounded border-input accent-[hsl(var(--primary))]" {...register("isActive")} />
          Active (available for routing and assignment)
        </label>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {id ? "Save changes" : "Create department"}
        </Button>
      </div>
    </form>
  );
}
