'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { avgKgDz, By, cadPool, cadReport, CadRow, cadTone, cutCad, isDue, Need, NEED, needs, NEEDS, overPct, Report, STATE_TEXT, useAgainst, usedKgDz, waitDays } from '../../lib/cad';
import { fmtDate, fmtNum } from '../../lib/format';
import { QuickTone } from '../../lib/quick';
import { monthName } from '../../lib/merch';
import { isFiltered, NO_FILTER, QualityFilter, startFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import '../management/management.css';
import { jobText } from '../merch/parts';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, Button, Card, DataGrid, FilterSelect, SkeletonTable, ToastProvider, useToast } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import CadBoard, { HINT } from './CadBoard';
import { CadPanel } from './CadPanel';

const QUICK: [Need, QuickTone][] = [['late', 'red'], ['todo', 'amber'], ['recheck', 'amber'], ['sheet', 'amber'], ['over', 'red'], ['file', 'amber']];
const NONE: CadRow[] = [], TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const, axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
type Tab = 'board' | 'jobs' | 'report';

export default function CadDashboard() { return <Shell title="CAD"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { show } = useToast(), today = todayDhaka(), [d, setD] = useState<{ can: boolean; rows: CadRow[] } | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('board'), [open, setOpen] = useState('');
  const load = useCallback(async () => { try { const x = await api('/cad/jobs'); if (!Array.isArray(x?.rows)) throw new Error('The ERP server is not connected'); setD(x); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const rows = d?.rows || NONE, [filter, setF] = useState<QualityFilter>(startFilter), [need, setNeed] = useState<Need | ''>(''), setFilter = (f: QualityFilter) => { setF(f); if (f === NO_FILTER) setNeed(''); };
  const part = useMemo(() => (need ? rows.filter((r) => needs(r, need, today)) : rows), [rows, need, today]), shown = useMemo(() => cutCad(part, filter), [part, filter]), pool = useMemo(() => cadPool(part), [part]), has = useMemo(() => { const l = cutCad(rows, filter); return NEEDS.filter((n) => n === need || l.some((r) => needs(r, n, today))); }, [rows, filter, need, today]), fabrics = useMemo(() => [...new Set(rows.flatMap((r) => r.fabric.split(', ')).filter(Boolean))].sort(), [rows]);
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const selects = <><Selects ta={{ step: 'file' }} pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'State', 'All states']]} /><FilterSelect aria-label="What it needs" value={need} onChange={(e) => setNeed(e.target.value as Need | '')}><option value="">Everything</option>{has.map((n) => <option key={n} value={n}>{NEED[n]}</option>)}</FilterSelect></>;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['jobs', 'Styles', rows.filter((r) => needs(r, 'todo', today) || needs(r, 'recheck', today)).length], ['report', 'Report']]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT} after={need && !isFiltered(filter) ? <Button size="sm" variant="quiet" onClick={() => setNeed('')}>Clear</Button> : null}>{selects}</FilterBar>
      {tab === 'board' && <CadBoard rows={shown} today={today} filter={filter} setFilter={setFilter} filters={selects} found={isFiltered(filter) || !!need} need={need} onJob={(r) => setOpen(r.styleId)} />}
      {tab === 'jobs' && <Styles rows={shown} today={today} onJob={(r) => setOpen(r.styleId)} />}
      {tab === 'report' && <ReportTab rows={shown} today={today} />}
      {open && <CadPanel key={open} styleId={open} fabrics={fabrics} onClose={() => { setOpen(''); load(); }} onSaved={(t) => { show(t); setOpen(''); load(); }} />}
    </div>
  );
}

function Styles({ rows, today, onJob }: { rows: CadRow[]; today: string; onJob: (r: CadRow) => void }) {
  const rank = (r: CadRow) => (needs(r, 'todo', today) || needs(r, 'recheck', today) ? 0 : isDue(r) ? 1 : r.state === 'DONE' ? 2 : 3), list = useMemo(() => [...rows].sort((a, b) => rank(a) - rank(b) || (a.shipDate || '9').localeCompare(b.shipDate || '9')), [rows, today]);
  return <DataGrid storageKey="cad-styles" exportName="cad-consumption" rows={list} rowKey={(r) => r.styleId} emptyText="No style here" onRowClick={onJob} quick={QUICK.map(([key, tone]) => ({ key, label: NEED[key], tone, test: (r: CadRow) => needs(r, key, today) }))} columns={[
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 120, value: jobText }, { key: 'style', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'state', header: 'State', width: 115, value: (r) => STATE_TEXT[r.state], render: (r) => <Badge tone={TONE[cadTone(r, today)]}>{STATE_TEXT[r.state]}</Badge> }, { key: 'wait', header: 'Waits, days', width: 105, numeric: true, value: (r) => waitDays(r, today) }, { key: 'item', header: 'Item', width: 170, value: (r) => r.item }, { key: 'mr', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser },
    { key: 'qty', header: 'Order', width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'ship', header: 'Ship date', width: 105, value: (r) => r.shipDate, render: (r) => fmtDate(r.shipDate) }, { key: 'fabric', header: 'Fabric', width: 170, value: (r) => r.fabric }, { key: 'gsm', header: 'GSM', width: 70, numeric: true, value: (r) => r.gsm },
    { key: 'kgdz', header: 'Kg / dozen', width: 100, numeric: true, value: (r) => r.kgDz, render: (r) => (r.kgDz ? fmtNum(r.kgDz, 3) : '') }, { key: 'kg', header: 'Fabric kg', width: 105, numeric: true, total: true, unit: 'kg', value: (r) => r.finishKg, render: (r) => (r.finishKg ? fmtNum(Math.round(r.finishKg)) : '') },
    { key: 'used', header: 'Cut, kg / dz', width: 110, numeric: true, value: (r) => usedKgDz(r), render: (r) => { const u = usedKgDz(r); return u === null ? '' : fmtNum(u, 3); } }, { key: 'over', header: 'Against CAD', width: 110, numeric: true, value: (r) => overPct(r), render: (r) => { const o = overPct(r); return o === null ? '' : `${o > 0 ? '+' : ''}${o}%`; } },
    { key: 'by', header: 'Confirmed by', width: 130, value: (r) => r.doneBy }, { key: 'on', header: 'Confirmed on', width: 115, value: (r) => r.doneOn, render: (r) => fmtDate(r.doneOn) }, { key: 'version', header: 'Version', width: 80, numeric: true, value: (r) => r.version || null }, { key: 'files', header: 'Files', width: 70, numeric: true, value: (r) => r.files || null },
  ]} />;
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
