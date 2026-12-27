'use client';
import React from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtNum } from '../../lib/format';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { Card } from './index';
import { PickArea } from './PickArea';

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
type Series = [key: string, name: string, colour: string];
/** Columns by day, hour or name; `line` for a rate over the days. With `onPick` a click on a column filters the page and the others turn pale. */
export function ColumnChart({ title, rows, x, name = (v) => v, bars, unit = '', limit, line, height = 210, picked = '', onPick }: {
  title: string; rows: object[]; x: string; name?: (v: string) => string; bars: Series[]; /** after the figure: "%" or " kg" */ unit?: string; /** a red line that should not be passed */ limit?: number; line?: boolean; height?: number; picked?: string; onPick?: (id: string) => void;
}) {
  const idOf = (r: object) => String((r as Record<string, unknown>)[x] ?? ''), on = rows.some((r) => idOf(r) === picked) ? picked : '', many = !line && rows.length > 5 && rows.some((r) => name(idOf(r)).length > 7);
  const shared = { data: rows, margin: { top: 8, right: 10, left: -6, bottom: 0 } };
  const parts = <><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey={x} tickFormatter={(v) => { const t = name(String(v)); return t.length > (many ? 11 : 13) ? `${t.slice(0, many ? 10 : 12)}…` : t; }} tick={axis} tickLine={false} axisLine={false} angle={many ? -30 : 0} textAnchor={many ? 'end' : 'middle'} height={many ? 56 : 30} interval={many && rows.length < 16 ? 0 : 'preserveStartEnd'} />
    <YAxis tick={axis} tickFormatter={(v) => fmtNum(Number(v))} tickLine={false} axisLine={false} domain={limit === undefined ? undefined : [0, (max: number) => Math.ceil(Math.max(max, limit) * 1.1)]} /><Tooltip labelFormatter={(v) => name(String(v))} formatter={(v) => `${fmtNum(Number(v), unit === '%' ? 1 : 0)}${unit}`} />
    {bars.length > 1 && <Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />}{limit !== undefined && <ReferenceLine y={limit} stroke="#dc2626" strokeDasharray="4 4" />}</>;
  return <Card title={title}><PickArea count={rows.length} line={line} onPick={onPick && ((i) => { const id = idOf(rows[i]); if (id) onPick(id); })}><ResponsiveContainer width="100%" height={height}>{line
    ? <LineChart {...shared}>{parts}{on && <ReferenceLine x={on} stroke="var(--nos-accent)" strokeWidth={2} />}{bars.map(([k, n, c]) => <Line {...FX_SERIES} key={k} dataKey={k} name={n} stroke={c} strokeWidth={2} dot={{ r: 3 }} connectNulls />)}</LineChart>
    : <BarChart {...shared}>{parts}{bars.map(([k, n, c]) => <Bar {...FX_BAR} key={k} dataKey={k} name={n} fill={c} maxBarSize={28}>{rows.map((r) => <Cell key={idOf(r)} fillOpacity={on && idOf(r) !== on ? 0.25 : 1} />)}</Bar>)}</BarChart>}</ResponsiveContainer></PickArea></Card>;
}
