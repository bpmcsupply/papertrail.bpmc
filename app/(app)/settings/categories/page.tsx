import type { Metadata } from "next";
import { CategoryManager, type CategoryRow } from "@/components/settings/category-manager";
import { Card, CardContent } from "@/components/ui/card";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Document categories" };

export default async function CategoriesPage() {
  await requirePermission("categories.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("document_types").select("id, name, description, sort_order, is_active").order("sort_order").order("name");
  const rows: CategoryRow[] = ((data ?? []) as { id: string; name: string; description: string | null; sort_order: number; is_active: boolean }[])
    .map((r) => ({ id: r.id, name: r.name, description: r.description ?? "", sortOrder: r.sort_order, isActive: r.is_active }));

  return (
    <Card><CardContent className="pt-5">
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load categories: {error.message}</p>}
      <CategoryManager rows={rows} nextOrder={rows.reduce((m, r) => Math.max(m, r.sortOrder), 0) + 1} />
    </CardContent></Card>
  );
}
