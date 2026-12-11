import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  navy: "bg-[#0f2557]/10 text-[#0f2557]", blue: "bg-blue-100 text-blue-800", green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-900", red: "bg-red-100 text-red-800", slate: "bg-slate-100 text-slate-700",
} as const;

/** A KPI card that opens the list it counts. The hint states exactly what is counted. */
export function SummaryCard({ label, value, hint, icon: Icon, href, tone = "navy" }: { label: string; value: number | null; hint: string; icon: LucideIcon; href: string; tone?: keyof typeof TONES }) {
  return (
    <Link href={href} className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="h-full rounded-xl border bg-card p-4 shadow-sm transition-colors group-hover:border-primary/40 group-hover:bg-accent/30">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", TONES[tone])}><Icon className="size-[18px]" aria-hidden="true" /></span>
        </div>
        <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value === null ? "—" : value.toLocaleString("en")}</p>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{hint}</p>
      </div>
    </Link>
  );
}
