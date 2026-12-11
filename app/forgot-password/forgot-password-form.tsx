"use client";

import { callAction } from "@/lib/actions/client";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { forgotPasswordSchema } from "@/lib/validations/user";
import { requestPasswordResetAction } from "@/lib/auth/password-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import type { z } from "zod";

type Values = z.infer<typeof forgotPasswordSchema>;

export function ForgotPasswordForm() {
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });

  const onSubmit = (values: Values) =>
    startTransition(async () => {
      const res = await callAction(() => requestPasswordResetAction(values));
      setMessage(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-5">
      <Field label="Email" htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" inputMode="email" {...register("email")} />
      </Field>
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"}
          className={message.kind === "ok" ? "rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground" : "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"}>
          {message.text}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />} Send reset link
      </Button>
    </form>
  );
}
