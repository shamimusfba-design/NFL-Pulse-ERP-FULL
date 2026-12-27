'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { barsBy, jobsText } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { QuickTone } from '../../lib/quick';
import { monthName } from '../../lib/merch';
import { QualityFilter, startFilter } from '../../lib/quality';
import { By, byDue, cutTech, due, isHeld, isLate, latePoints, Need, NEED, needs, openPoints, pace, problemReport, Report, sewSoon, STAGES, stageOf, TechRow, techPool, techReport, techTone } from '../../lib/technical';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import '../management/management.css';
import '../merch/merch.css';
import { jobText } from '../merch/parts';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, BarKey, BarList, Card, DataGrid, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { FilterBar, Selects } from '../yarnknit/shared';
import { TechPanel } from './TechPanel';

const NONE: TechRow[] = [], TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const, axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
type Tab = 'jobs' | 'report';
const HINT = 'Job, style, PO, line or buyer';
const QUICK: [Need, QuickTone][] = [['late', 'red'], ['sew', 'red'], ['problem', 'red'], ['pointLate', 'red'], ['today', 'blue'], ['call', 'amber'], ['dept', 'amber'], ['point', 'amber']];

export default function TechnicalWorkspace() { return <Shell title="Technical"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), [rows, setRows] = useState<TechRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('jobs'), [open, setOpen] = useState<TechRow | null>(null), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const load = useCallback(async () => { try { const x = await api('/technical/jobs'); if (!Array.isArray(x?.rows)) throw new Error('The ERP server is not connected'); setRows(x.rows); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const all = rows || NONE, shown = useMemo(() => cutTech(all, filter), [all, filter]), pool = useMemo(() => techPool(all), [all]);
  if (!rows) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const selects = <Selects ta={{ step: 'pp' }} pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'Stage', 'All stages']]} />;
  const done = (t: string) => { show(t); load(); }, close = () => { setOpen(null); load(); };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['jobs', 'Jobs', all.filter((r) => !isHeld(r)).length], ['report', 'Report']]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
      {tab === 'jobs' && <Jobs all={all} rows={shown} filter={filter} setFilter={setFilter} today={today} onJob={setOpen} />}
      {tab === 'report' && <ReportTab rows={shown} today={today} />}
      {open && (open.steps.FILE_HANDOVER === 'DONE' && open.steps.PRE_PRODUCTION === 'DONE' ? <TechPanel key={open.styleId} styleId={open.styleId} onClose={close} onSaved={done} /> : <JobWorkflowPanel key={open.styleId} styleId={open.styleId} onClose={close} onChanged={done} />)}
    </div>
  );
}

/** The jobs on their way to the PP meeting, what is late, and what the meetings left open. */
function Jobs({ all, rows, filter, setFilter, today, onJob }: { all: TechRow[]; rows: TechRow[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; today: string; onJob: (r: TechRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(isHeld(a)) - Number(isHeld(b)) || byDue(a, b)), [rows]), red = (bad: boolean, text: string) => (bad ? <strong style={{ color: 'var(--nos-balance)' }}>{text}</strong> : text);
  const fx = useFxScope(), live = rows.filter((r) => !isHeld(r)), late = live.filter((r) => isLate(r, today)), sew = live.filter((r) => sewSoon(r, today)), points = sum(rows, (r) => openPoints(r).length), over = sum(rows, (r) => latePoints(r, today).length), unit = (l: TechRow[]) => `pcs · ${jobsText(l.length)}`, pcs = (l: TechRow[]) => sum(l, (r) => r.qty);
  const bars = (key: 'line' | 'buyer') => { const urgent = (r: TechRow) => techTone(r, today) === 'due'; return barsBy(cutTech(all, filter, key).filter((r) => !isHeld(r)), key === 'line' ? stageOf : (r) => r.buyer, [['blue', (r) => (urgent(r) ? 0 : r.qty)], ['red', (r) => (urgent(r) ? r.qty : 0)]], { keep: filter[key], ...(key === 'line' ? { sort: STAGES } : {}) }); };
  const stages = useMemo(() => bars('line'), [all, filter, today]), buyers = useMemo(() => bars('buyer'), [all, filter, today]), key = <BarKey items={[['blue', 'In time'], ['red', 'Late or sewing soon']]} />;
  return <>
    <Kpis items={[{ label: 'No PP meeting yet', value: pcs(live), unit: unit(live), tone: 'blue' }, { label: 'Late', value: pcs(late), unit: unit(late), tone: 'red' }, { label: `Sewing in ${LIMIT.sewNear} days, no PP meeting`, value: pcs(sew), unit: unit(sew), tone: 'red' }, { label: 'Open points of the meetings', value: points, unit: over ? `${fmtNum(over)} late` : undefined, tone: over ? 'red' : 'amber' }]} />
    <div className="mh-two" {...fx}>
      <Card title="No PP meeting yet, by stage" action={key}><BarList items={stages} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
      <Card title="No PP meeting yet, by buyer" action={key}><BarList items={buyers} picked={filter.buyer} onPick={(id) => setFilter(toggle(filter, 'buyer', id))} /></Card>
    </div>
    <DataGrid storageKey="technical-jobs" exportName="technical" rows={list} rowKey={(r) => r.styleId} frozenColumns={2} emptyText="No job here" onRowClick={onJob} quick={QUICK.map(([key, tone]) => ({ key, label: NEED[key], tone, test: (r: TechRow) => needs(r, key, today) }))} columns={[
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 115, value: jobText }, { key: 'style', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'stage', header: 'Stage', width: 150, value: stageOf, render: (r) => <Badge tone={TONE[techTone(r, today)]}>{stageOf(r)}</Badge> }, { key: 'item', header: 'Item', width: 160, value: (r) => r.item }, { key: 'mr', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser },
    { key: 'qty', header: 'Order', width: 90, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'pe', header: 'Print / emb', width: 115, value: (r) => (r.printEmb === 'None' ? '' : r.printEmb) }, { key: 'file', header: 'File received', width: 115, value: (r) => r.fileOn, render: (r) => fmtDate(r.fileOn) }, { key: 'wait', header: 'Not received by', width: 150, value: (r) => r.preWait.join(', ') },
    { key: 'size', header: 'Size set', width: 85, value: (r) => `${r.checksDone}/${r.checks}` }, { key: 'next', header: 'Next', width: 140, value: (r) => (r.problems.length ? `Problem: ${r.problems.map((p) => p.check).join(', ')}` : r.next), render: (r) => (r.problems.length ? red(true, r.problems.map((p) => p.note).join(', ')) : r.next) }, { key: 'sizeDue', header: 'Size set due', width: 110, value: (r) => r.sizeDue, render: (r) => red(isLate(r, today) && due(r)!.what !== 'File' && r.steps.SIZE_SET !== 'DONE', fmtDate(r.sizeDue)) }, { key: 'sizeOn', header: 'Size set done', width: 115, value: (r) => r.sizeOn, render: (r) => fmtDate(r.sizeOn) },
    { key: 'ppDue', header: 'Meeting due', width: 110, value: (r) => r.ppDue, render: (r) => red(isLate(r, today) && due(r)!.what === 'PP meeting', fmtDate(r.ppDue)) }, { key: 'pp', header: 'PP meeting', width: 130, value: (r) => r.heldOn || r.call?.date, render: (r) => (r.heldOn ? <Badge tone="done">{fmtDate(r.heldOn)}</Badge> : r.call ? <Badge tone="info">{`${fmtDate(r.call.date)} ${r.call.time}`.trim()}</Badge> : '') },
    { key: 'points', header: 'Open points', width: 100, numeric: true, value: (r) => openPoints(r).length || null, render: (r) => red(latePoints(r, today).length > 0, openPoints(r).length ? fmtNum(openPoints(r).length) : '') }, { key: 'owner', header: 'Points with', width: 150, value: (r) => [...new Set(openPoints(r).map((p) => p.owner))].join(', ') }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'sew', header: 'Sewing start', width: 110, value: (r) => r.sewingStart, render: (r) => red(sewSoon(r, today), fmtDate(r.sewingStart)) }, { key: 'ship', header: 'Ship date', width: 100, value: (r) => r.shipDate, render: (r) => fmtDate(r.shipDate) },
  ]} />
  </>;
}

const NAME: Record<By, string> = { month: 'Meeting month', buyer: 'Buyer', merch: 'Merchandiser', stage: 'Stage' }, BYS = Object.keys(NAME) as By[], pct = (v: number | null) => (v === null ? '—' : `${v}%`);
function Chart({ title, rows, k, color, unit }: { title: string; rows: Record<string, unknown>[]; k: string; color: string; unit: string }) {
  const tilt = rows.length > 6;
  return <Card title={title}>{rows.length ? <ResponsiveContainer width="100%" height={230}><BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={tilt ? -30 : 0} textAnchor={tilt ? 'end' : 'middle'} height={tilt ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} width={44} /><Tooltip formatter={(v) => `${fmtNum(Number(v))} ${unit}`} /><Bar {...FX_BAR} dataKey={k} name={title} fill={color} maxBarSize={44} /></BarChart></ResponsiveContainer> : <p className="tv-none">Nothing to show</p>}</Card>;
}
function ReportTab({ rows, today }: { rows: TechRow[]; today: string }) {
  const [by, setBy] = useState<By>('buyer'), list = useMemo(() => techReport(rows, by, today), [rows, by, today]), problems = useMemo(() => problemReport(rows), [rows]), p = pace(rows), nameOf = (r: Report) => (by !== 'month' ? r.name : r.id === 'none' ? 'Not held yet' : monthName(r.id));
  const n = (key: keyof Report, header: string, width = 100, unit = 'jobs') => ({ key: String(key), header, width, numeric: true, total: true, unit, value: (r: Report) => Number(r[key]) || null }), share = (key: 'sizeOnTime' | 'meetOnTime', header: string) => ({ key, header, width: 130, numeric: true, value: (r: Report) => r[key], render: (r: Report) => (r[key] === null ? '' : pct(r[key])) });
  return (
    <>
      <Kpis items={[{ label: 'Meetings held', value: rows.filter(isHeld).length, unit: 'in 180 days', tone: 'green' }, { label: 'File to meeting', value: p.days === null ? '—' : fmtNum(p.days, 1), unit: p.days === null ? undefined : 'days on average', tone: 'blue' }, { label: 'Size set on time', value: pct(p.sizeOnTime), tone: 'green' }, { label: 'Meeting on time', value: pct(p.meetOnTime), tone: 'green' }, { label: 'Problems found', value: sum(rows, (r) => r.found.length), unit: `${fmtNum(sum(rows, (r) => r.problems.length))} open`, tone: 'red' }]} />
      <Tools><Tabs value={by} onChange={setBy} items={BYS.map((b) => [b, NAME[b]])} /></Tools>
      <div className="mg-two"><Chart title={`${NAME[by]}, jobs`} rows={list.slice(0, 12).map((r) => ({ name: nameOf(r), jobs: r.jobs }))} k="jobs" color="#2563eb" unit="jobs" /><Chart title="Problems of the size set" rows={problems} k="problems" color="#dc2626" unit="problems" /></div>
      <DataGrid storageKey={`technical-report-${by}`} exportName={`technical-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText="No job here" columns={[{ key: 'name', header: NAME[by], width: 180, value: nameOf }, n('jobs', 'Jobs', 80), n('qty', 'Order pcs', 110, 'pcs'), n('held', 'Meetings held', 120), n('late', 'Urgent', 85), n('problems', 'Problems', 95, ''), n('points', 'Points', 85, ''), n('open', 'Open points', 105, ''), { key: 'days', header: 'File to meeting, days', width: 160, numeric: true, value: (r) => r.days, render: (r) => (r.days === null ? '' : fmtNum(r.days, 1)) }, share('sizeOnTime', 'Size set on time'), share('meetOnTime', 'Meeting on time')]} />
    </>
  );
}
