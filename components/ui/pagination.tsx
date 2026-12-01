import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "./button";
import { cn } from "@/lib/utils";

export function Pagination({
  page, pageSize, total, basePath, params,
}: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && sp.set(k, v));
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const cls = buttonVariants({ variant: "outline", size: "sm" });

  return (
    <nav aria-label="Pagination" className="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:flex-row">
      <p className="text-muted-foreground">{total === 0 ? "No results" : `Showing ${from}–${to} of ${total}`}</p>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link href={href(page - 1)} className={cls}><ChevronLeft /> Previous</Link>
                  : <span className={cn(cls, "pointer-events-none opacity-50")} aria-disabled="true"><ChevronLeft /> Previous</span>}
        <span className="px-1 text-muted-foreground">Page {Math.min(page, pages)} of {pages}</span>
        {page < pages ? <Link href={href(page + 1)} className={cls}>Next <ChevronRight /></Link>
                      : <span className={cn(cls, "pointer-events-none opacity-50")} aria-disabled="true">Next <ChevronRight /></span>}
      </div>
    </nav>
  );
}
