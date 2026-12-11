"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";
import { Loader2 } from "lucide-react";
import { refineRegister, registerTrailBase } from "@/lib/validations/trail";
import { registerTrailDocumentAction } from "@/app/(app)/documents/trail-actions";
import { callAction } from "@/lib/actions/client";
import { CONFIDENTIALITY, PRIORITIES } from "@/lib/documents/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

// The date-received field holds a datetime-local string; it is converted to an ISO instant on submit
// and the server validates everything again.
const formSchema = registerTrailBase.extend({ dateReceived: z.string().min(1, "Enter the date and time received") }).superRefine(refineRegister);
type FormValues = z.infer<typeof formSchema>;
type Option = { id: string; name: string };
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function TrailRegisterForm({
  types, departments, defaultDepartmentId, defaultPriority, today, offices,
}: { types: Option[]; departments: Option[]; defaultDepartmentId: string; defaultPriority: string; today: string; offices: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: "", referenceNumber: "", description: "", documentTypeId: "", originatingDepartmentId: defaultDepartmentId,
      dateReceived: toLocalInput(new Date()), priority: defaultPriority as FormValues["priority"], confidentiality: "Internal",
      forwardNow: true, office: "", contact: "", dateForwarded: today, remarks: "",
    },
  });
  const forwardNow = watch("forwardNow");

  const onSubmit = (values: FormValues) =>
    startTransition(async () => {
      const received = new Date(values.dateReceived);
      if (Number.isNaN(received.getTime())) return void toast.error("Enter a valid date and time received.");
      const res = await callAction(() => registerTrailDocumentAction({ ...values, dateReceived: received.toISOString() }));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      router.push(`/documents/${res.data!.id}`);
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-8">
      <section className="grid gap-5 sm:grid-cols-2" aria-labelledby="doc">
        <h2 id="doc" className="text-base font-semibold sm:col-span-2">The document</h2>
        <div className="sm:col-span-2"><Field label="Document title or description" htmlFor="title" error={errors.title?.message}><Input id="title" {...register("title")} /></Field></div>
        <Field label="Reference number" htmlFor="referenceNumber" error={errors.referenceNumber?.message} hint="The number on the document itself, if any"><Input id="referenceNumber" {...register("referenceNumber")} /></Field>
        <Field label="Category" htmlFor="documentTypeId" error={errors.documentTypeId?.message}>
          <Select id="documentTypeId" {...register("documentTypeId")}><option value="">Choose a category…</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
        </Field>
        <Field label="Date and time the hospital received / prepared it" htmlFor="dateReceived" error={errors.dateReceived?.message}><Input id="dateReceived" type="datetime-local" {...register("dateReceived")} /></Field>
        <Field label="Hospital department" htmlFor="originatingDepartmentId" error={errors.originatingDepartmentId?.message} hint="The hospital department this document belongs to">
          <Select id="originatingDepartmentId" {...register("originatingDepartmentId")}><option value="">Choose a department…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        </Field>
        <Field label="Priority" htmlFor="priority"><Select id="priority" {...register("priority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Confidentiality" htmlFor="confidentiality" hint="Confidential and restricted documents are never shown on the public status page"><Select id="confidentiality" {...register("confidentiality")}>{CONFIDENTIALITY.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <div className="sm:col-span-2"><Field label="More details (optional)" htmlFor="description" error={errors.description?.message}><Textarea id="description" className="min-h-20" {...register("description")} /></Field></div>
      </section>

      <section className="grid gap-5 border-t pt-6 sm:grid-cols-2" aria-labelledby="fwd">
        <h2 id="fwd" className="text-base font-semibold sm:col-span-2">Forwarding to the Provincial Government</h2>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium sm:col-span-2">
          <input type="checkbox" className="size-5 accent-[hsl(var(--primary))]" {...register("forwardNow")} /> This document is being forwarded now
        </label>
        {forwardNow ? (
          <>
            <Field label="Provincial Government office or department" htmlFor="office" error={errors.office?.message} hint={offices.length === 0 ? "No departments yet. Ask an administrator to add them under Provincial Departments." : "Choose from the list"}>
              <Select id="office" {...register("office")}><option value="">Select a department…</option>{offices.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
            </Field>
            <Field label="Date forwarded" htmlFor="dateForwarded" error={errors.dateForwarded?.message}><Input id="dateForwarded" type="date" {...register("dateForwarded")} /></Field>
            <div className="sm:col-span-2"><Field label="Person or office who received it (if known)" htmlFor="contact" error={errors.contact?.message}><Input id="contact" {...register("contact")} /></Field></div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground sm:col-span-2">The document will be recorded as “not yet forwarded”. You can forward it later from its page.</p>
        )}
        <div className="sm:col-span-2"><Field label="Remarks or follow-up notes" htmlFor="remarks" error={errors.remarks?.message}><Textarea id="remarks" className="min-h-20" {...register("remarks")} /></Field></div>
      </section>

      <div>
        <Button type="submit" size="lg" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} {forwardNow ? "Record and forward" : "Record document"}</Button>
        <p className="mt-2 text-xs text-muted-foreground">A tracking number and QR code are generated automatically. You can attach files on the next screen.</p>
      </div>
    </form>
  );
}
