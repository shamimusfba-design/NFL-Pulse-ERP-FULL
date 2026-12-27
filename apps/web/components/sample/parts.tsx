'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buyerName } from '../../lib/buyer';
import { api } from '../../lib/api';
import { isFiltered, NO_FILTER, QualityFilter, startFilter } from '../../lib/quality';
import { cutLines, cutStyles, linePool, Need, NEED, needs, NEEDS, stylePool } from '../../lib/sample-room';
import { PickList } from '../fabric/kit';
import { Button, FilterSelect } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import type { SampleRow } from './sample';
import type { ScheduleRow } from './schedule';

const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const WEEK: [string, string] = ['Due week', 'All due weeks'];
export const HINT = 'Style, colour or buyer';

/** The factory's sheet writes the line in place of the buyer ("ONL-JRSY Kids"): the buyer is ONLY and the line is shown as the brand. */
const oneBuyer = (r: ScheduleRow): ScheduleRow => { const buyer = buyerName(r.buyer); return { ...r, buyer, brand: r.brand || (r.buyer.toLowerCase() === buyer.toLowerCase() ? null : r.buyer) }; };
type Schedule = { month: string | null; months: { month: string; lines: number }[]; can: boolean; rows: ScheduleRow[] };
/** The schedule of one month, or all that is still open. It is asked again every two minutes; a slow answer for an older choice is dropped. */
export function useSchedule() {
  const [month, setMonth] = useState('open'), [data, setData] = useState<Schedule | null>(null), [error, setError] = useState(''), asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current;
    try { const d = await api(`/merch/sample-schedule?month=${month}`); if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData({ ...d, rows: d.rows.map(oneBuyer) }); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message || 'The ERP server is not connected'); }
  }, [month]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  return { data, error, load, month, setMonth, label: month === 'open' ? 'All open' : monthName(month), pick: <PickList aria-label="Month" value={month} onText={setMonth} options={[['open', 'All open'], ...(data?.months || []).map((m) => [m.month, monthName(m.month)] as [string, string])]} /> };
}

/** The filters of the schedule and its board: search, due week, merchandiser, buyer, status and what a sample needs. */
export function useLineFilter(rows: ScheduleRow[], today: string) {
  const [filter, set] = useState<QualityFilter>(startFilter), [need, setNeed] = useState<Need | ''>('');
  const setFilter = (f: QualityFilter) => { set(f); if (f === NO_FILTER) setNeed(''); };
  const part = useMemo(() => (need ? rows.filter((r) => needs(r, need, today)) : rows), [rows, need, today]), shown = useMemo(() => cutLines(part, filter), [part, filter]), pool = useMemo(() => linePool(part), [part]);
  const has = useMemo(() => { const l = cutLines(rows, filter); return NEEDS.filter((n) => n === need || l.some((r) => needs(r, n, today))); }, [rows, filter, need, today]);
  const selects = <><Selects pool={pool} filter={filter} setFilter={setFilter} week={WEEK} extra={[['line', 'Status', 'All statuses']]} /><FilterSelect aria-label="What it needs" value={need} onChange={(e) => setNeed(e.target.value as Need | '')}><option value="">Everything</option>{has.map((n) => <option key={n} value={n}>{NEED[n]}</option>)}</FilterSelect></>;
  return { filter, setFilter, shown, /** the lines before the search and the lists, for a chart that shows its own parts */ part, bar: <FilterBar filter={filter} setFilter={setFilter} hint={HINT} after={need && !isFiltered(filter) ? <Button size="sm" variant="quiet" onClick={() => setNeed('')}>Clear</Button> : null}>{selects}</FilterBar> };
}

export function useStyleFilter(rows: SampleRow[]) {
  const [filter, setFilter] = useState<QualityFilter>(startFilter), shown = useMemo(() => cutStyles(rows, filter), [rows, filter]), pool = useMemo(() => stylePool(rows), [rows]);
  return { filter, shown, bar: <FilterBar filter={filter} setFilter={setFilter} hint="Style, job or buyer"><Selects pool={pool} filter={filter} setFilter={setFilter} week={WEEK} extra={[]} /></FilterBar> };
}
