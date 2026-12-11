import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<string, string> = {
  Received: "bg-blue-100 text-blue-900", Registered: "bg-blue-100 text-blue-900",
  Pending: "bg-amber-100 text-amber-900", "Under Review": "bg-amber-100 text-amber-900",
  Forwarded: "bg-indigo-100 text-indigo-900", "For Approval": "bg-violet-100 text-violet-900",
  Approved: "bg-emerald-100 text-emerald-900", Rejected: "bg-red-100 text-red-900", Returned: "bg-orange-100 text-orange-900",
  Released: "bg-slate-200 text-slate-800", Completed: "bg-emerald-100 text-emerald-900", Archived: "bg-slate-200 text-slate-700",
  DONE: "bg-emerald-700 text-white",
};
const PRIORITY_STYLE: Record<string, string> = {
  Low: "bg-slate-100 text-slate-700", Normal: "bg-blue-50 text-blue-900", High: "bg-orange-100 text-orange-900", Urgent: "bg-red-100 text-red-900",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_STYLE[status] ?? "bg-secondary")}>{label ?? status}</span>;
}
export function PriorityBadge({ priority }: { priority: string }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", PRIORITY_STYLE[priority] ?? "bg-secondary")}>{priority}</span>;
}
