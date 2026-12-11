"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { callAction } from "@/lib/actions/client";
import { provincialDepartmentSchema, type ProvincialDepartmentInput } from "@/lib/validations/provincial";
import { saveProvincialDepartmentAction } from "@/app/(app)/provincial-departments/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

export function ProvincialForm({ id, initial, nameLocked }: { id: string | null; initial: ProvincialDepartmentInput; nameLocked?: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<ProvincialDepartmentInput>({ resolver: zodResolver(provincialDepartmentSchema), defaultValues: initial });

  const onSubmit = (values: ProvincialDepartmentInput) =>
    startTransition(async () => {
      const res = await callAction(() => saveProvincialDepartmentAction(id, values));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      if (!id) router.push("/provincial-departments"); else router.refresh();
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field label="Department or office name" htmlFor="name" error={errors.name?.message}
          hint={nameLocked ? nameLocked : "Exactly as it should appear on papers and reports, e.g. Provincial Health Office"}>
          <Input id="name" {...register("name")} />
        </Field>
      </div>
      <Field label="Short code (optional)" htmlFor="code" error={errors.code?.message} hint="e.g. PHO"><Input id="code" className="uppercase" {...register("code")} /></Field>
      <Field label="Contact person (optional)" htmlFor="contactPerson" error={errors.contactPerson?.message}><Input id="contactPerson" {...register("contactPerson")} /></Field>
      <Field label="Contact number (optional)" htmlFor="contactNumber" error={errors.contactNumber?.message}><Input id="contactNumber" type="tel" {...register("contactNumber")} /></Field>
      <Field label="Contact email (optional)" htmlFor="contactEmail" error={errors.contactEmail?.message}><Input id="contactEmail" type="email" {...register("contactEmail")} /></Field>
      <div className="sm:col-span-2"><Field label="Notes (optional)" htmlFor="description" error={errors.description?.message}><Textarea id="description" {...register("description")} /></Field></div>
      <div className="flex items-end pb-1 sm:col-span-2">
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" className="size-5 rounded border-input accent-[hsl(var(--primary))]" {...register("isActive")} />
          Active (appears in the dropdown when recording or forwarding papers)
        </label>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />}{id ? "Save changes" : "Add provincial department"}</Button>
      </div>
    </form>
  );
}
