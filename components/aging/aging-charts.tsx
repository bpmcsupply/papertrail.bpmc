"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Cat = { label: string; color: string; count: number };
type Off = { name: string; full: string; onTime: number; late: number };

/** Documents waiting at the Provincial Government, by how long they have waited. The tables below are the accessible equivalent. */
export function CategoryChart({ data }: { data: Cat[] }) {
  const total = data.reduce((n, d) => n + d.count, 0);
  return (
    <div role="img" aria-label={`Documents waiting by aging category: ${data.map((d) => `${d.label} ${d.count}`).join(", ")}`} className="h-64 w-full">
      {total === 0 ? <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Nothing is waiting at the Provincial Government.</p> : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 12 }} interval={0} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
            <Tooltip cursor={{ fill: "rgba(15,37,87,0.06)" }} />
            <Bar dataKey="count" name="Documents" radius={[4, 4, 0, 0]}>{data.map((d) => <Cell key={d.label} fill={d.color} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function OfficeChart({ data }: { data: Off[] }) {
  return (
    <div role="img" aria-label={`Documents waiting by Provincial office: ${data.map((d) => `${d.full} ${d.onTime + d.late} (${d.late} late)`).join(", ")}`} className="h-64 w-full">
      {data.length === 0 ? <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Nothing is waiting at the Provincial Government.</p> : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
            <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12 }} />
            <Tooltip labelFormatter={(_, p) => (p?.[0]?.payload as Off | undefined)?.full ?? ""} cursor={{ fill: "rgba(15,37,87,0.06)" }} />
            <Legend />
            <Bar dataKey="onTime" name="Within limits" stackId="a" fill="#16a34a" />
            <Bar dataKey="late" name="Overdue or critical" stackId="a" fill="#dc2626" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
