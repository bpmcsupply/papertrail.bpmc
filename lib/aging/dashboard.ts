// Types and pure helpers for the aging monitor. The numbers themselves come from SQL
// (aging_dashboard / document_aging_v); nothing here recomputes age.

export type CategoryCount = { key: string; label: string; color: string; count: number };
export type OfficeRow = { office: string; awaiting: number; late: number; oldest_days: number | null; returned: number; avg_turnaround: number | null };
export type PersonRow = { id: string; full_name: string; awaiting: number; late: number };
export type DocRow = { id: string; tracking_number: string; title: string; province_office: string | null; outstanding_days: number; category_key: string | null; category_label: string | null; category_color: string | null };
export type Dashboard = {
  total_awaiting: number; categories: CategoryCount[]; offices: OfficeRow[]; people: PersonRow[]; longest: DocRow[]; recently_overdue: DocRow[];
  not_forwarded_count: number; not_forwarded_oldest: { id: string; tracking_number: string; title: string; total_age: number }[];
};

export const EMPTY_DASHBOARD: Dashboard = { total_awaiting: 0, categories: [], offices: [], people: [], longest: [], recently_overdue: [], not_forwarded_count: 0, not_forwarded_oldest: [] };

/** Validates what came back from the database so a malformed payload can never crash the page. */
export function parseDashboard(raw: unknown): Dashboard {
  if (!raw || typeof raw !== "object") return EMPTY_DASHBOARD;
  const r = raw as Record<string, unknown>;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    total_awaiting: num(r.total_awaiting), categories: arr<CategoryCount>(r.categories).map((c) => ({ ...c, count: num(c.count) })),
    offices: arr<OfficeRow>(r.offices), people: arr<PersonRow>(r.people), longest: arr<DocRow>(r.longest), recently_overdue: arr<DocRow>(r.recently_overdue),
    not_forwarded_count: num(r.not_forwarded_count), not_forwarded_oldest: arr(r.not_forwarded_oldest),
  };
}

export const shorten = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Bars for "documents waiting, by Provincial office": on time vs late (overdue or critical). Offices with nothing waiting are left out. */
export function officeChart(offices: OfficeRow[], max = 8): { name: string; full: string; onTime: number; late: number }[] {
  return offices.filter((o) => o.awaiting > 0).sort((a, b) => b.awaiting - a.awaiting).slice(0, max)
    .map((o) => ({ name: shorten(o.office), full: o.office, onTime: Math.max(0, o.awaiting - o.late), late: o.late }));
}

/** A category is "late" when it is the overdue or critical band. */
export const isLateCategory = (key: string | null | undefined) => key === "overdue" || key === "critical";

/** One-line summary used in the "run check now" confirmation. */
export function describeRun(aging: Record<string, unknown>, emails: { configured: boolean; pending: number; sent: number; failed: number }): string {
  if (typeof aging.skipped === "string") return `Nothing was run: ${aging.skipped}.`;
  const n = (k: string) => (typeof aging[k] === "number" ? (aging[k] as number) : 0);
  const mail = !emails.configured ? (emails.pending > 0 ? ` ${emails.pending} email(s) are queued; email is not configured yet.` : "")
    : ` Emails: ${emails.sent} sent${emails.failed ? `, ${emails.failed} failed (will retry)` : ""}.`;
  return `Checked ${n("documents_checked")} document(s); ${n("notifications")} notification(s) created for ${n("documents_notified")} document(s).${mail}`;
}

/** Black or white text, whichever gives the higher WCAG contrast ratio on the given #rrggbb background. */
export function textOn(hex: string): "#000000" | "#ffffff" {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#000000";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.05 ? "#ffffff" : "#000000";
}
