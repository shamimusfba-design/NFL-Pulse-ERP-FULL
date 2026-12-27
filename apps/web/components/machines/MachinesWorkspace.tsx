'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { toggle } from '../../lib/cross-filter';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { Quick, statusQuick } from '../../lib/quick';
import { addDays, Breakdown, breakReport, By, Change, changes, cutMachines, isOpen, MachineData, minutes, moveText, placeOf, Report, since, spent, stateOf, totals, TypeRow, typeRows, typeTone, waited } from '../../lib/machines';
import { monthName } from '../../lib/merch';
import { choices, QualityFilter, startFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import '../management/management.css';
import '../merch/merch.css';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, BarItem, BarKey, BarList, Button, Card, DataGrid, FactorySelect, FilterSelect, SkeletonTable, ToastProvider, useToast } from '../ui';
import { FilterBar } from '../yarnknit/shared';
import { ImportPanel, RepairPanel, ReportPanel, stamp, TypePanel } from './MachinePanels';
import './machines.css';

const HINT = 'Machine, line, job or mechanic';
type Tab = 'repairs' | 'types' | 'moves' | 'report';
type Open = { kind: 'break'; row: Breakdown } | { kind: 'type'; row: TypeRow | null } | { kind: 'new' | 'import' };
const STATE: StatusMap = { WAITING: ['Waiting', 'red'], REPAIR: ['In repair', 'amber'], FIXED: ['Repaired', 'green'], CANCELLED: ['Cancelled', null] }, TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const;

export default function MachinesWorkspace() { return <Shell title="Machine Engineering"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), [data, setData] = useState<MachineData | null>(null), [now, setNow] = useState(() => Date.now()), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('repairs'), [open, setOpen] = useState<Open | null>(null), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const load = useCallback(async () => { try { const x = await api('/maintenance/board'); if (!Array.isArray(x?.types)) throw new Error('The ERP server is not connected'); setData(x); setNow(Date.now()); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);
  const all = useMemo(() => (data ? typeRows(data, today) : []), [data, today]), shown = useMemo(() => (data ? cutMachines(data, all, filter) : { types: [], plans: [], breakdowns: [] }), [data, all, filter]), moves = useMemo(() => changes(data?.plans || [], today).filter((m) => shown.plans.some((p) => p.styleId === m.id)), [data, shown, today]);
  const pool = useMemo(() => [...all.map((t) => ({ buyer: t.factory, lineId: t.name, lineName: t.name })), ...(data?.plans || []).flatMap((p) => p.machines.map((m) => { const name = all.find((t) => t.row === `${p.factory}|${m.key}`)?.name; return { buyer: p.factory, floor: p.floor, lineId: name, lineName: name }; })), ...(data?.breakdowns || []).map((b) => ({ buyer: b.factory, floor: b.floor, lineId: b.type, lineName: b.type }))], [all, data]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const plain = { ...filter, q: '' }, select = (key: 'buyer' | 'floor' | 'line', label: string, any: string) => { const l = choices(pool, plain, key); return l.length < 2 && !filter[key] ? null : <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{l.map((v) => <option key={v}>{v}</option>)}</FilterSelect>; };
  const selects = <><FactorySelect value={filter.buyer} onPick={(buyer) => setFilter({ ...filter, buyer, floor: '' })} />{select('floor', 'Floor', 'All floors')}{select('line', 'Machine type', 'All machines')}</>, close = () => setOpen(null), done = (t: string) => { show(t); close(); load(); }, p = { data, onClose: close, onDone: done };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools>
        {data.can.report && <Button variant="primary" disabled={!data.types.length} onClick={() => setOpen({ kind: 'new' })}>+ Machine broken</Button>}
        {data.can.edit && <><Button onClick={() => setOpen({ kind: 'type', row: null })}>+ Machine type</Button><Button onClick={() => setOpen({ kind: 'import' })}>Import Excel</Button></>}
        <span className="spacer" /><Tabs value={tab} onChange={setTab} items={[['repairs', 'Breakdowns', data.breakdowns.filter(isOpen).length], ['types', 'Machines'], ['moves', 'To move', changes(data.plans, today).length], ['report', 'Report']]} />
      </Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
      {(tab === 'repairs' || tab === 'types') && <Figures data={data} all={all} types={shown.types} breakdowns={shown.breakdowns} untyped={sum(shown.plans.filter((x) => x.start <= today && x.finish >= today), (x) => x.untyped)} today={today} now={now} filter={filter} setFilter={setFilter} />}
      {tab === 'repairs' && <Repairs rows={shown.breakdowns} now={now} onOpen={(row) => setOpen({ kind: 'break', row })} />}
      {tab === 'types' && <Types rows={shown.types} onOpen={(row) => setOpen({ kind: 'type', row })} />}
      {tab === 'moves' && <Moves rows={moves} />}
      {tab === 'report' && <ReportTab rows={shown.breakdowns} today={today} />}
      {open?.kind === 'new' && <ReportPanel {...p} />}
      {open?.kind === 'import' && <ImportPanel {...p} />}
      {open?.kind === 'type' && <TypePanel key={open.row?.row || 'new'} {...p} row={open.row} />}
      {open?.kind === 'break' && <RepairPanel key={open.row.id} {...p} row={open.row} now={now} />}
    </div>
  );
}

/** Are there enough machines, and how long do the broken ones stop the lines. */
function Figures({ data, all, types, breakdowns, untyped, today, now, filter, setFilter }: { data: MachineData; all: TypeRow[]; types: TypeRow[]; breakdowns: Breakdown[]; /** machines of running jobs whose type is not written */ untyped: number; today: string; now: number; filter: QualityFilter; setFilter: (f: QualityFilter) => void }) {
  const fx = useFxScope(), n = (key: 'ready' | 'need' | 'short' | 'down' | 'total' | 'rent') => sum(types, (x) => x[key]), waiting = breakdowns.filter((b) => stateOf(b) === 'WAITING'), month = since(breakdowns, addDays(today, -29)), t = totals(month);
  const wants = cutMachines(data, all, { ...filter, line: '' }).types.filter((x) => x.peak > 0 || x.down > 0).sort((a, b) => b.most - a.most || b.peak - a.peak).slice(0, 7).map((x): BarItem => ({ id: x.name, name: types.length && new Set(all.map((y) => y.factory)).size > 1 ? `${x.name}, ${x.factory}` : x.name, parts: [[Math.max(0, x.peak - x.most), 'blue'], [x.most, 'red']], value: `${fmtNum(x.peak)} needed`, sub: x.most ? `${fmtNum(x.most)} short` : `${fmtNum(x.ready)} ready` }));
  const causes = breakReport(month, 'problem').sort((a, b) => b.stop - a.stop || b.count - a.count).slice(0, 7).map((r): BarItem => ({ id: '', name: r.id, parts: [[r.stop, 'red']], value: spent(r.stop), sub: `${fmtNum(r.count)} ${r.count === 1 ? 'time' : 'times'}` }));
  return <>
    <Kpis items={[{ label: 'Machines ready', value: n('ready'), unit: `of ${fmtNum(n('total') + n('rent'))}`, tone: 'green' }, { label: 'Short today', value: n('short'), unit: `of ${fmtNum(n('need'))} needed${untyped ? ` · ${fmtNum(untyped)} without type` : ''}`, tone: 'red' }, { label: 'Broken', value: n('down'), unit: waiting.length ? `${fmtNum(waiting.length)} waiting, longest ${spent(Math.max(...waiting.map((b) => waited(b, now))))}` : undefined, tone: 'red' }, { label: 'Repair time, 30 days', value: spent(t.repair), unit: t.wait === null ? undefined : `after ${spent(t.wait)} waiting`, tone: 'amber' }]} />
    <div className="mh-two" {...fx}>
      <Card title={`Machines needed in ${LIMIT.machineLook} days`} action={<BarKey items={[['blue', 'Ready'], ['red', 'Short']]} />}><BarList items={wants} picked={filter.line} empty="No machine in the line plan" onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
      <Card title="Line stopped by machine problem, 30 days"><BarList items={causes} empty="No breakdown in 30 days" /></Card>
    </div>
  </>;
}

function Repairs({ rows, now, onOpen }: { rows: Breakdown[]; now: number; onOpen: (b: Breakdown) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.reportedAt.localeCompare(a.reportedAt)), [rows]), time = (key: string, header: string, f: (b: Breakdown) => number | null) => ({ key, header, width: 105, numeric: true, value: f, render: (b: Breakdown) => { const v = f(b); return v === null ? '' : spent(v); } });
  const status = (...keys: string[]) => statusQuick<Breakdown>(STATE, stateOf, keys), quick: Quick<Breakdown>[] = [{ key: 'long', label: `Waiting over ${LIMIT.machineWait} min`, tone: 'red', test: (b) => stateOf(b) === 'WAITING' && waited(b, now) > LIMIT.machineWait }, ...status('WAITING', 'REPAIR', 'FIXED')];
  return <DataGrid storageKey="machine-breakdowns" exportName="machine-breakdowns" rows={list} rowKey={(b) => b.id} frozenColumns={1} emptyText="No breakdown here" quick={quick} onRowClick={onOpen} columns={[
    { key: 'type', header: 'Machine', width: 150, value: (b) => b.type }, { key: 'no', header: 'No.', width: 90, value: (b) => b.machineNo }, { key: 'state', header: 'Status', width: 110, value: (b) => statusText(STATE, stateOf(b)), render: (b) => <Status map={STATE} value={stateOf(b)} /> }, { key: 'floor', header: 'Floor', width: 130, value: (b) => b.floor }, { key: 'line', header: 'Line', width: 75, value: (b) => b.line }, { key: 'problem', header: 'Problem', width: 190, value: (b) => b.problem }, { key: 'at', header: 'Reported', width: 130, value: (b) => stamp(b.reportedAt) }, { key: 'by', header: 'Reported by', width: 130, value: (b) => b.reportedBy },
    time('wait', 'Waited', (b) => (b.cancelledAt ? null : waited(b, now))), { key: 'mechanic', header: 'Mechanic', width: 130, value: (b) => b.mechanic }, time('repair', 'Repair time', (b) => (b.fixedAt ? minutes(b.startedAt!, b.fixedAt) : null)), { key: 'fixed', header: 'Repaired', width: 130, value: (b) => stamp(b.fixedAt) }, { key: 'work', header: 'Work done', width: 200, value: (b) => b.work || b.cancelReason }, { key: 'parts', header: 'Parts', width: 140, value: (b) => b.parts }, time('stop', 'Line stopped', (b) => b.stopMinutes), { key: 'people', header: 'People', width: 80, numeric: true, value: (b) => b.people },
  ]} />;
}
const TYPE_QUICK: Quick<TypeRow>[] = [{ key: 'short', label: 'Short today', tone: 'red', test: (r) => r.listed && r.short > 0 }, { key: 'most', label: 'Short soon', tone: 'amber', test: (r) => r.listed && !r.short && r.most > 0 }, { key: 'down', label: 'With broken ones', tone: 'amber', test: (r) => r.down > 0 }, { key: 'idle', label: 'With free ones', tone: 'green', test: (r) => r.idle > 0 }, { key: 'list', label: 'Not in list', tone: null, test: (r) => !r.listed }];
function Types({ rows, onOpen }: { rows: TypeRow[]; onOpen: (t: TypeRow) => void }) {
  const n = (key: keyof TypeRow, header: string, width = 90) => ({ key: String(key), header, width, numeric: true, total: true, value: (r: TypeRow) => Number(r[key]) || 0, render: (r: TypeRow) => fmtNum(Number(r[key]) || 0) }), red = (key: 'short' | 'most', header: string, width: number) => ({ ...n(key, header, width), render: (r: TypeRow) => (r[key] ? <strong style={{ color: 'var(--nos-balance)' }}>{fmtNum(r[key])}</strong> : '') });
  return <DataGrid storageKey="machine-types" exportName="machines" rows={rows} rowKey={(r) => r.row} frozenColumns={1} emptyText="No machine here. Add the types or import the daily report" quick={TYPE_QUICK} onRowClick={onOpen} columns={[
    { key: 'name', header: 'Machine', width: 180, value: (r) => r.name }, { key: 'factory', header: 'Factory', width: 85, value: (r) => r.factory }, { key: 'state', header: 'Status', width: 130, value: (r) => (!r.listed ? 'Not in list' : r.short ? 'Short today' : r.most ? 'Short soon' : 'Sufficient'), render: (r) => <Badge tone={TONE[typeTone(r)]}>{!r.listed ? 'Not in list' : r.short ? 'Short today' : r.most ? 'Short soon' : 'Sufficient'}</Badge> },
    n('total', 'Own'), n('rent', 'Rented'), n('down', 'Broken'), n('ready', 'Ready'), n('need', 'Needed today', 115), n('idle', 'Free'), red('short', 'Short', 80), { key: 'peak', header: 'Peak requirement, 7 days', width: 195, numeric: true, value: (r) => r.peak }, { key: 'peakOn', header: 'On', width: 90, value: (r) => r.peakOn, render: (r) => fmtDate(r.peakOn) }, red('most', 'Short, 7 days', 115), { key: 'lines', header: 'Lines today', width: 200, value: (r) => r.lines.join(', ') }, { key: 'report', header: 'Last report', width: 105, value: (r) => r.reportOn, render: (r) => fmtDate(r.reportOn) }, { key: 'remarks', header: 'Remarks', width: 180, value: (r) => r.remarks },
  ]} />;
}
function Moves({ rows }: { rows: Change[] }) {
  return <DataGrid storageKey="machine-moves" exportName="machines-to-move" rows={rows} rowKey={(r) => r.id} emptyText="No machine to move in the next 14 days. The bulletins of both jobs must name their machines" columns={[
    { key: 'date', header: 'Sewing starts', width: 110, value: (r) => r.date, render: (r) => fmtDate(r.date) }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'from', header: 'Running job', width: 120, value: (r) => r.from.jobNo }, { key: 'to', header: 'Next job', width: 120, value: (r) => r.to.jobNo }, { key: 'style', header: 'Style', width: 130, value: (r) => r.to.styleNo },
    { key: 'add', header: 'Machines to add', width: 260, value: (r) => moveText(r.moves.filter((m) => m.qty > 0)) }, { key: 'less', header: 'Machines to remove', width: 260, value: (r) => moveText(r.moves.filter((m) => m.qty < 0)) },
  ]} />;
}

const NAME: Record<By, string> = { type: 'Machine', floor: 'Floor', line: 'Line', problem: 'Problem', mechanic: 'Mechanic', month: 'Month' }, axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
function Chart({ title, rows, k, color, unit }: { title: string; rows: { name: string; count: number; stop: number }[]; k: 'count' | 'stop'; color: string; unit: string }) {
  const tilt = rows.length > 6;
  return <Card title={title}>{rows.some((r) => r[k]) ? <ResponsiveContainer width="100%" height={230}><BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={tilt ? -30 : 0} textAnchor={tilt ? 'end' : 'middle'} height={tilt ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} width={44} /><Tooltip formatter={(v) => `${fmtNum(Number(v))} ${unit}`} /><Bar {...FX_BAR} dataKey={k} name={title} fill={color} maxBarSize={44} /></BarChart></ResponsiveContainer> : <p className="tv-none">Nothing to show</p>}</Card>;
}
function ReportTab({ rows, today }: { rows: Breakdown[]; today: string }) {
  const [by, setBy] = useState<By>('type'), [days, setDays] = useState('30'), l = useMemo(() => since(rows, addDays(today, 1 - Number(days))), [rows, today, days]), list = useMemo(() => breakReport(l, by), [l, by]), t = totals(l), nameOf = (r: Report) => (by === 'month' ? monthName(r.id) : r.id), chart = list.slice(0, 12).map((r) => ({ name: nameOf(r), count: r.count, stop: r.stop }));
  const time = (key: 'wait' | 'repair', header: string) => ({ key, header, width: 130, numeric: true, value: (r: Report) => r[key], render: (r: Report) => (r[key] === null ? '' : spent(r[key])) }), n = (key: 'count' | 'open' | 'stop' | 'lost', header: string, width: number) => ({ key, header, width, numeric: true, total: true, value: (r: Report) => r[key], render: (r: Report) => fmtNum(r[key]) });
  return <>
    <Kpis items={[{ label: 'Breakdowns', value: t.count, unit: `${fmtNum(t.open)} open`, tone: 'red' }, { label: 'Waiting', value: spent(t.wait), unit: 'on average', tone: 'amber' }, { label: 'Repair', value: spent(t.repair), unit: 'on average', tone: 'blue' }, { label: 'Lines stopped', value: t.stop, unit: 'min', tone: 'red' }, { label: 'Lost time', value: Math.round(t.lost / 60), unit: 'person hours', tone: 'red' }]} />
    <Tools><Tabs value={by} onChange={setBy} items={(Object.keys(NAME) as By[]).map((b) => [b, NAME[b]])} /><span className="spacer" /><PickList aria-label="Period" value={days} onText={setDays} options={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['180', 'Last 180 days']]} /></Tools>
    <div className="mg-two"><Chart title={`Breakdowns by ${NAME[by].toLowerCase()}`} rows={chart} k="count" color="#dc2626" unit="breakdowns" /><Chart title="Lines stopped (min)" rows={chart} k="stop" color="#d97706" unit="min" /></div>
    <DataGrid storageKey={`machine-report-${by}`} exportName={`breakdowns-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText="No breakdown in this period" columns={[{ key: 'name', header: NAME[by], width: 200, value: nameOf }, n('count', 'Breakdowns', 110), n('open', 'Open', 80), time('wait', 'Average waiting'), time('repair', 'Average repair'), n('stop', 'Line stopped, min', 140), n('lost', 'Lost minutes', 120)]} />
  </>;
}
