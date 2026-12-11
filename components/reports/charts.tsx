import { niceMax } from "@/lib/reports/summaries";

// Server-rendered SVG charts (no client JavaScript, no dependencies). Each carries a text alternative.
const C1 = "#1d4ed8", C2 = "#047857"; // blue / green: both >= 4.5:1 on white

export function HBarChart({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  if (!data.length) return <p className="text-sm text-muted-foreground">No data yet.</p>;
  const max = niceMax(Math.max(...data.map((d) => d.value)));
  const RH = 26, LW = 190, W = 560, H = data.length * RH + 6;
  return (
    <figure>
      <svg role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}`).join(", ")}`} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-xl">
        {data.map((d, i) => {
          const w = ((W - LW - 50) * d.value) / max;
          return (
            <g key={d.label} transform={`translate(0 ${i * RH + 3})`}>
              <text x={LW - 8} y={14} textAnchor="end" fontSize="12" fill="currentColor">{d.label.length > 28 ? d.label.slice(0, 27) + "…" : d.label}</text>
              <rect x={LW} y={2} width={Math.max(d.value ? 2 : 0, w)} height={16} rx={2} fill={C1} />
              <text x={LW + Math.max(2, w) + 6} y={14} fontSize="12" fill="currentColor">{d.value}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function MonthlyChart({ data }: { data: { period: string; registered: number; done: number }[] }) {
  const max = niceMax(Math.max(1, ...data.flatMap((d) => [d.registered, d.done])));
  const W = 640, H = 220, L = 34, B = 26, T = 10, cw = (W - L - 8) / data.length, ph = H - B - T;
  const bar = (v: number) => (v / max) * ph;
  const ticks = [0, max / 2, max];
  const mon = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" });
  return (
    <figure>
      <svg role="img" aria-label={`Documents registered and marked DONE per month: ${data.map((d) => `${d.period} registered ${d.registered}, DONE ${d.done}`).join("; ")}`} viewBox={`0 0 ${W} ${H}`} className="w-full max-w-2xl">
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - 8} y1={T + ph - bar(t)} y2={T + ph - bar(t)} stroke="currentColor" strokeOpacity={0.15} /><text x={L - 4} y={T + ph - bar(t) + 4} textAnchor="end" fontSize="10" fill="currentColor">{t}</text></g>)}
        {data.map((d, i) => {
          const x = L + i * cw;
          return (
            <g key={d.period}>
              <rect x={x + cw * 0.12} y={T + ph - bar(d.registered)} width={cw * 0.36} height={bar(d.registered)} fill={C1}><title>{`${d.period}: ${d.registered} registered`}</title></rect>
              <rect x={x + cw * 0.5} y={T + ph - bar(d.done)} width={cw * 0.36} height={bar(d.done)} fill={C2}><title>{`${d.period}: ${d.done} marked DONE`}</title></rect>
              <text x={x + cw / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="currentColor">{mon(d.period)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex gap-4 text-xs"><span><span className="mr-1 inline-block size-2.5 align-middle" style={{ background: C1 }} />Registered</span><span><span className="mr-1 inline-block size-2.5 align-middle" style={{ background: C2 }} />Marked DONE</span></figcaption>
    </figure>
  );
}

// ---------- Dashboard charts (same approach: server-rendered SVG, text alternative, contrast-checked colours) ----------
export const PALETTE = ["#0f2557", "#2563eb", "#0891b2", "#0d9488", "#b45309", "#b91c1c", "#6d28d9", "#475569"]; // all >= 4.5:1 against white

export function DonutChart({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <p className="py-8 text-center text-sm text-muted-foreground">No documents to chart yet.</p>;
  const R = 52, CIRC = 2 * Math.PI * R;
  let offset = 0;
  return (
    <figure className="flex flex-col items-center gap-4 sm:flex-row">
      <svg role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}`).join(", ")}`} viewBox="0 0 140 140" className="size-40 shrink-0 -rotate-90">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#e2e8f0" strokeWidth="18" />
        {data.map((d, i) => {
          const len = (d.value / total) * CIRC;
          const el = <circle key={d.label} cx="70" cy="70" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="18" strokeDasharray={`${len} ${CIRC - len}`} strokeDashoffset={-offset}><title>{`${d.label}: ${d.value}`}</title></circle>;
          offset += len; return el;
        })}
        <text x="70" y="70" transform="rotate(90 70 70)" textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="600" fill="currentColor">{total}</text>
      </svg>
      <figcaption className="w-full min-w-0 flex-1">
        <ul className="space-y-1.5 text-sm">
          {data.map((d, i) => (
            <li key={d.label} className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{d.label}</span>
              <span className="tabular-nums font-medium">{d.value}</span>
              <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round((d.value / total) * 100)}%</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

type Series = { key: string; label: string; color: string };
/** Columns per month, one or two series. */
export function ColumnChart({ title, data, series }: { title: string; data: ({ period: string } & Record<string, number | string>)[]; series: Series[] }) {
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const W = 560, H = 210, L = 34, B = 26, T = 10, cw = (W - L - 8) / Math.max(1, data.length), ph = H - B - T;
  const bar = (v: number) => (v / max) * ph;
  const mon = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" });
  const bw = (cw * 0.76) / series.length;
  return (
    <figure>
      <svg role="img" aria-label={`${title}: ${data.map((d) => `${d.period} ${series.map((s) => `${s.label} ${d[s.key]}`).join(", ")}`).join("; ")}`} viewBox={`0 0 ${W} ${H}`} className="w-full">
        {[0, max / 2, max].map((t) => <g key={t}><line x1={L} x2={W - 8} y1={T + ph - bar(t)} y2={T + ph - bar(t)} stroke="currentColor" strokeOpacity={0.12} /><text x={L - 4} y={T + ph - bar(t) + 4} textAnchor="end" fontSize="10" fill="currentColor">{t}</text></g>)}
        {data.map((d, i) => (
          <g key={d.period}>
            {series.map((s, k) => <rect key={s.key} x={L + i * cw + cw * 0.12 + k * bw} y={T + ph - bar(Number(d[s.key]) || 0)} width={bw} height={bar(Number(d[s.key]) || 0)} rx={2} fill={s.color}><title>{`${d.period}: ${s.label} ${d[s.key]}`}</title></rect>)}
            <text x={L + i * cw + cw / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="currentColor">{mon(d.period)}</text>
          </g>
        ))}
      </svg>
      {series.length > 1 && <figcaption className="mt-1 flex flex-wrap gap-4 text-xs">{series.map((s) => <span key={s.key}><span className="mr-1 inline-block size-2.5 rounded-sm align-middle" style={{ background: s.color }} />{s.label}</span>)}</figcaption>}
    </figure>
  );
}
