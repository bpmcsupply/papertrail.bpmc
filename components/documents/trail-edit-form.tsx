"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { updateTrailSchema, type UpdateTrailInput } from "@/lib/validations/trail";
import { updateTrailDetailsAction } from "@/app/(app)/documents/trail-actions";
import { callAction } from "@/lib/actions/client";
import { CONFIDENTIALITY, PRIORITIES } from "@/lib/documents/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

export function TrailEditForm({ docId, initial, types, offices }: { docId: string; initial: UpdateTrailInput; types: { id: string; name: string }[]; offices: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<UpdateTrailInput>({ resolver: zodResolver(updateTrailSchema), defaultValues: initial });
  const onSubmit = (v: UpdateTrailInput) => startTransition(async () => {
    const res = await callAction(() => updateTrailDetailsAction(docId, v));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message); router.refresh();
  });
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Document title or description" htmlFor="e-title" error={errors.title?.message}><Input id="e-title" {...register("title")} /></Field></div>
      <Field label="Reference number" htmlFor="e-ref" error={errors.referenceNumber?.message}><Input id="e-ref" {...register("referenceNumber")} /></Field>
      <Field label="Category" htmlFor="e-type" error={errors.documentTypeId?.message}><Select id="e-type" {...register("documentTypeId")}><option value="">None</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      <Field label="Provincial Government office" htmlFor="e-office" error={errors.office?.message}><Input id="e-office" list="e-offices" autoComplete="off" {...register("office")} /><datalist id="e-offices">{offices.map((o) => <option key={o} value={o} />)}</datalist></Field>
      <Field label="Person or office who received it" htmlFor="e-contact" error={errors.contact?.message}><Input id="e-contact" {...register("contact")} /></Field>
      <Field label="Date forwarded" htmlFor="e-fwd" error={errors.dateForwarded?.message}><Input id="e-fwd" type="date" {...register("dateForwarded")} /></Field>
      <Field label="Date returned" htmlFor="e-ret" error={errors.dateReturned?.message} hint="Leave blank if it has not come back"><Input id="e-ret" type="date" {...register("dateReturned")} /></Field>
      <Field label="Priority" htmlFor="e-priority"><Select id="e-priority" {...register("priority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <Field label="Confidentiality" htmlFor="e-conf"><Select id="e-conf" {...register("confidentiality")}>{CONFIDENTIALITY.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="More details" htmlFor="e-desc" error={errors.description?.message}><Textarea id="e-desc" {...register("description")} /></Field></div>
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save changes</Button>
        <p className="mt-2 text-xs text-muted-foreground">Every change is recorded in the timeline and audit trail. The tracking number never changes.</p></div>
    </form>
  );
}
