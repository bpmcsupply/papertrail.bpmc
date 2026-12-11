import Link from "next/link";
import { LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";

/** Cards / List switch. Plain links (?view=), so it works without JavaScript and the view can be bookmarked. */
export function ViewToggle({ view }: { view: "cards" | "list" }) {
  const item = (v: "cards" | "list", label: string, Icon: typeof List) => (
    <Link
      href={v === "cards" ? "/dashboard" : "/dashboard?view=list"}
      aria-current={view === v ? "page" : undefined}
      className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        view === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
    >
      <Icon className="size-4" aria-hidden="true" /> {label}
    </Link>
  );
  return <nav aria-label="Dashboard view" className="inline-flex gap-1 rounded-lg bg-muted p-1 print:hidden">{item("cards", "Cards", LayoutGrid)}{item("list", "List", List)}</nav>;
}
