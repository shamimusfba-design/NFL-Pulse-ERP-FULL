'use client';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { Quick, statusQuick } from '../../lib/quick';
import { byDay, byFloor, Change, counted, group, IeData, join, Joined, newJobs, showPct, Slice, Stop, ToDo, toDo, topReasons, toneOf, totals } from '../../lib/ie';
import { choices, filterQuality, isFiltered, NO_FILTER, QualityFilter, startFilter, inFactory } from '../../lib/quality';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Text, Tone, Tools } from '../fabric/kit';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Card, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast, FilterRow } from '../ui';
import FloorBoard from './FloorBoard';
import { ChangePanel, CopyPanel, DayPanel, ExcelPanel, RowPanel, SettingsPanel, StopPanel } from './FloorPanels';
import '../quality/quality.css';
import './ie.css';

export type FloorTab = 'lines' | 'plan' | 'days' | 'stops' | 'changes';
type Period = 'tomorrow' | 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['tomorrow', 'Tomorrow'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
const COLOR: Record<string, Tone> = { done: 'green', mid: 'amber', due: 'red', '': 'blue' }, INK = { done: 'done', mid: 'mid', due: 'balance', '': 'ink' } as const;
const PLAN: StatusMap = { PLANNED: ['Planned', 'green'], PEOPLE: ['No target', 'amber'], NONE: ['Not planned', null] };
const CHANGE: StatusMap = { OPEN: ['To enter', 'amber'], OK: ['In time', 'green'], OVER: ['Over', 'red'], PLAIN: ['Entered', 'blue'], VOID: ['Cancelled', null] };
type Panel = { kind: 'day'; line: string } | { kind: 'copy' } | { kind: 'stop'; line?: string } | { kind: 'change'; start?: { date: string; line: string; styleId: string; before: string } } | { kind: 'row'; of: 'stops' | 'changes'; row: Joined<Stop> | Joined<Change> } | { kind: 'excel' } | { kind: 'settings' };
const Reached = ({ v }: { v: number | null }) => <b style={{ color: `var(--nos-${INK[toneOf(v)]})` }}>{showPct(v)}</b>;
const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' }, jobText = (r: { jobNo: string; buyer: string }) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '');

export default function IeWorkspace({ tab = 'lines' }: { tab?: FloorTab }) { return <Shell title="Lines &amp; Targets"><ToastProvider><Workspace start={tab} /></ToastProvider></Shell>; }

function Workspace({ start }: { start: FloorTab }) {
  const { show: toast } = useToast();
  const [data, setData] = useState<IeData | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<FloorTab>(start), [roles, setRoles] = useState<string[]>([]), [panel, setPanel] = useState<Panel | null>(null);
  const [period, setPeriod] = useState<Period>(start === 'days' || start === 'stops' || start === 'changes' ? 'month' : 'today'), [dates, setDates] = useState({ from: todayDhaka(-6), to: todayDhaka() }), [filter, setFilter] = useState<QualityFilter>(startFilter);

  const asked = useRef(0);
  const [from, to] = period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'tomorrow' ? [todayDhaka(1), todayDhaka(1)] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    try {
      const d = await api(`/ie-floor?from=${from}&to=${to}`);
      if (!Array.isArray(d?.days)) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData(d); setError(''); }
    } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [from, to]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { api('/auth/me').then((u) => setRoles((u?.user?.roles || []).map(String))).catch(() => {}); }, []);
  const can = (...r: string[]) => roles.includes('ADMIN') || r.some((x) => roles.includes(x)), ie = can('IE'), floor = can('IE', 'SEWING');

  const days = useMemo(() => (data ? join(data.days, data.jobs) : []), [data]), stops = useMemo(() => (data ? join(data.stops, data.jobs) : []), [data]), changes = useMemo(() => (data ? join(data.changes, data.jobs) : []), [data]);
  const todo = useMemo(() => (data ? toDo(days, data.people, data.changes) : []), [data, days]);
  const rows = useMemo(() => filterQuality(days, filter), [days, filter]), onBoard = useMemo(() => filterQuality(days, filter, 'line'), [days, filter]), shownStops = useMemo(() => filterQuality(stops, filter), [stops, filter]), boardStops = useMemo(() => filterQuality(stops, filter, 'line'), [stops, filter]);
  const done = useCallback((text: string, keepOpen?: boolean) => { toast(text); if (!keepOpen) setPanel(null); load(); }, [toast, load]);

  const pool = useMemo(() => [...days, ...stops, ...changes], [days, stops, changes]), names = useMemo(() => new Map(data?.lines.map((l) => [l.key, l.line])), [data]);
  // On the plan every line can be chosen, also one without a job yet.
  const places = useMemo(() => [...pool, ...(tab === 'plan' && data ? data.lines.map((l) => ({ floor: l.floor, lineId: l.key, lineName: l.line })) : [])], [pool, tab, data]);
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'floor' | 'line', label: string, all: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{all}</option>{choices(key === 'floor' || key === 'line' ? places : pool, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <><PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step="sewing" pool={pool} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines', (v) => names.get(v) || v)}</>;
  const periodText = from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`;
  const openTodo = (t: ToDo) => {
    if (t.kind === 'SMV') { window.location.href = `/modules/ie-bulletin?job=${encodeURIComponent(data!.jobs[t.styleId!]?.jobNo || '')}`; return; }
    if (t.kind === 'CHANGE') { if (floor) setPanel({ kind: 'change', start: { date: t.date, line: t.key, styleId: t.styleId!, before: t.text.split(' to ')[0] } }); return; }
    setPeriod('dates'); setDates({ from: t.date, to: t.date }); setTab('plan'); setFilter({ ...NO_FILTER, factory: filter.factory, line: t.key });
  };
  // The line panel works on one day: the last day of the period.
  const openLine = floor ? (line: string) => setPanel({ kind: 'day', line }) : undefined, planned = new Set([...(data?.plans || []), ...(data?.people || [])].filter((p) => p.date === to).map((p) => p.key));

  return (
    <div className="fl-page">
      <Tools>
        {floor && <><Button variant="primary" onClick={() => setPanel({ kind: 'day', line: filter.line })}>+ People and target</Button><Button onClick={() => setPanel({ kind: 'change' })}>+ Changeover</Button></>}
        {can('IE', 'SEWING', 'MAINTENANCE') && <Button onClick={() => setPanel({ kind: 'stop', line: filter.line })}>+ Stoppage</Button>}{ie && <Button onClick={() => setPanel({ kind: 'excel' })}>Excel</Button>}
        <span className="spacer" />
        <Tabs<FloorTab> value={tab} onChange={setTab} items={[['lines', 'Lines'], ['plan', 'Day plan'], ['days', 'Report'], ['stops', 'Stoppages'], ['changes', 'Changeovers', todo.filter((t) => t.kind === 'CHANGE').length]]} />
        {can('IE', 'MANAGEMENT') && data && <Button variant="quiet" onClick={() => setPanel({ kind: 'settings' })}>Settings</Button>}
      </Tools>
      <FilterRow>
        <Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka(31)} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </FilterRow>
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'lines' && <FloorBoard rows={onBoard} stops={boardStops} plans={data.plans} todo={todo} period={periodText} filter={filter} setFilter={setFilter} filters={filters} onLine={openLine} onTodo={openTodo} />}
        {tab === 'plan' && <DayPlan data={data} rows={days} date={to} filter={filter} onOpen={openLine} copy={ie && data.lines.some((l) => !planned.has(l.key)) ? () => setPanel({ kind: 'copy' }) : undefined} />}
        {tab === 'days' && <Report rows={rows} />}
        {tab === 'stops' && <Stops rows={shownStops} days={rows} onOpen={(row) => setPanel({ kind: 'row', of: 'stops', row })} />}
        {tab === 'changes' && <Changes rows={filterQuality(changes, filter)} open={filterQuality(newJobs(days), filter).filter((n) => todo.some((t) => t.kind === 'CHANGE' && t.date === n.date && t.key === n.key && t.styleId === n.styleId))} onOpen={(row) => setPanel({ kind: 'row', of: 'changes', row })} onEnter={floor ? (r) => setPanel({ kind: 'change', start: { date: r.date, line: r.key, styleId: r.styleId!, before: r.before } }) : undefined} />}
      </>}
      {data && panel && (panel.kind === 'day' ? <DayPanel key={panel.line} data={data} line={panel.line} date={to} canPlan={ie} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'copy' ? <CopyPanel to={to} lines={data.lines.filter((l) => !planned.has(l.key) && (!filter.floor || l.floor === filter.floor) && (!filter.line || l.key === filter.line)).map((l) => l.key)} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'stop' ? <StopPanel data={data} start={panel} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'change' ? <ChangePanel data={data} start={panel.start} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'row' ? <RowPanel row={panel.row} kind={panel.of} canVoid={ie} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'excel' ? <ExcelPanel onClose={() => setPanel(null)} onDone={done} />
        : <SettingsPanel setting={data.setting} rules={data.rules} canCount={can('MANAGEMENT')} onClose={() => setPanel(null)} onDone={done} />)}
    </div>
  );
}

type PlanLine = { key: string; line: string; floor: string; lineId: string; lineName: string; state: 'PLANNED' | 'PEOPLE' | 'NONE'; jobs: string; buyer: string; people: number | null; planned: IeData['plans']; slices: Joined<Slice>[] };
/** Every line of the factory on one day, also the ones that have no plan yet. */
function DayPlan({ data, rows, date, filter, onOpen, copy }: { data: IeData; rows: Joined<Slice>[]; date: string; filter: QualityFilter; onOpen?: (line: string) => void; copy?: () => void }) {
  const list = useMemo(() => {
    const jobFilter = filter.month || filter.week || filter.ta || filter.mr || filter.buyer, slices = group(rows.filter((r) => r.date === date), (r) => r.key), plans = group(data.plans.filter((p) => p.date === date), (p) => p.key), people = new Map(data.people.filter((p) => p.date === date).map((p) => [p.key, p.counted]));
    return data.lines.flatMap((l): PlanLine[] => {
      const planned = plans.get(l.key) || [], own = slices.get(l.key) || [], ids = [...new Set([...planned.map((p) => p.styleId || ''), ...own.map((s) => s.styleId || '')])].filter((id) => data.jobs[id]), jobs = ids.map((id) => data.jobs[id]);
      const row = { ...l, lineId: l.key, lineName: l.line, state: planned.length ? 'PLANNED' : people.has(l.key) ? 'PEOPLE' : 'NONE', jobs: jobs.map((j) => displayJobNo(j.jobNo, j.buyer)).join(', '), buyer: [...new Set(jobs.map((j) => j.buyer))].join(', '), people: people.get(l.key) ?? null, planned, slices: own } as PlanLine;
      const place = filterQuality([row], { ...NO_FILTER, factory: filter.factory, floor: filter.floor, line: filter.line }).length, q = filter.q.toLowerCase();
      return place && (!q || `${row.line} ${row.jobs}`.toLowerCase().includes(q)) && (!jobFilter || filterQuality(own, { ...filter, q: '' }).length) ? [row] : [];
    });
  }, [data, rows, date, filter]);
  const add = (f: (r: PlanLine) => number) => list.reduce((s, r) => s + f(r), 0), target = (r: PlanLine) => r.planned.reduce((s, p) => s + p.target, 0), eff = (r: PlanLine) => totals(r.slices);
  const columns: GridColumn<PlanLine>[] = [
    { key: 'state', header: 'Plan', width: 110, value: (r) => statusText(PLAN, r.state), render: (r) => <Status map={PLAN} value={r.state} /> }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer }, { key: 'jobs', header: 'Job', width: 170, value: (r) => r.jobs },
    { key: 'people', header: 'People', width: 90, numeric: true, total: true, value: (r) => r.people ?? '' }, { key: 'smv', header: 'SMV', width: 90, align: 'right', value: (r) => r.planned.map((p) => p.smv).join(' / ') }, { key: 'eff', header: 'Plan eff %', width: 105, align: 'right', value: (r) => r.planned.map((p) => p.efficiency).join(' / ') }, { key: 'hours', header: 'Hours', width: 85, align: 'right', value: (r) => r.planned.map((p) => p.hours).join(' / ') },
    { key: 'hour', header: 'Per hour', width: 95, align: 'right', value: (r) => r.planned.map((p) => p.perHour).join(' / ') }, { key: 'target', header: 'Target', width: 95, numeric: true, total: true, value: (r) => target(r) || '' }, { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (r) => eff(r).output || '' },
    { key: 'reached', header: 'Reached', width: 95, align: 'right', value: (r) => (eff(r).achievement === null ? '' : showPct(eff(r).achievement)), render: (r) => (eff(r).achievement === null ? '' : <Reached v={eff(r).achievement} />) }, { key: 'by', header: 'Given by', width: 130, value: (r) => r.planned[0]?.by || '' },
  ];
  const reached = (r: PlanLine) => eff(r).achievement, quick: Quick<PlanLine>[] = [...statusQuick<PlanLine>(PLAN, (r) => r.state, ['NONE', 'PEOPLE']), { key: 'low', label: `Under ${LIMIT.lineAmber}% of the target`, tone: 'red', test: (r) => reached(r) !== null && reached(r)! < LIMIT.lineAmber }, { key: 'made', label: 'Target reached', tone: 'green', test: (r) => (reached(r) ?? 0) >= LIMIT.lineGreen }];
  return <>
    <Kpis items={[{ label: `Lines planned, ${fmtDate(date)}`, value: list.filter((r) => r.state === 'PLANNED').length, unit: `of ${list.length}`, tone: 'green' }, { label: 'Not planned', value: list.filter((r) => r.state === 'NONE').length, tone: 'red' }, { label: 'People', value: add((r) => r.people || 0), tone: 'blue' }, { label: 'Target', value: add(target), unit: 'pcs', tone: 'blue' }, { label: 'Output', value: add((r) => eff(r).output), unit: 'pcs', tone: 'green' }]} />
    <DataGrid storageKey="ie-day-plan" exportName={`line-plan-${date}`} rows={list} columns={columns} rowKey={(r) => r.key} emptyText="No line found" quick={quick} onRowClick={onOpen ? (r) => onOpen(r.key) : undefined} toolbarLeft={copy && <Button size="sm" onClick={copy}>Copy an earlier day</Button>} />
  </>;
}

/** One row per line, day and job. Totals on top are sums divided once. */
function Report({ rows }: { rows: Joined<Slice>[] }) {
  const t = totals(rows), days = byDay(rows), floors = byFloor(rows);
  const eff = (r: Slice) => (r.earned !== null && r.available ? (r.earned / r.available) * 100 : null), ach = (r: Slice) => (r.due ? Math.round((r.output / r.due) * 1000) / 10 : null);
  const columns: GridColumn<Joined<Slice>>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: jobText }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => r.smv ?? '' }, { key: 'people', header: 'People', width: 85, numeric: true, value: (r) => r.people ?? '' }, { key: 'due', header: 'Target due', width: 105, numeric: true, total: true, value: (r) => r.due || '' }, { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (r) => r.output },
    { key: 'ach', header: 'Reached', width: 95, align: 'right', value: (r) => (ach(r) === null ? '' : showPct(ach(r))), render: (r) => (ach(r) === null ? '' : <Reached v={ach(r)} />) }, { key: 'eff', header: 'Efficiency', width: 100, align: 'right', value: (r) => (eff(r) === null ? '' : showPct(eff(r))) },
    { key: 'earned', header: 'Earned min', width: 110, numeric: true, total: true, value: (r) => (r.earned === null ? '' : Math.round(r.earned)) }, { key: 'available', header: 'Available min', width: 120, numeric: true, total: true, value: (r) => (r.available === null ? '' : Math.round(r.available)) }, { key: 'ot', header: 'Overtime h', width: 105, numeric: true, total: true, value: (r) => (r.overtime ? Math.round(r.overtime / 60) : '') },
    ...[1, 4, 8].map((h): GridColumn<Joined<Slice>> => ({ key: `h${h}`, header: h === 1 ? 'Hour 1' : `To hour ${h}`, width: 100, numeric: true, hiddenByDefault: true, value: (r) => Object.entries(r.hours).reduce((s, [k, q]) => s + (Number(k) <= h ? q : 0), 0) || '' })),
    { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: true, value: (r) => r.merchandiser || '' }, { key: 'source', header: 'Source', width: 90, hiddenByDefault: true, value: (r) => (r.source === 'MIS' ? 'MIS sheet' : 'Hourly') },
  ];
  const quick: Quick<Joined<Slice>>[] = [{ key: 'low', label: `Under ${LIMIT.lineAmber}% of the target`, tone: 'red', test: (r) => ach(r) !== null && ach(r)! < LIMIT.lineAmber }, { key: 'made', label: 'Target reached', tone: 'green', test: (r) => (ach(r) ?? 0) >= LIMIT.lineGreen }, { key: 'smv', label: 'No SMV', tone: 'amber', test: (r) => !r.smv }];
  return <>
    <Kpis items={[{ label: 'Efficiency', value: showPct(t.efficiency), tone: 'blue' }, { label: 'Target reached', value: showPct(t.achievement), tone: COLOR[toneOf(t.achievement)] }, { label: 'Output', value: t.output, unit: 'pcs', tone: 'green' }, { label: 'Average SMV', value: t.smv ?? '—', tone: 'blue' }, { label: 'People a day', value: t.people, tone: 'blue' }, { label: 'Overtime', value: t.overtime, unit: 'people hours', tone: 'amber' }]} />
    {rows.length > 0 && <div className="ie-charts">
      <Card title="Efficiency and target by day (%)"><ResponsiveContainer width="100%" height={200}><LineChart data={days} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="date" tickFormatter={(d) => fmtDay(d)} tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, (m: number) => Math.max(100, Math.ceil(m / 10) * 10)]} /><Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => `${v}%`} /><Line {...FX_SERIES} dataKey="efficiency" name="Efficiency" stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} connectNulls /><Line {...FX_SERIES} dataKey="achievement" name="Target reached" stroke="#16a34a" strokeWidth={2} dot={{ r: 3 }} connectNulls /></LineChart></ResponsiveContainer></Card>
      <Card title="Efficiency by floor (%)"><ResponsiveContainer width="100%" height={200}><BarChart data={floors} margin={{ top: 18, right: 12, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="floor" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, 100]} /><Tooltip formatter={(v) => `${v}%`} /><Bar {...FX_BAR} dataKey="efficiency" name="Efficiency" fill="#2563eb" maxBarSize={48} label={{ position: 'top', fontSize: 11, fill: 'var(--nos-ink-2)' }} /></BarChart></ResponsiveContainer></Card>
    </div>}
    <DataGrid storageKey="ie-line-report" exportName="line-efficiency" rows={rows} columns={columns} rowKey={(r) => `${r.date}|${r.key}|${r.styleId || r.jobText}`} emptyText="No line output in this period" quick={quick} />
  </>;
}

function Stops({ rows, days, onOpen }: { rows: Joined<Stop>[]; days: Slice[]; onOpen: (r: Joined<Stop>) => void }) {
  const live = counted(rows), lost = live.reduce((s, r) => s + r.lost, 0), t = totals(days), top = topReasons(rows).slice(0, 8), worst = [...group(live, (r) => r.key)].map(([, l]) => ({ line: l[0].line, lost: l.reduce((s, r) => s + r.lost, 0) })).sort((a, b) => b.lost - a.lost)[0];
  const byDate = [...group(live, (r) => r.date)].sort((a, b) => a[0].localeCompare(b[0])).map(([date, l]) => ({ date, lost: Math.round(l.reduce((s, r) => s + r.lost, 0)) }));
  const columns: GridColumn<Joined<Stop>>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: jobText }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'hour', header: 'Hour', width: 70, align: 'right', value: (r) => r.hour ?? '' }, { key: 'type', header: 'Reason', width: 170, value: (r) => r.type },
    { key: 'minutes', header: 'Stopped min', width: 115, numeric: true, value: (r) => r.minutes ?? '' }, { key: 'people', header: 'People', width: 85, numeric: true, value: (r) => r.people ?? '' }, { key: 'lost', header: 'Lost min', width: 100, numeric: true, value: (r) => r.lost }, { key: 'machine', header: 'Machine', width: 150, value: (r) => r.machine || '' }, { key: 'responsible', header: 'Responsible', width: 130, value: (r) => r.responsible || '' }, { key: 'remarks', header: 'Remarks', width: 180, value: (r) => r.remarks || '' },
    { key: 'state', header: 'Counts', width: 120, value: (r) => (r.voidedAt ? 'Cancelled' : r.detail ? 'Machine detail' : 'Yes') }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.by || '' },
  ];
  return <>
    <Kpis items={[{ label: 'Lost', value: lost, unit: 'minutes', tone: 'red' }, { label: 'Of the available minutes', value: t.available ? showPct((lost / t.available) * 100) : '—', tone: 'amber' }, { label: 'Pieces not sewn', value: t.smv ? Math.round((lost * ((t.efficiency || 0) / 100)) / t.smv) : '—', unit: 'pcs', tone: 'amber' }, { label: 'Main reason', value: top[0]?.name || '—', tone: 'blue' }, { label: 'Line with the most', value: worst?.line || '—', unit: worst && `${fmtNum(worst.lost)} min`, tone: 'blue' }]} />
    {live.length > 0 && <div className="ie-charts">
      <Card title="Lost minutes by reason"><ResponsiveContainer width="100%" height={210}><BarChart data={top} layout="vertical" margin={{ top: 0, right: 52, left: 26, bottom: 0 }}><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} /><Tooltip /><Bar {...FX_BAR} dataKey="lost" name="Lost minutes" fill="#dc2626" maxBarSize={18} label={{ position: 'right', fontSize: 11, fill: 'var(--nos-ink-2)' }} /></BarChart></ResponsiveContainer></Card>
      <Card title="Lost minutes by day"><ResponsiveContainer width="100%" height={210}><BarChart data={byDate} margin={{ top: 8, right: 12, left: -4, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="date" tickFormatter={(d) => fmtDay(d)} tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} /><Tooltip labelFormatter={(d) => fmtDate(String(d))} /><Bar {...FX_BAR} dataKey="lost" name="Lost minutes" fill="#d97706" maxBarSize={30} /></BarChart></ResponsiveContainer></Card>
    </div>}
    <DataGrid storageKey="ie-stoppages" exportName="stoppages" rows={rows} columns={columns} rowKey={(r) => r.id} emptyText="No stoppage in this period" onRowClick={onOpen} />
  </>;
}

type NewJob = ReturnType<typeof newJobs>[number];
type ChangeLine = { id: string; state: string; row?: Joined<Change>; open?: NewJob };
function Changes({ rows, open, onOpen, onEnter }: { rows: Joined<Change>[]; open: NewJob[]; onOpen: (r: Joined<Change>) => void; onEnter?: (r: NewJob) => void }) {
  const live = rows.filter((r) => !r.voidedAt && r.actual > 0), rated = live.filter((r) => r.standard), over = rated.filter((r) => r.actual > r.standard!), avg = live.length ? Math.round(live.reduce((s, r) => s + r.actual, 0) / live.length) : null;
  const list: ChangeLine[] = [...open.map((o) => ({ id: `${o.date}|${o.key}|${o.styleId}`, state: 'OPEN', open: o })), ...rows.map((r) => ({ id: r.id, state: r.voidedAt ? 'VOID' : !r.standard ? 'PLAIN' : r.actual > r.standard ? 'OVER' : 'OK', row: r }))];
  const any = (x: ChangeLine) => (x.row || x.open)!;
  const columns: GridColumn<ChangeLine>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => any(r).buyer }, { key: 'job', header: 'New job', width: 110, value: (r) => jobText(any(r)) }, { key: 'state', header: 'Status', width: 100, value: (r) => statusText(CHANGE, r.state), render: (r) => <Status map={CHANGE} value={r.state} /> }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(any(r).date) },
    { key: 'line', header: 'Line', width: 75, value: (r) => any(r).line }, { key: 'floor', header: 'Floor', width: 130, value: (r) => any(r).floor }, { key: 'before', header: 'Job before', width: 120, value: (r) => r.row?.previousJob || r.open?.before || '' }, { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => any(r).smv || '' },
    { key: 'standard', header: 'Standard min', width: 115, numeric: true, value: (r) => r.row?.standard ?? '' }, { key: 'actual', header: 'Actual min', width: 105, numeric: true, value: (r) => r.row?.actual ?? '' }, { key: 'over', header: 'Over by', width: 90, numeric: true, value: (r) => (r.state === 'OVER' ? r.row!.actual - r.row!.standard! : '') }, { key: 'reason', header: 'Reason', width: 190, value: (r) => r.row?.reason || '' }, { key: 'responsible', header: 'Responsible', width: 130, value: (r) => r.row?.responsible || '' },
  ];
  return <>
    <Kpis items={[{ label: 'To enter', value: open.length, tone: open.length ? 'amber' : 'green' }, { label: 'Changeovers', value: live.length, tone: 'blue' }, { label: 'Average time', value: avg ?? '—', unit: 'min', tone: 'blue' }, { label: 'Within the standard', value: rated.length ? showPct(((rated.length - over.length) / rated.length) * 100) : '—', tone: over.length ? 'amber' : 'green' }, { label: 'Over the standard', value: over.reduce((s, r) => s + r.actual - r.standard!, 0), unit: 'min', tone: 'red' }]} />
    <DataGrid storageKey="ie-changeovers" exportName="changeovers" rows={list} columns={columns} rowKey={(r) => r.id} emptyText="No changeover in this period" quick={statusQuick<ChangeLine>(CHANGE, (r) => r.state, ['OPEN', 'OVER', 'OK'])} onRowClick={(r) => (r.row ? onOpen(r.row) : onEnter?.(r.open!))} />
  </>;
}
