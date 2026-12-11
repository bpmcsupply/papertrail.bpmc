"use client";

import { callAction } from "@/lib/actions/client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { ownProfileSchema, type OwnProfileInput } from "@/lib/validations/user";
import { updateOwnProfileAction } from "@/app/(app)/profile/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

export function ProfileForm({ initial }: { initial: OwnProfileInput }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<OwnProfileInput>({ resolver: zodResolver(ownProfileSchema), defaultValues: initial });
  const onSubmit = (v: OwnProfileInput) => startTransition(async () => {
    const res = await callAction(() => updateOwnProfileAction(v));
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message);
    router.refresh();
  });
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}><Input id="fullName" {...register("fullName")} /></Field>
      <Field label="Contact number" htmlFor="contactNumber" error={errors.contactNumber?.message}><Input id="contactNumber" type="tel" {...register("contactNumber")} /></Field>
      <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save profile</Button>
    </form>
  );
}
