"use client";

import { callAction } from "@/lib/actions/client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { generalSettingsSchema, PRIORITIES, type GeneralSettingsInput } from "@/lib/validations/settings";
import { saveGeneralSettingsAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";

const DAYS = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["7", "Sun"]] as const;
const check = "size-5 accent-[hsl(var(--primary))]";

export function GeneralSettingsForm({ initial, timezones }: { initial: GeneralSettingsInput; timezones: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<GeneralSettingsInput>({
    resolver: zodResolver(generalSettingsSchema), defaultValues: initial,
  });
  const days = watch("workingDays");
  const example = `${watch("trackingPrefix") || "BPMC"}-${new Date().getFullYear()}-${"1".padStart(Number(watch("trackingPadding")) || 6, "0")}`;

  const onSubmit = (values: GeneralSettingsInput) =>
    startTransition(async () => {
      const res = await callAction(() => saveGeneralSettingsAction(values));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      router.refresh();
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-8">
      <section aria-labelledby="org" className="space-y-5">
        <h2 id="org" className="text-base font-semibold">Organization</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Organization name" htmlFor="orgName" error={errors.orgName?.message}><Input id="orgName" {...register("orgName")} /></Field>
          <Field label="Timezone" htmlFor="timezone" error={errors.timezone?.message} hint="Used for dates, tracking-number years and document aging.">
            <Select id="timezone" {...register("timezone")}>{timezones.map((t) => <option key={t} value={t}>{t}</option>)}</Select>
          </Field>
          <div className="sm:col-span-2"><Field label="Address" htmlFor="orgAddress" error={errors.orgAddress?.message}><Textarea id="orgAddress" className="min-h-20" {...register("orgAddress")} /></Field></div>
          <Field label="Contact email" htmlFor="orgEmail" error={errors.orgEmail?.message}><Input id="orgEmail" type="email" {...register("orgEmail")} /></Field>
          <Field label="Contact phone" htmlFor="orgPhone" error={errors.orgPhone?.message}><Input id="orgPhone" type="tel" {...register("orgPhone")} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Logo upload arrives with file storage in Phase 3.</p>
      </section>

      <section aria-labelledby="docs" className="space-y-5 border-t pt-6">
        <h2 id="docs" className="text-base font-semibold">Documents</h2>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Tracking prefix" htmlFor="trackingPrefix" error={errors.trackingPrefix?.message}><Input id="trackingPrefix" className="uppercase" {...register("trackingPrefix")} /></Field>
          <Field label="Number length" htmlFor="trackingPadding" error={errors.trackingPadding?.message} hint="Digits in the running number">
            <Input id="trackingPadding" type="number" min={4} max={10} {...register("trackingPadding", { valueAsNumber: true })} />
          </Field>
          <Field label="Default priority" htmlFor="defaultPriority" error={errors.defaultPriority?.message}>
            <Select id="defaultPriority" {...register("defaultPriority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select>
          </Field>
        </div>
        <p className="text-sm text-muted-foreground">Next numbers will look like <code className="rounded bg-muted px-1.5 py-0.5">{example}</code>. Existing tracking numbers never change.</p>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className={check} {...register("requireAcceptance")} /> Receiving departments must accept a transfer before it counts as received</label>
      </section>

      <section aria-labelledby="qr" className="space-y-3 border-t pt-6">
        <h2 id="qr" className="text-base font-semibold">QR tracking</h2>
        <p className="text-sm text-muted-foreground">QR codes always require sign-in. When this is on, individual non-confidential documents can additionally be approved for a public status page that shows only tracking number, category, date received, current department and status.</p>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className={check} {...register("publicTracking")} /> Allow public status tracking for individually approved documents</label>
      </section>

      <section aria-labelledby="aging" className="space-y-4 border-t pt-6">
        <h2 id="aging" className="text-base font-semibold">Aging calculation</h2>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className={check} {...register("workingDaysEnabled")} /> Count working days only</label>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Working days</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map(([n, label]) => (
              <label key={n} className="flex min-h-11 items-center gap-2 rounded-md border bg-card px-3 text-sm">
                <input type="checkbox" className={check} checked={days.includes(Number(n))}
                  onChange={(e) => setValue("workingDays", e.target.checked ? [...days, Number(n)] : days.filter((d) => d !== Number(n)), { shouldValidate: true })} />
                {label}
              </label>
            ))}
          </div>
          {errors.workingDays && <p role="alert" className="mt-1 text-sm text-destructive">{errors.workingDays.message as string}</p>}
        </fieldset>
        <p className="text-xs text-muted-foreground">Thresholds and the notification schedule are on the Aging tab.</p>
      </section>

      <section aria-labelledby="notif" className="space-y-3 border-t pt-6">
        <h2 id="notif" className="text-base font-semibold">Notifications</h2>
        <p className="text-sm text-muted-foreground">In-app notifications are always on. Email requires SMTP to be configured in Supabase.</p>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className={check} {...register("emailNotifications")} /> Also send notifications by email</label>
      </section>

      <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save settings</Button>
    </form>
  );
}
