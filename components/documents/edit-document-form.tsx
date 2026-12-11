"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { updateDocumentSchema, type UpdateDocumentInput } from "@/lib/validations/document";
import { updateDocumentAction } from "@/app/(app)/documents/actions";
import { CONFIDENTIALITY, PRIORITIES } from "@/lib/documents/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

export function EditDocumentForm({ docId, initial, types }: { docId: string; initial: UpdateDocumentInput; types: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<UpdateDocumentInput>({ resolver: zodResolver(updateDocumentSchema), defaultValues: initial });
  const onSubmit = (values: UpdateDocumentInput) => startTransition(async () => {
    const res = await updateDocumentAction(docId, values);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message);
    router.refresh();
  });
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Title" htmlFor="e-title" error={errors.title?.message}><Input id="e-title" {...register("title")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Subject" htmlFor="e-subject" error={errors.subject?.message}><Input id="e-subject" {...register("subject")} /></Field></div>
      <Field label="Category" htmlFor="e-type" error={errors.documentTypeId?.message}><Select id="e-type" {...register("documentTypeId")}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      <Field label="Reference number" htmlFor="e-ref" error={errors.referenceNumber?.message}><Input id="e-ref" {...register("referenceNumber")} /></Field>
      <Field label="Sender" htmlFor="e-sender" error={errors.sender?.message}><Input id="e-sender" {...register("sender")} /></Field>
      <Field label="Recipient" htmlFor="e-recipient" error={errors.recipient?.message}><Input id="e-recipient" {...register("recipient")} /></Field>
      <Field label="Priority" htmlFor="e-priority"><Select id="e-priority" {...register("priority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <Field label="Confidentiality" htmlFor="e-conf"><Select id="e-conf" {...register("confidentiality")}>{CONFIDENTIALITY.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Description" htmlFor="e-desc" error={errors.description?.message}><Textarea id="e-desc" {...register("description")} /></Field></div>
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save changes</Button>
        <p className="mt-2 text-xs text-muted-foreground">Tracking number and date received can never be changed. Every edit is recorded with its before and after values.</p></div>
    </form>
  );
}
