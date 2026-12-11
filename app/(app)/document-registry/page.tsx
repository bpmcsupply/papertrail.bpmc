import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { TrailList } from "@/components/documents/trail-list";
import { Button } from "@/components/ui/button";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";

export const metadata: Metadata = { title: "Document Registry" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(...MODULES["document-registry"].anyOf);
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Document Registry" description="Every document the hospital has recorded for the Provincial Government: forwarded, returned and closed."
        actions={can(user, "documents.register") ? <Button asChild><Link href="/documents/new"><Plus /> Record a document</Link></Button> : undefined} />
      <TrailList basePath="/document-registry" sp={sp} preset="all" />
    </>
  );
}
