// Single definition of every dashboard figure. The summary cards, the "view all" links and the monitoring table filter
// all use the same rule, so a card and the list it opens can never disagree. Pure; unit-tested.
//
// Source: the existing view document_aging_v (RLS applies: people only ever count what they may see).
// Aging bands come from the existing aging_threshold_settings keys (Phase 5); nothing is hardcoded about days.

export const GROUPS = ["pending", "progress", "done", "issues", "overdue", "approaching", "followup"] as const;
export type Group = (typeof GROUPS)[number];

export const PENDING_STATUSES = ["Registered", "Received", "Forwarded", "Pending"] as const;
export const DONE_STATUSES = ["DONE", "Completed"] as const;
export const LATE_CATEGORIES = ["overdue", "critical"] as const;
export const APPROACHING_CATEGORIES = ["approaching_delay", "delayed"] as const;

export const GROUP_INFO: Record<Group, { label: string; hint: string }> = {
  pending: { label: "Pending", hint: "Recorded, forwarded, or waiting for a reply or follow-up" },
  progress: { label: "In progress", hint: "Being processed by the Provincial Government (Under Review)" },
  done: { label: "Done / completed", hint: "Marked DONE or Completed" },
  issues: { label: "Returned / with issues", hint: "Returned to the hospital, or has an open problem" },
  overdue: { label: "Overdue", hint: "Waiting at the Provincial Government past the Overdue threshold (Overdue or Critical)" },
  approaching: { label: "Approaching the limit", hint: "Waiting, in the Approaching Delay or Delayed band" },
  followup: { label: "Follow-up due", hint: "Open paper with an open problem whose follow-up date is today or earlier" },
};
export const parseGroup = (v: string | undefined): Group | "" => ((GROUPS as readonly string[]).includes(v ?? "") ? (v as Group) : "");

export type AgingRow = {
  status: string; is_active?: boolean; awaiting: boolean; category_key: string | null; open_issues: number; next_follow_up: string | null;
};

/** Row-level version of each rule (used for charts and for tests that prove it matches the database filter). */
export function inGroup(r: AgingRow, g: Group, today: string): boolean {
  switch (g) {
    case "pending": return (PENDING_STATUSES as readonly string[]).includes(r.status);
    case "progress": return r.status === "Under Review";
    case "done": return (DONE_STATUSES as readonly string[]).includes(r.status);
    case "issues": return r.status !== "DONE" && r.is_active !== false && (r.status === "Returned" || r.open_issues > 0);
    case "overdue": return r.awaiting && (LATE_CATEGORIES as readonly string[]).includes(r.category_key ?? "");
    case "approaching": return r.awaiting && (APPROACHING_CATEGORIES as readonly string[]).includes(r.category_key ?? "");
    case "followup": return r.status !== "DONE" && r.is_active !== false && r.open_issues > 0 && !!r.next_follow_up && r.next_follow_up <= today;
  }
}

// Minimal structural type so this stays testable without the Supabase types.
type Q<T> = {
  in: (c: string, v: readonly string[]) => T; eq: (c: string, v: string | boolean) => T; neq: (c: string, v: string) => T;
  gt: (c: string, v: number) => T; lte: (c: string, v: string) => T; or: (f: string) => T;
};
/** Database version of each rule. `today` is the organization's local date (YYYY-MM-DD). */
export function applyGroup<T extends Q<T>>(q: T, g: Group, today: string): T {
  switch (g) {
    case "pending": return q.in("status", PENDING_STATUSES);
    case "progress": return q.eq("status", "Under Review");
    case "done": return q.in("status", DONE_STATUSES);
    case "issues": return q.eq("is_active", true).neq("status", "DONE").or("status.eq.Returned,open_issues.gt.0");
    case "overdue": return q.eq("awaiting", true).in("category_key", LATE_CATEGORIES);
    case "approaching": return q.eq("awaiting", true).in("category_key", APPROACHING_CATEGORIES);
    case "followup": return q.eq("is_active", true).neq("status", "DONE").gt("open_issues", 0).lte("next_follow_up", today);
  }
}
