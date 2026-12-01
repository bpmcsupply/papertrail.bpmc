import { Database, Hammer } from "lucide-react";
import { PageHeader } from "./page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/permissions";
import { MODULES, type ModuleSlug } from "@/lib/modules";

/**
 * Permission-guarded shell for modules scheduled for later phases.
 * It is deliberately explicit that the feature is not built yet.
 */
export async function ModulePage({ slug }: { slug: ModuleSlug }) {
  const mod = MODULES[slug];
  await requirePermission(...mod.anyOf);

  return (
    <>
      <PageHeader title={mod.title} description={mod.description} />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Hammer className="size-4 text-muted-foreground" aria-hidden="true" />
            <CardTitle>Not built yet — scheduled for Phase {mod.phase}</CardTitle>
          </div>
          <CardDescription>
            The route, access control and database tables for this module are in place. The screens and actions are
            implemented in Phase {mod.phase}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Database className="size-4 text-muted-foreground" aria-hidden="true" /> Tables ready
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {mod.tables.map((t) => (
              <Badge key={t} variant="accent">{t}</Badge>
            ))}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
