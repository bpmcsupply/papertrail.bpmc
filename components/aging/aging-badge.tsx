import { textOn } from "@/lib/aging/dashboard";

/** Colour-coded aging category. Text colour is chosen for contrast; the label is always shown, so colour is never the only signal. */
export function AgingBadge({ label, color }: { label: string | null; color: string | null }) {
  if (!label || !color) return <span className="text-muted-foreground">—</span>;
  return <span className="inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: color, color: textOn(color) }}>{label}</span>;
}
