export default function DashboardLoading() {
  const box = (h: string, extra = "") => <div className={`${h} rounded-xl bg-secondary ${extra}`} />;
  return (
    <div role="status" aria-label="Loading the dashboard" className="animate-pulse space-y-6">
      {box("h-8 w-64", "rounded-md")}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <div key={i}>{box("h-28")}</div>)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <div key={i}>{box("h-64")}</div>)}</div>
      {box("h-72")}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
