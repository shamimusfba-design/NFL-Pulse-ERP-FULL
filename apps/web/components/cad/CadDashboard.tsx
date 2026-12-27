'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { barsBy, weekBars } from '../../lib/bars';
import { avgKgDz, By, byUrgent, cadPool, cadReport, CadRow, cadTone, cutCad, isComing, isDue, near, Need, NEED, needs, overPct, Report, STATE_TEXT, useAgainst, usedKgDz, waitDays } from '../../lib/cad';
import { toggle } from '../../lib/cross-filter';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { QuickTone } from '../../lib/quick';
import { monthName } from '../../lib/merch';
import { QualityFilter, startFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import '../management/management.css';
import '../merch/merch.css';
import { jobText } from '../merch/parts';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, BarKey, BarList, Card, DataGrid, SkeletonTable, ToastProvider, useToast } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import { CadPanel } from './CadPanel';

const QUICK: [Need, QuickTone][] = [['late', 'red'], ['todo', 'amber'], ['recheck', 'amber'], ['sheet', 'amber'], ['over', 'red'], ['file', 'amber'], ['none', 'blue']];
const NONE: CadRow[] = [], TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const, axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
type Tab = 'jobs' | 'report';
const HINT = 'Job, style, PO, fabric or buyer';

export default function CadDashboard() { return <Shell title="CAD"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { show } = useToast(), today = todayDhaka(), [d, setD] = useState<{ can: boolean; rows: CadRow[] } | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('jobs'), [open, setOpen] = useState('');
  const load = useCallback(async () => { try { const x = await api('/cad/jobs'); if (!Array.isArray(x?.rows)) throw new Error('The ERP server is not connected'); setD(x); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const rows = d?.rows || NONE, [filter, setFilter] = useState<QualityFilter>(startFilter), shown = useMemo(() => cutCad(rows, filter), [rows, filter]), pool = useMemo(() => cadPool(rows), [rows]), fabrics = useMemo(() => [...new Set(rows.flatMap((r) => r.fabric.split(', ')).filter(Boolean))].sort(), [rows]);
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const selects = <Selects ta={{ step: 'file' }} pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'State', 'All states']]} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['jobs', 'Styles', rows.filter((r) => waits(r, today)).length], ['report', 'Report']]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
      {tab === 'jobs' && <Styles all={rows} rows={shown} filter={filter} setFilter={setFilter} today={today} onJob={(r) => setOpen(r.styleId)} />}
      {tab === 'report' && <ReportTab rows={shown} today={today} />}
      {open && <CadPanel key={open} styleId={open} fabrics={fabrics} onClose={() => { setOpen(''); load(); }} onSaved={(t) => { show(t); setOpen(''); load(); }} />}
    </div>
  );
}

/** Asked for, or changed after it was confirmed, and the shipment is still to come. */
const waits = (r: CadRow, today: string) => isDue(r) && isComing(r, today);
/** What CAD has to work out, for which week and for whom, and every style with its consumption. */
function Styles({ all, rows, filter, setFilter, today, onJob }: { all: CadRow[]; rows: CadRow[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; today: string; onJob: (r: CadRow) => void }) {
  const fx = useFxScope(), rank = (r: CadRow) => (waits(r, today) ? 0 : isDue(r) ? 1 : r.state === 'DONE' ? 2 : 3), list = useMemo(() => [...rows].sort((a, b) => rank(a) - rank(b) || byUrgent(a, b)), [rows, today]);
  const todo = rows.filter((r) => waits(r, today)), late = todo.filter((r) => needs(r, 'late', today)), soon = todo.filter((r) => near(r, today)), over = rows.filter((r) => needs(r, 'over', today)), pcs = (l: CadRow[]) => `${fmtNum(sum(l, (r) => r.qty))} pcs`, unit = (l: CadRow[]) => `styles · ${pcs(l)}`;
  const o = { unit: 'styles', sub: pcs }, one = () => 1, urgent = (r: CadRow) => cadTone(r, today) === 'due';
  const weeks = useMemo(() => weekBars(cutCad(all, filter, 'week').filter((r) => waits(r, today)), (r) => r.shipDate, one, today, { ...o, keep: filter.week, red: urgent }), [all, filter, today]);
  const people = useMemo(() => barsBy(cutCad(all, filter, 'mr').filter((r) => waits(r, today)), (r) => r.merchandiser, [['blue', (r) => (urgent(r) ? 0 : 1)], ['red', (r) => (urgent(r) ? 1 : 0)]], { ...o, keep: filter.mr, none: 'No merchandiser' }), [all, filter, today]);
  const key = <BarKey items={[['blue', 'Waiting'], ['red', 'Late or ships soon']]} />;
  return <>
    <Kpis items={[{ label: 'Waiting for CAD', value: todo.length, unit: unit(todo), tone: 'blue' }, { label: `Waiting over ${LIMIT.cadDays} days`, value: late.length, unit: unit(late), tone: 'red' }, { label: `Waiting, ships in ${LIMIT.cadNear} days`, value: soon.length, unit: unit(soon), tone: 'red' }, { label: `Cutting uses ${LIMIT.cadOver}% more`, value: over.length, unit: unit(over), tone: 'amber' }]} />
    <div className="mh-two" {...fx}>
      <Card title="Waiting for CAD, by shipment week" action={key}><BarList items={weeks} picked={filter.week} onPick={(id) => setFilter(toggle(filter, 'week', id))} /></Card>
      <Card title="Waiting for CAD, by merchandiser" action={key}><BarList items={people} picked={filter.mr} onPick={(id) => setFilter(toggle(filter, 'mr', id))} /></Card>
    </div>
    <DataGrid storageKey="cad-styles" exportName="cad-consumption" rows={list} rowKey={(r) => r.styleId} emptyText="No style here" onRowClick={onJob} quick={QUICK.map(([key, tone]) => ({ key, label: NEED[key], tone, test: (r: CadRow) => needs(r, key, today) }))} columns={[
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 120, value: jobText }, { key: 'style', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'state', header: 'State', width: 115, value: (r) => STATE_TEXT[r.state], render: (r) => <Badge tone={TONE[cadTone(r, today)]}>{STATE_TEXT[r.state]}</Badge> }, { key: 'wait', header: 'Waiting days', width: 118, numeric: true, value: (r) => waitDays(r, today) }, { key: 'item', header: 'Item', width: 170, value: (r) => r.item }, { key: 'mr', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser },
    { key: 'qty', header: 'Order', width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'ship', header: 'Ship date', width: 105, value: (r) => r.shipDate, render: (r) => fmtDate(r.shipDate) }, { key: 'fabric', header: 'Fabric', width: 170, value: (r) => r.fabric }, { key: 'gsm', header: 'GSM', width: 70, numeric: true, value: (r) => r.gsm },
    { key: 'kgdz', header: 'Kg / dozen', width: 100, numeric: true, value: (r) => r.kgDz, render: (r) => (r.kgDz ? fmtNum(r.kgDz, 3) : '') }, { key: 'kg', header: 'Fabric kg', width: 105, numeric: true, total: true, unit: 'kg', value: (r) => r.finishKg, render: (r) => (r.finishKg ? fmtNum(Math.round(r.finishKg)) : '') },
    { key: 'used', header: 'Cut, kg / dz', width: 110, numeric: true, value: (r) => usedKgDz(r), render: (r) => { const u = usedKgDz(r); return u === null ? '' : fmtNum(u, 3); } }, { key: 'over', header: 'Against CAD', width: 110, numeric: true, value: (r) => overPct(r), render: (r) => { const o = overPct(r); return o === null ? '' : `${o > 0 ? '+' : ''}${o}%`; } },
    { key: 'by', header: 'Confirmed by', width: 130, value: (r) => r.doneBy }, { key: 'on', header: 'Confirmed on', width: 115, value: (r) => r.doneOn, render: (r) => fmtDate(r.doneOn) }, { key: 'version', header: 'Version', width: 80, numeric: true, value: (r) => r.version || null }, { key: 'files', header: 'Files', width: 70, numeric: true, value: (r) => r.files || null },
  ]} />
  </>;
}

type Measure = 'kg' | 'styles' | 'todo';
const NAME: Record<By, string> = { month: 'Ship month', buyer: 'Buyer', merch: 'Merchandiser', fabric: 'Fabric', person: 'Confirmed by' }, BYS = Object.keys(NAME) as By[], UNIT: Record<Measure, string> = { kg: 'kg', styles: 'styles', todo: 'styles to do' };
function ReportTab({ rows, today }: { rows: CadRow[]; today: string }) {
  const [by, setBy] = useState<By>('month'), [measure, setMeasure] = useState<Measure>('kg'), list = useMemo(() => cadReport(rows, by, today), [rows, by, today]), second: By = by === 'buyer' ? 'fabric' : 'buyer', other = useMemo(() => cadReport(rows, second, today), [rows, second, today]), use = useAgainst(rows), avg = avgKgDz(rows), done = rows.filter((r) => r.state === 'DONE');
  const nameOf = (r: Report, b: By) => (b === 'month' ? monthName(r.id) : r.name), bars = (l: Report[], b: By) => (b === 'month' ? l.filter((x) => x.id !== 'none' && x[measure]).slice(-14) : [...l].filter((x) => x[measure]).sort((x, y) => y[measure] - x[measure]).slice(0, 10)).map((x) => ({ ...x, name: nameOf(x, b), [measure]: Math.round(x[measure]) }));
  const chart = (b: By, l: ReturnType<typeof bars>) => <Card key={b} title={`${NAME[b]}, ${UNIT[measure]}`}>{l.length ? <ResponsiveContainer width="100%" height={230}><BarChart data={l} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={l.length > 6 ? -30 : 0} textAnchor={l.length > 6 ? 'end' : 'middle'} height={l.length > 6 ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v) => fmtNum(Number(v))} width={52} /><Tooltip formatter={(v) => `${fmtNum(Number(v))} ${UNIT[measure]}`} /><Bar {...FX_BAR} dataKey={measure} name={NAME[b]} fill={measure === 'todo' ? '#d97706' : '#2563eb'} maxBarSize={44} /></BarChart></ResponsiveContainer> : <p className="tv-none">Nothing to show</p>}</Card>;
  const n = (key: keyof Report, header: string, unit: string, width = 100) => ({ key: String(key), header, width, numeric: true, total: true, unit, value: (r: Report) => Math.round(Number(r[key])) || null, render: (r: Report) => (Number(r[key]) ? fmtNum(Math.round(Number(r[key]))) : '') });
  return (
    <>
      <Kpis items={[{ label: 'Confirmed', value: done.length, unit: `of ${fmtNum(rows.length)} styles`, tone: 'green' }, { label: 'Fabric needed', value: sum(done, (r) => r.finishKg || 0), unit: 'kg', tone: 'blue' }, { label: 'Average', value: avg === null ? '—' : fmtNum(avg, 2), unit: avg === null ? undefined : 'kg / dozen', tone: 'blue' }, { label: 'Fabric used in cutting', value: use.used, unit: use.due ? `kg of ${fmtNum(Math.round(use.due))} by CAD` : 'kg', tone: 'amber' }, { label: 'Against CAD', value: use.pct === null ? '—' : `${use.pct > 0 ? '+' : ''}${use.pct}%`, tone: use.pct !== null && use.pct > 2 ? 'red' : 'green' }]} />
      <Tools><Tabs value={by} onChange={setBy} items={BYS.map((b) => [b, NAME[b]])} /><span className="spacer" /><Tabs value={measure} onChange={setMeasure} items={[['kg', 'Kg'], ['styles', 'Styles'], ['todo', 'To do']]} /></Tools>
      <div className="mg-two">{chart(by, bars(list, by))}{chart(second, bars(other, second))}</div>
      <DataGrid storageKey={`cad-report-${by}`} exportName={`cad-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText="No style here" columns={[
        { key: 'name', header: NAME[by], width: 190, value: (r) => nameOf(r, by) }, n('styles', 'Styles', 'styles', 85), n('todo', 'To do', 'styles', 85), n('done', 'Confirmed', 'styles'), n('changed', 'Changed later', 'styles', 120), n('qty', 'Order pcs', 'pcs', 110), n('kg', 'Fabric kg', 'kg', 110),
        { key: 'avg', header: 'Kg / dozen', width: 105, numeric: true, value: (r) => r.avg, render: (r) => (r.avg === null ? '' : fmtNum(r.avg, 2)) }, n('usedKg', 'Used, kg', 'kg'), n('dueKg', 'By CAD, kg', 'kg', 105), { key: 'over', header: 'Against CAD', width: 110, numeric: true, value: (r) => r.over, render: (r) => (r.over === null ? '' : `${r.over > 0 ? '+' : ''}${r.over}%`) },
      ]} />
    </>
  );
}
