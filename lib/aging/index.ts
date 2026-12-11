const DAY = 86_400_000;

/** Whole calendar-length days between two instants (timestamps come from the database in UTC). */
export function daysBetween(from: string | Date, to: string | Date = new Date()): number {
  return Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / DAY));
}

export function formatDuration(from: string | Date, to: string | Date = new Date()): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"}${h ? ` ${h} h` : ""}`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

export type Threshold = { key: string; label: string; min_days: number; max_days: number | null; color: string };

/** Picks the configured category for an age in days. Ranges are contiguous (enforced by the database). */
export function classify(days: number, thresholds: Threshold[]): Threshold | null {
  return thresholds.find((t) => days >= t.min_days && (t.max_days === null || days <= t.max_days)) ?? null;
}
