// Pure helpers for the hospital -> Provincial Government paper trail. No I/O, fully unit-tested.

export const ISSUE_TYPES = ["Delay", "Missing document", "Incomplete or needs correction", "Cannot be located", "Other"] as const;

/** Plain-language status names for the hospital's process. Underlying values are the existing database statuses. */
export const TRAIL_STATUS_LABEL: Record<string, string> = {
  Registered: "Recorded — not yet forwarded",
  Received: "Recorded — not yet forwarded",
  Forwarded: "Forwarded to Provincial Government",
  "Under Review": "Being processed by Provincial Government",
  Pending: "Waiting / follow-up needed",
  Returned: "Returned to the hospital",
  Completed: "Completed (closed)",
  Archived: "Archived",
  DONE: "DONE",
};
/** Statuses that only exist on records created under the earlier internal-routing workflow. */
const LEGACY = new Set(["For Approval", "Approved", "Rejected", "Released"]);

export function trailLabel(status: string): string {
  if (TRAIL_STATUS_LABEL[status]) return TRAIL_STATUS_LABEL[status];
  return LEGACY.has(status) ? `${status} (earlier workflow)` : status;
}

export type TrailRow = {
  id: string; tracking_number: string; title: string; reference_number: string | null; description: string | null;
  document_type_id: string | null; province_office: string | null; provincial_contact: string | null; status: string;
  priority: string; confidentiality: string; date_received: string; date_forwarded: string | null; date_returned: string | null;
  remarks: string | null; is_active: boolean; days_outstanding: number | null; turnaround_days: number | null;
  open_issues: number; next_follow_up: string | null; last_action: string | null; last_action_at: string;
};

export const TRAIL_COLUMNS =
  "id, tracking_number, title, reference_number, description, document_type_id, province_office, provincial_contact, status, priority, confidentiality, " +
  "date_received, date_forwarded, date_returned, remarks, is_active, days_outstanding, turnaround_days, open_issues, next_follow_up, last_action, last_action_at";

const CLOSED = new Set(["Completed", "Archived", "Released", "Rejected"]);
// A DONE paper is finished: it is neither "waiting at the Province" nor "not yet forwarded".
export const isDone = (r: Pick<TrailRow, "status">) => r.status === "DONE";
const NOT_FORWARDED = (r: TrailRow) => !r.date_forwarded && !CLOSED.has(r.status) && !isDone(r);
const WITH_PROVINCE = (r: TrailRow) => !!r.date_forwarded && !r.date_returned && !CLOSED.has(r.status) && !isDone(r);

export const isNotForwarded = NOT_FORWARDED;
export const isWithProvince = WITH_PROVINCE;
export const isReturnedOpen = (r: TrailRow) => !!r.date_returned && r.status === "Returned";

export const normalizeOffice = (o: string | null | undefined) => (o ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export type Summary = {
  total: number; notForwarded: number; withProvince: number; returnedNotClosed: number; closed: number; done: number;
  withOpenIssues: number; followUpsDue: number; oldestOutstandingDays: number | null; avgTurnaroundDays: number | null;
};

/** `today` is an ISO date (YYYY-MM-DD) in the organization's timezone. */
export function summarize(rows: TrailRow[], today: string): Summary {
  const ta = rows.filter((r) => r.turnaround_days !== null).map((r) => r.turnaround_days as number);
  const out = rows.filter(WITH_PROVINCE).map((r) => r.days_outstanding ?? 0);
  return {
    total: rows.length,
    notForwarded: rows.filter(NOT_FORWARDED).length,
    withProvince: rows.filter(WITH_PROVINCE).length,
    returnedNotClosed: rows.filter(isReturnedOpen).length,
    closed: rows.filter((r) => CLOSED.has(r.status)).length,
    done: rows.filter(isDone).length,
    withOpenIssues: rows.filter((r) => r.open_issues > 0).length,
    followUpsDue: rows.filter((r) => r.open_issues > 0 && !!r.next_follow_up && r.next_follow_up <= today).length,
    oldestOutstandingDays: out.length ? Math.max(...out) : null,
    avgTurnaroundDays: ta.length ? Math.round((ta.reduce((a, b) => a + b, 0) / ta.length) * 10) / 10 : null,
  };
}

export type OfficeSummary = {
  office: string; forwarded: number; outstanding: number; returned: number; avgTurnaroundDays: number | null;
  oldestOutstandingDays: number | null; openIssues: number;
};

/** One line per receiving Provincial Government office. Names that differ only in case/spacing are one office. */
export function byOffice(rows: TrailRow[]): OfficeSummary[] {
  const groups = new Map<string, { label: string; rows: TrailRow[] }>();
  for (const r of rows.filter((x) => !!x.date_forwarded)) {
    const key = normalizeOffice(r.province_office) || "(office not recorded)";
    const g = groups.get(key) ?? { label: (r.province_office ?? "").trim() || "(office not recorded)", rows: [] };
    g.rows.push(r); groups.set(key, g);
  }
  return [...groups.values()].map(({ label, rows: rs }) => {
    const ta = rs.filter((r) => r.turnaround_days !== null).map((r) => r.turnaround_days as number);
    const out = rs.filter(WITH_PROVINCE).map((r) => r.days_outstanding ?? 0);
    return {
      office: label, forwarded: rs.length, outstanding: out.length, returned: rs.filter((r) => !!r.date_returned).length,
      avgTurnaroundDays: ta.length ? Math.round((ta.reduce((a, b) => a + b, 0) / ta.length) * 10) / 10 : null,
      oldestOutstandingDays: out.length ? Math.max(...out) : null,
      openIssues: rs.reduce((n, r) => n + r.open_issues, 0),
    };
  }).sort((a, b) => b.outstanding - a.outstanding || a.office.localeCompare(b.office));
}

/** Today's date (YYYY-MM-DD) in a given IANA timezone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone });
}
