'use client';
import React from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtNum } from '../../lib/format';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { Card, PickArea } from '../ui';

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const short = (v: unknown) => { const x = Number(v); return x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1000 ? `${x < 10_000 ? Number((x / 1000).toFixed(1)) : Math.round(x / 1000)}k` : String(v); };
type Series = [key: string, name: string, color: string];
export const BLUE = '#2563eb', GREEN = '#16a34a', AMBER = '#d97706', RED = '#dc2626';
/** Column or line chart in the house style. Long names are cut on the axis and shown whole in the tooltip. With `onPick` a click on a column filters the page by its `id` (else its name) and the others turn pale. */
export function Chart({ title, data, series, line, stack, height = 230, picked = '', onPick }: { title: string; data: any[]; series: Series[]; line?: boolean; stack?: boolean; height?: number; picked?: string; onPick?: (id: string) => void }) {
  const idOf = (d: any) => String(d.id ?? d.name ?? ''), on = data.find((d) => picked && idOf(d) === picked);
  const days = !line && data.length > 16, many = !line && !days && (data.length > 5 || (data.length > 3 && data.some((d) => String(d.name).length > 10))); // long names would run into each other
  const common = <><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={line || days ? 'preserveStartEnd' : 0} minTickGap={12} angle={many ? -30 : 0} textAnchor={many ? 'end' : 'middle'} height={many ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={46} /><Tooltip formatter={(v: any) => fmtNum(Math.round(Number(v) * 10) / 10)} />{series.length > 1 && <Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />}</>;
  const margin = { top: 8, right: 12, left: 0, bottom: 0 };
  return (
    <Card title={title}><PickArea count={data.length} line={line} onPick={onPick && ((i) => { const id = idOf(data[i]); if (id) onPick(id); })}><ResponsiveContainer width="100%" height={height}>{line
      ? <LineChart data={data} margin={margin}>{common}{on && <ReferenceLine x={on.name} stroke="var(--nos-accent)" strokeWidth={2} />}{series.map(([k, name, c]) => <Line {...FX_SERIES} key={k} dataKey={k} name={name} stroke={c} strokeWidth={2} dot={false} connectNulls />)}</LineChart>
      : <BarChart data={data} margin={margin}>{common}{series.map(([k, name, c]) => <Bar {...FX_BAR} key={k} dataKey={k} name={name} fill={c} stackId={stack ? 's' : undefined} maxBarSize={40}>{on && data.map((d) => <Cell key={idOf(d)} fillOpacity={d === on ? 1 : 0.25} />)}</Bar>)}</BarChart>}</ResponsiveContainer></PickArea></Card>
  );
}
/** Adds rows up by a name, biggest first. */
export function sumBy<T>(rows: T[], name: (r: T) => string | null, values: Record<string, (r: T) => number>, top = 10) {
  const m = new Map<string, any>(), keys = Object.keys(values);
  for (const r of rows) { const k = name(r); if (!k) continue; const g = m.get(k) || { name: k, ...Object.fromEntries(keys.map((x) => [x, 0])) }; for (const x of keys) g[x] += values[x](r); m.set(k, g); }
  return [...m.values()].sort((a, b) => b[keys[0]] - a[keys[0]]).slice(0, top);
}
