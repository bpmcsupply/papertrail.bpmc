// Parsing of the monitoring table's URL parameters (pure; anything malformed is dropped, never sent to the database).
import { STATUSES } from "@/lib/documents/constants";
import { isDateStr, isUuid } from "@/lib/reports/time";
import { parsePage, sanitizeSearch } from "@/lib/validations/common";
import { parseGroup, type Group } from "./groups";

export const PAGE_SIZE = 10;
export const SORTS = { updated: "last_action_at", forwarded: "date_forwarded", age: "outstanding_days", tracking: "tracking_number", title: "title" } as const;
export type SortKey = keyof typeof SORTS;
export type MonitorParams = { q: string; dept: string; status: string; from: string; to: string; group: Group | ""; sort: SortKey; dir: "asc" | "desc"; page: number };

export function parseMonitor(sp: Record<string, string | undefined>): MonitorParams {
  const sort = (Object.keys(SORTS) as string[]).includes(sp.sort ?? "") ? (sp.sort as SortKey) : "updated";
  const textual = sort === "tracking" || sort === "title";
  return {
    q: sanitizeSearch(sp.q),
    dept: isUuid(sp.dept) ? sp.dept : "",
    status: (STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status! : "",
    from: isDateStr(sp.from) ? sp.from : "",
    to: isDateStr(sp.to) ? sp.to : "",
    group: parseGroup(sp.group),
    sort,
    dir: sp.dir === "asc" ? "asc" : sp.dir === "desc" ? "desc" : textual ? "asc" : "desc",
    page: parsePage(sp.page),
  };
}
/** Parameters worth keeping in links (defaults omitted so URLs stay short). */
export function monitorQuery(p: MonitorParams, over: Partial<Record<keyof MonitorParams, string | number>> = {}): string {
  const all = { ...p, ...over } as Record<string, string | number>;
  const u = new URLSearchParams();
  for (const k of ["q", "dept", "status", "from", "to", "group", "sort", "dir"]) if (all[k] !== "" && all[k] !== undefined) u.set(k, String(all[k]));
  if (Number(all.page) > 1) u.set("page", String(all.page));
  if (u.get("sort") === "updated") u.delete("sort");
  if (!u.has("sort") && u.get("dir") === "desc") u.delete("dir");
  return u.toString();
}
