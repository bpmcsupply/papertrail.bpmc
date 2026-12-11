"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import { registerDocumentSchema } from "@/lib/validations/document";
import { registerDocumentAction } from "@/app/(app)/documents/actions";
import { CONFIDENTIALITY, PRIORITIES } from "@/lib/documents/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

type Option = { id: string; name: string };
// The date field holds a datetime-local string; it is converted to an ISO instant on submit and the server re-validates everything.
const formSchema = registerDocumentSchema.extend({ dateReceived: z.string().min(1, "Enter the date and time received") });
type FormValues = z.infer<typeof formSchema>;

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function RegisterForm({
  direction, types, departments, defaultDepartmentId, defaultPriority,
}: { direction: "incoming" | "outgoing" | "internal"; types: Option[]; departments: Option[]; defaultDepartmentId: string; defaultPriority: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<FormValues>({
    // dateReceived is a datetime-local string in the form; it is converted to an ISO instant on submit
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: "", subject: "", documentTypeId: "", referenceNumber: "", direction, sender: "", recipient: "",
      originatingDepartmentId: defaultDepartmentId, dateReceived: toLocalInput(new Date()),
      priority: defaultPriority as FormValues["priority"], confidentiality: "Internal", description: "", remarks: "",
    },
  });

  const onSubmit = (values: FormValues) =>
    startTransition(async () => {
      const iso = new Date(values.dateReceived);
      if (Number.isNaN(iso.getTime())) return void toast.error("Enter a valid date and time received.");
      const res = await registerDocumentAction({ ...values, dateReceived: iso.toISOString() });
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      router.push(`/documents/${res.data!.id}`);
    });

  const incoming = direction === "incoming";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Document title" htmlFor="title" error={errors.title?.message}><Input id="title" {...register("title")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Subject" htmlFor="subject" error={errors.subject?.message}><Input id="subject" {...register("subject")} /></Field></div>
      <Field label="Category" htmlFor="documentTypeId" error={errors.documentTypeId?.message}>
        <Select id="documentTypeId" {...register("documentTypeId")}><option value="">Choose a category…</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
      </Field>
      <Field label="Reference number" htmlFor="referenceNumber" error={errors.referenceNumber?.message} hint="The sender’s own number, if any"><Input id="referenceNumber" {...register("referenceNumber")} /></Field>
      <Field label={incoming ? "Sender (from)" : "Sender / prepared by"} htmlFor="sender" error={errors.sender?.message}><Input id="sender" {...register("sender")} /></Field>
      <Field label={incoming ? "Recipient (addressed to)" : "Recipient (to)"} htmlFor="recipient" error={errors.recipient?.message}><Input id="recipient" {...register("recipient")} /></Field>
      <Field label="Originating department" htmlFor="originatingDepartmentId" error={errors.originatingDepartmentId?.message} hint="The department that holds the document first.">
        <Select id="originatingDepartmentId" {...register("originatingDepartmentId")}><option value="">Choose a department…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
      </Field>
      <Field label="Date and time received" htmlFor="dateReceived" error={errors.dateReceived?.message} hint="Total document age is counted from here and never resets.">
        <Input id="dateReceived" type="datetime-local" {...register("dateReceived")} />
      </Field>
      <Field label="Priority" htmlFor="priority" error={errors.priority?.message}><Select id="priority" {...register("priority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <Field label="Confidentiality" htmlFor="confidentiality" error={errors.confidentiality?.message} hint="Restricted documents are visible only to authorized staff of the departments involved.">
        <Select id="confidentiality" {...register("confidentiality")}>{CONFIDENTIALITY.map((p) => <option key={p}>{p}</option>)}</Select>
      </Field>
      <div className="sm:col-span-2"><Field label="Description" htmlFor="description" error={errors.description?.message}><Textarea id="description" {...register("description")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Remarks" htmlFor="remarks" error={errors.remarks?.message}><Textarea id="remarks" className="min-h-20" {...register("remarks")} /></Field></div>
      <input type="hidden" {...register("direction")} />
      <div className="sm:col-span-2">
        <Button type="submit" size="lg" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Register document</Button>
        <p className="mt-2 text-xs text-muted-foreground">A tracking number and QR code are generated automatically. You can attach files on the next screen.</p>
      </div>
    </form>
  );
}
