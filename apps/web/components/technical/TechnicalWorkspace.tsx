'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { barsBy, jobsText } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { QuickTone } from '../../lib/quick';
import { monthName } from '../../lib/merch';
import { QualityFilter, startFilter } from '../../lib/quality';
import { By, byDue, cutTech, due, isHeld, isLate, latePoints, Need, NEED, needs, openPoints, pace, problemReport, Report, sewSoon, STAGES, stageOf, techGroup, TechRow, techPool, techReport, techTone } from '../../lib/technical';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import '../management/management.css';
import '../merch/merch.css';
import { jobText } from '../merch/parts';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, BarKey, BarList, Card, ColumnChart, DataGrid, NameTable, SkeletonTable, Steps, ToastProvider, useCross, useFresh, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { FilterBar, Selects } from '../yarnknit/shared';
import { TechPanel } from './TechPanel';

const NONE: TechRow[] = [], TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const;
type Tab = 'jobs' | 'report';
const HINT = 'Job, style, PO, line or buyer';
const QUICK: [Need, QuickTone][] = [['late', 'red'], ['sew', 'red'], ['problem', 'red'], ['pointLate', 'red'], ['today', 'blue'], ['call', 'amber'], ['dept', 'amber'], ['point', 'amber']];

export default function TechnicalWorkspace() { return <Shell title="Technical"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), [rows, setRows] = useState<TechRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useScreenState<Tab>('TechnicalWorkspace.tab', 'jobs'), [open, setOpen] = useState<TechRow | null>(null), [filter, setFilter] = useScreenState<QualityFilter>('TechnicalWorkspace.filter', startFilter);
  const load = useCallback(async () => { try { const x = await api('/technical/jobs'); if (!Array.isArray(x?.rows)) throw new Error('The ERP server is not connected'); setRows(x.rows); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); }, [load]); useFresh(load);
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
  const x = useCross<TechRow>([...QUICK.map(([key, tone]) => ({ key, label: NEED[key], tone, test: (r: TechRow) => needs(r, key, today) })), { key: 'live', label: 'No PP meeting yet', tone: 'blue', card: true, test: (r) => !isHeld(r) }, { key: 'liveLate', label: 'Late', tone: 'red', card: true, test: (r) => !isHeld(r) && isLate(r, today) }, { key: 'open', label: 'Open points', tone: 'amber', card: true, test: (r) => openPoints(r).length > 0 }]), seen = x.rows(rows, 'cards');
  const fx = useFxScope(), live = seen.filter((r) => !isHeld(r)), late = live.filter((r) => isLate(r, today)), sew = live.filter((r) => sewSoon(r, today)), points = sum(seen, (r) => openPoints(r).length), over = sum(seen, (r) => latePoints(r, today).length), unit = (l: TechRow[]) => `pcs · ${jobsText(l.length)}`, pcs = (l: TechRow[]) => sum(l, (r) => r.qty);
  const ofLine = useMemo(() => cutTech(all, filter, 'line').filter((r) => !isHeld(r)), [all, filter]), ofBuyer = useMemo(() => cutTech(all, filter, 'buyer').filter((r) => !isHeld(r)), [all, filter]);
  const bars = (key: 'line' | 'buyer') => { const urgent = (r: TechRow) => techTone(r, today) === 'due'; return barsBy(x.rows(key === 'line' ? ofLine : ofBuyer), key === 'line' ? stageOf : (r) => r.buyer, [['blue', (r) => (urgent(r) ? 0 : r.qty)], ['red', (r) => (urgent(r) ? r.qty : 0)]], { keep: filter[key], ...(key === 'line' ? { sort: STAGES } : {}) }); };
  const stages = bars('line'), buyers = bars('buyer');
  return <>
    <Kpis {...x.cards} items={[{ label: 'No PP meeting yet', value: pcs(live), unit: unit(live), tone: 'blue', pick: 'live' }, { label: 'Late', value: pcs(late), unit: unit(late), tone: 'red', pick: 'liveLate' }, { label: `Sewing in ${LIMIT.sewNear} days, no PP meeting`, value: pcs(sew), unit: unit(sew), tone: 'red', pick: 'sew' }, { label: 'Open points of the meetings', value: points, unit: over ? `${fmtNum(over)} late` : undefined, tone: over ? 'red' : 'amber', pick: 'open' }]} />
    <div className="sh-band" {...fx}>
      <Card title="No PP meeting yet, by stage" className="is-wide" action={<BarKey items={[['blue', 'In time'], ['red', 'Late or sewing soon']]} />}><Steps items={stages} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
      <NameTable title="By buyer" items={buyers} picked={filter.buyer} onPick={(id) => setFilter(toggle(filter, 'buyer', id))} rows={[['Order, pcs', (r) => fmtNum(sum(r.parts, ([v]) => v))], ['Late or sewing soon, pcs', (r) => fmtNum(r.parts[1][0]), 'red'], ['Jobs', (r) => (r.sub || '').replace(/ jobs?$/, '')]]} />
    </div>
    <DataGrid storageKey="technical-jobs" exportName="technical" {...x.table(list)} rowKey={(r) => r.styleId} frozenColumns={2} emptyText="No job here" onRowClick={onJob} columns={[
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 115, value: jobText }, { key: 'style', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'stage', header: 'Stage', width: 150, value: stageOf, render: (r) => <Badge tone={TONE[techTone(r, today)]}>{stageOf(r)}</Badge> }, { key: 'item', header: 'Item', width: 160, value: (r) => r.item }, { key: 'mr', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser },
    { key: 'qty', header: 'Order', width: 90, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'pe', header: 'Print / emb', width: 115, value: (r) => (r.printEmb === 'None' ? '' : r.printEmb) }, { key: 'file', header: 'File received', width: 115, value: (r) => r.fileOn, render: (r) => fmtDate(r.fileOn) }, { key: 'wait', header: 'Not received by', width: 150, value: (r) => r.preWait.join(', ') },
    { key: 'size', header: 'Size set', width: 85, value: (r) => `${r.checksDone}/${r.checks}` }, { key: 'next', header: 'Next', width: 140, value: (r) => (r.problems.length ? `Problem: ${r.problems.map((p) => p.check).join(', ')}` : r.next), render: (r) => (r.problems.length ? red(true, r.problems.map((p) => p.note).join(', ')) : r.next) }, { key: 'sizeDue', header: 'Size set due', width: 110, value: (r) => r.sizeDue, render: (r) => red(isLate(r, today) && due(r)!.what !== 'File' && r.steps.SIZE_SET !== 'DONE', fmtDate(r.sizeDue)) }, { key: 'sizeOn', header: 'Size set done', width: 115, value: (r) => r.sizeOn, render: (r) => fmtDate(r.sizeOn) },
    { key: 'ppDue', header: 'Meeting due', width: 110, value: (r) => r.ppDue, render: (r) => red(isLate(r, today) && due(r)!.what === 'PP meeting', fmtDate(r.ppDue)) }, { key: 'pp', header: 'PP meeting', width: 130, value: (r) => r.heldOn || r.call?.date, render: (r) => (r.heldOn ? <Badge tone="done">{fmtDate(r.heldOn)}</Badge> : r.call ? <Badge tone="info">{`${fmtDate(r.call.date)} ${r.call.time}`.trim()}</Badge> : '') },
    { key: 'points', header: 'Open points', width: 100, numeric: true, value: (r) => openPoints(r).length || null, render: (r) => red(latePoints(r, today).length > 0, openPoints(r).length ? fmtNum(openPoints(r).length) : '') }, { key: 'owner', header: 'Points with', width: 150, value: (r) => [...new Set(openPoints(r).map((p) => p.owner))].join(', ') }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line }, { key: 'sew', header: 'Sewing start', width: 110, value: (r) => r.sewingStart, render: (r) => red(sewSoon(r, today), fmtDate(r.sewingStart)) }, { key: 'ship', header: 'Ship date', width: 100, value: (r) => r.shipDate, render: (r) => fmtDate(r.shipDate) },
  ]} />
  </>;
}

const NAME: Record<By, string> = { month: 'Meeting month', buyer: 'Buyer', merch: 'Merchandiser', stage: 'Stage' }, BYS = Object.keys(NAME) as By[], pct = (v: number | null) => (v === null ? '—' : `${v}%`);
function ReportTab({ rows, today }: { rows: TechRow[]; today: string }) {
  const [by, setBy] = useScreenState<By>('TechnicalWorkspace.ReportTab.by', 'buyer'), x = useCross<TechRow>([], { ...Object.fromEntries(BYS.map((b) => [b, { of: (r: TechRow) => techGroup(r, b), name: (id: string) => (b !== 'month' ? id : id === 'none' ? 'Not held yet' : monthName(id)) }])), problem: { of: (r) => r.found.map((q) => q.check) } }), seen = x.rows(rows), list = techReport(x.rows(rows, by), by, today), problems = problemReport(x.rows(rows, 'problem')), p = pace(seen), nameOf = (r: Report) => (by !== 'month' ? r.name : r.id === 'none' ? 'Not held yet' : monthName(r.id));
  const n = (key: keyof Report, header: string, width = 100, unit = 'jobs') => ({ key: String(key), header, width, numeric: true, total: true, unit, value: (r: Report) => Number(r[key]) || null }), share = (key: 'sizeOnTime' | 'meetOnTime', header: string) => ({ key, header, width: 130, numeric: true, value: (r: Report) => r[key], render: (r: Report) => (r[key] === null ? '' : pct(r[key])) });
  return (
    <>
      <Kpis items={[{ label: 'Meetings held', value: seen.filter(isHeld).length, unit: p.days === null ? 'in 180 days' : `in 180 days · ${fmtNum(p.days, 1)} days from the file`, tone: 'blue' }, { label: 'Size set on time', value: pct(p.sizeOnTime), tone: 'green' }, { label: 'Meeting on time', value: pct(p.meetOnTime), tone: 'green' }, { label: 'Problems found', value: sum(seen, (r) => r.found.length), unit: `${fmtNum(sum(seen, (r) => r.problems.length))} open`, tone: 'red' }]} />
      <Tools><Tabs value={by} onChange={setBy} items={BYS.map((b) => [b, NAME[b]])} /></Tools>
      <div className="mg-two"><ColumnChart title={`${NAME[by]}, jobs`} rows={list.filter((r, i) => i < 12 || r.id === x.chart(by).picked)} x="id" name={(id) => { const r = list.find((l) => l.id === id); return r ? nameOf(r) : id; }} bars={[['jobs', 'Jobs', '#2563eb']]} height={230} {...x.chart(by)} /><Card title="Problems of the size set"><BarList items={problems.slice(0, 8).map((r) => ({ id: r.name, name: r.name, parts: [[r.problems - r.open, 'amber'], [r.open, 'red']], value: fmtNum(r.problems), sub: r.open ? `${fmtNum(r.open)} open` : '' }))} empty="No problem found" {...x.chart('problem')} /></Card></div>
      <DataGrid storageKey={`technical-report-${by}`} exportName={`technical-by-${by}`} rows={list} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={x.chart(by).picked || undefined} onRowClick={(r) => x.chart(by).onPick(r.id)} emptyText="No job here" columns={[{ key: 'name', header: NAME[by], width: 180, value: nameOf }, n('jobs', 'Jobs', 80), n('qty', 'Order pcs', 110, 'pcs'), n('held', 'Meetings held', 120), n('late', 'Urgent', 85), n('problems', 'Problems', 95, ''), n('points', 'Points', 85, ''), n('open', 'Open points', 105, ''), { key: 'days', header: 'File to meeting, days', width: 160, numeric: true, value: (r) => r.days, render: (r) => (r.days === null ? '' : fmtNum(r.days, 1)) }, share('sizeOnTime', 'Size set on time'), share('meetOnTime', 'Meeting on time')]} />
    </>
  );
}
