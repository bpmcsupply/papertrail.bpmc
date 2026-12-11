"use client";

import { callAction } from "@/lib/actions/client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { categorySchema, type CategoryInput } from "@/lib/validations/settings";
import { saveCategoryAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

export type CategoryRow = CategoryInput & { id: string };

function CategoryForm({ id, initial, compact }: { id: string | null; initial: CategoryInput; compact?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<CategoryInput>({ resolver: zodResolver(categorySchema), defaultValues: initial });
  const uid = id ?? "new";

  const onSubmit = (values: CategoryInput) =>
    startTransition(async () => {
      const res = await callAction(() => saveCategoryAction(id, values));
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.message);
      if (!id) reset(initial);
      router.refresh();
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-3 sm:grid-cols-[1fr_1.4fr_6rem_auto_auto] sm:items-end">
      <Field label="Name" htmlFor={`name-${uid}`} error={errors.name?.message}><Input id={`name-${uid}`} {...register("name")} /></Field>
      <Field label="Description" htmlFor={`desc-${uid}`} error={errors.description?.message}><Input id={`desc-${uid}`} {...register("description")} /></Field>
      <Field label="Order" htmlFor={`ord-${uid}`} error={errors.sortOrder?.message}><Input id={`ord-${uid}`} type="number" min={0} {...register("sortOrder", { valueAsNumber: true })} /></Field>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-5 accent-[hsl(var(--primary))]" {...register("isActive")} /> Active</label>
      <Button type="submit" variant={compact ? "outline" : "default"} disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden="true" />}{id ? "Save" : "Add category"}</Button>
    </form>
  );
}

export function CategoryManager({ rows, nextOrder }: { rows: CategoryRow[]; nextOrder: number }) {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border bg-accent/40 p-4">
        <h3 className="mb-3 text-sm font-semibold">Add a category</h3>
        <CategoryForm id={null} initial={{ name: "", description: "", sortOrder: nextOrder, isActive: true }} />
      </div>
      <ul className="divide-y rounded-lg border">
        {rows.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No categories yet.</li>}
        {rows.map((r) => (
          <li key={r.id} className="p-4"><CategoryForm id={r.id} initial={r} compact /></li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Categories are never deleted, so documents keep their type. Deactivate one to hide it from new registrations.</p>
    </div>
  );
}
