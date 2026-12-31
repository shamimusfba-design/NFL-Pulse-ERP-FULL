'use client';
import { useScreenState } from '../../lib/screens';
import TaSelect, { TaBars, useTaOver } from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { byDay, byTable, CuttingData, daysSince, fabricUse, Flow, group, infoOf, Job, join, Joined, Loose, percent, PlanLine, stateOf, sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { LIMIT } from '../../lib/limits';
import { fabricDue, fabricIn, isSoon, Quick } from '../../lib/quick';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { choices, Filterable, filterQuality, isFiltered, NO_FILTER, QualityFilter, startFilter, factoryOf, inFactory } from '../../lib/quality';
import { Kpis, LoadError, PickList, post, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { jobsText } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { useFxScope } from '../fx';
import { EntryPanel, LineOption } from '../production/EntryPanel';
import { DESKS, EntryRow, PROCESS, Process, StyleHit, todayDhaka } from '../production/floor';
import { ReversePanel } from '../production/FloorWorkspace';
import { ImportPanel } from '../production/ImportPanel';
import Shell from '../Shell';
import { Badge, BarItem, Button, Card, ColumnChart, DataGrid, FactorySelect, FilterRow, FilterSelect, GridColumn, Share, SkeletonTable, ToastProvider, useCross, useFresh, useToast } from '../ui';
import InputLines from './InputLines';
import JobPanel from './JobPanel';
import { AutoPanel, colour, Kind, pe, PlanBoard, PlanPanel, PlanTarget, PP, shift } from './PlanBoard';
import '../merch/merch.css';
import '../quality/quality.css';
import './cutting.css';

export type CuttingTab = 'jobs' | 'lines' | 'plan' | 'entries' | 'report';
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
const STATE: StatusMap = { LATE: ['Late', 'red'], OPEN: ['To cut', null], PART: ['Cutting', 'amber'], OUT: ['Print / emb', 'amber'], READY: ['Ready', 'green'], SEWING: ['On the line', 'blue'] };
const ENTRY = DESKS.cutting.entry, SHOWN = [...DESKS.cutting.columns];
type Panel = { kind: 'job'; id: string } | { kind: 'plan'; at: PlanTarget } | { kind: 'auto' } | { kind: 'entry'; process: Process; style?: StyleHit | null; start?: { color?: string; lineId?: string; table?: string } } | { kind: 'excel' } | { kind: 'reverse'; row: EntryRow };
type EntryLine = Joined<EntryRow>;
const NO_INFO = { merchandiser: null, ccd: null, floor: null, lineId: null, lineName: null, kgDz: null };
const jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo);

export default function CuttingWorkspace({ tab = 'jobs' }: { tab?: CuttingTab }) { return <Shell title="Cutting &amp; Input"><ToastProvider><Workspace start={tab} /></ToastProvider></Shell>; }

function Workspace({ start }: { start: CuttingTab }) {
  const { show: toast } = useToast();
  const [data, setData] = useState<CuttingData | null>(null), [entries, setEntries] = useState<EntryRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useScreenState<CuttingTab>('CuttingWorkspace.tab', start), [panel, setPanel] = useState<Panel | null>(null), [lineOptions, setLineOptions] = useState<LineOption[]>([]);
  const [period, setPeriod] = useScreenState<Period>('CuttingWorkspace.period', 'today'), [dates, setDates] = useScreenState('CuttingWorkspace.dates', { from: todayDhaka(-6), to: todayDhaka() }), [planFrom, setPlanFrom] = useScreenState('CuttingWorkspace.planFrom', todayDhaka()), [kind, setKind] = useScreenState<Kind>('CuttingWorkspace.kind', 'CUT'), [filter, setFilter] = useScreenState<QualityFilter>('CuttingWorkspace.filter', startFilter);

  const [from, to] = tab === 'plan' ? [planFrom, shift(planFrom, 6)] : period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  const asked = useRef(0), withEntries = tab === 'entries';
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    try {
      const [d, e] = await Promise.all([api(`/production/cutting/plan?from=${from}&to=${to}`), withEntries ? api(`/production/entries?process=${SHOWN.join(',')}&from=${from}&to=${to}`) : null]);
      if (!Array.isArray(d?.sewing) || (withEntries && !Array.isArray(e))) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData(d); setEntries(e); setError(''); }
    } catch (err: any) { if (n === asked.current) setError(err.message); }
  }, [from, to, withEntries]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  useEffect(() => { api('/masters/lines').then((rows) => { if (Array.isArray(rows)) setLineOptions(rows.filter((l: any) => l.floor?.section?.code !== 'SEW-TNA').map((l: any) => ({ id: l.id, label: `${l.floor.section.factory.code} · ${l.name}` }))); }).catch(() => {}); }, []);

  // Input is filtered by the line it was given to, not by the line of the plan.
  const placeOf = useMemo(() => { const m = new Map(data?.sewing.map((l) => [l.key, { floor: l.floor, lineId: l.key, lineName: l.line }])); return (key: string) => m.get(key) || { floor: null, lineId: key, lineName: key.split('|')[1] || key }; }, [data]);
  const info: ReturnType<typeof infoOf> = useMemo(() => (data ? infoOf(data) : new Map()), [data]);
  const all = useMemo(() => (data ? { jobs: join<Job>(data.jobs, info), plan: join<PlanLine>(data.lines, info), loose: join<Loose>(data.loose, info), flow: join<Flow>(data.flow, info).map((f) => (f.sewLine ? { ...f, ...placeOf(f.sewLine) } : f)) } : null), [data, info, placeOf]);
  const cut = useMemo(() => { if (!all) return null; return { jobs: filterQuality(all.jobs, filter), plan: filterQuality(all.plan, filter), loose: filterQuality(all.loose, filter), flow: filterQuality(all.flow, filter) }; }, [all, filter]);
  const seen = useMemo(() => (entries || []).map((r): EntryLine => { const known = info.get(r.styleId), label = r.lineId && lineOptions.find((l) => l.id === r.lineId)?.label; return { ...NO_INFO, ...known, ...r, ...(label ? placeOf(label.toUpperCase().replace(' · ', '|').replace(/\s+/g, '')) : { lineId: known?.lineId || null }), lineName: r.lineName }; }), [entries, info, lineOptions, placeOf]);

  const done = useCallback((text: string) => { toast(text); setPanel(null); load(); }, [toast, load]), saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]), close = useCallback(() => setPanel(null), []);
  const move = async (id: string, t: string, date: string) => { try { await post(`/production/cutting/plan/${id}`, { table: t, date }, 'PUT'); load(); } catch (e: any) { toast(e.message, 'err'); } };
  const openJob = (id: string) => { if (data?.jobs.some((j) => j.styleId === id)) setPanel({ kind: 'job', id }); };
  const openEntry = async (process: Process, j?: Job) => {
    const hits = j ? await api(`/production/styles?q=${encodeURIComponent(j.jobNo)}&process=${process}`).catch(() => []) : [];
    setPanel({ kind: 'entry', process, style: Array.isArray(hits) ? hits.find((h: StyleHit) => h.styleId === j?.styleId) : null });
  };

  const names = useMemo(() => new Map(data?.sewing.map((l) => [l.key, l.line])), [data]);
  // Every line can be chosen, also one that has no open job yet.
  const pool = useMemo<Filterable[]>(() => [...(all ? [...all.jobs, ...all.plan, ...all.flow] : []), ...(data?.sewing || []).map((l) => ({ floor: l.floor, lineId: l.key, lineName: l.line }))], [all, data]);
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'floor' | 'line', label: string, any: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{choices(pool, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <>{tab !== 'plan' && <PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} />}<FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step="cutting" pool={pool} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines', (v) => names.get(v) || v.split('|')[1] || v)}</>;

  return (
    <div className="fl-page">
      <Tools>
        {data?.can && ENTRY.map((p, i) => <Button key={p} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => openEntry(p)}>+ {PROCESS[p].label}</Button>)}
        {data?.can && <Button onClick={() => setPanel({ kind: 'excel' })}>Excel</Button>}
        <span className="spacer" />
        <Tabs<CuttingTab> value={tab} onChange={setTab} items={[['jobs', 'Jobs'], ['lines', 'Lines'], ['plan', 'Plan'], ['entries', 'Entries'], ['report', 'Report']]} />
      </Tools>
      <FilterRow above={tab === 'plan'}>
        <Text aria-label="Search job, style or colour" placeholder="Job, style or colour" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && tab !== 'plan' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </FilterRow>
      <LoadError error={error} retry={load} />
      {!data || !cut ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'jobs' && <Jobs rows={cut.jobs} all={all!.jobs} today={data.today} filter={filter} setFilter={setFilter} onOpen={openJob} />}
        {tab === 'lines' && <InputLines data={data} info={info} filter={filter} />}
        {tab === 'plan' && <Plan data={data} lines={cut.plan} jobs={cut.jobs} kind={kind} setKind={setKind} from={planFrom} setFrom={setPlanFrom} onMove={move} onOpen={(at) => setPanel({ kind: 'plan', at })} onAuto={() => setPanel({ kind: 'auto' })} />}
        {tab === 'entries' && <Entries rows={entries ? filterQuality(seen, filter) : null} onOpen={data.can ? (row) => setPanel({ kind: 'reverse', row }) : undefined} />}
        {tab === 'report' && <Report data={data} {...cut} />}
      </>}
      {data && panel && (panel.kind === 'job' ? <JobPanel key={panel.id} rows={data.jobs.filter((j) => j.styleId === panel.id)} today={data.today} canPlan={data.can} onClose={close} onEntry={openEntry} onPlan={(job) => { setKind('CUT'); setPanel({ kind: 'plan', at: { job } }); }} />
        : panel.kind === 'plan' ? <PlanPanel key={panel.at.line?.id || panel.at.job?.id || `${panel.at.table}${panel.at.date}`} at={panel.at} kind={panel.at.line?.kind || kind} plan={data} onClose={close} onSaved={done} />
        : panel.kind === 'auto' ? <AutoPanel from={planFrom > data.today ? planFrom : data.today} onClose={close} onSaved={done} />
        : panel.kind === 'entry' ? <EntryPanel key={panel.process} process={panel.process} initial={panel.style} start={panel.start} lines={lineOptions} onClose={close} onSaved={saved} />
        : panel.kind === 'excel' ? <ImportPanel processes={ENTRY} onClose={close} onSaved={saved} />
        : <ReversePanel row={panel.row} onClose={close} onSaved={saved} />)}
    </div>
  );
}

const Bold = ({ v, tone }: { v: number; tone: string }) => <b style={v ? { color: `var(--nos-${tone})` } : { opacity: 0.5 }}>{fmtNum(v)}</b>;
const balanceOf = (r: { balance: number }) => r.balance;
/** What a colour with pieces left to cut waits for. */
const toCut = (today: string): Quick<Joined<Job>>[] => [
  { key: 'late', label: 'Late', tone: 'red', test: (r) => stateOf(r, today) === 'LATE' },
  { key: 'soon', label: `Sewing in ${LIMIT.sewNear} days`, tone: 'amber', test: (r) => r.balance > 0 && isSoon(r.sewingStart, today, LIMIT.sewNear) },
  { key: 'fabric', label: 'Fabric due', tone: 'amber', test: (r) => r.balance > 0 && fabricDue(r.fabricPct) },
  { key: 'cut', label: 'Fabric in, to cut', tone: 'green', test: (r) => r.balance > 0 && fabricIn(r.fabricPct) },
];
/** Every open job and colour: what is left to cut, outside, ready and on the line. */
function Jobs({ rows, all, today, filter, setFilter, onOpen }: { rows: Joined<Job>[]; /** without the filter: a chart is added up without its own choice */ all: Joined<Job>[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onOpen: (id: string) => void }) {
  const columns = useMemo<GridColumn<Joined<Job>>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 105, value: (r) => statusText(STATE, stateOf(r, today)), render: (r) => <Status map={STATE} value={stateOf(r, today)} /> }, { key: 'color', header: 'Colour', width: 130, value: (r) => colour(r.color) }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'toCut', header: 'To cut', width: 90, numeric: true, total: true, value: (r) => r.toCut }, { key: 'cutPct', header: 'Extra', width: 75, numeric: true, unit: '%', value: (r) => r.cutPct }, { key: 'cut', header: 'Cut', width: 85, numeric: true, total: true, value: (r) => r.cut }, { key: 'balance', header: 'Left to cut', width: 100, numeric: true, total: true, value: (r) => r.balance, render: (r) => <Bold v={r.balance} tone="balance" /> }, { key: 'planned', header: 'Planned', width: 90, numeric: true, total: true, value: (r) => r.planned },
    { key: 'out', header: 'Print / emb', width: 100, numeric: true, total: true, value: (r) => r.atPrint + r.atEmb, render: (r) => <Bold v={r.atPrint + r.atEmb} tone="mid" /> }, { key: 'days', header: 'Days out', width: 90, numeric: true, value: (r) => daysSince(r.outSince, today) ?? '' }, { key: 'ready', header: 'Ready', width: 85, numeric: true, total: true, value: (r) => r.ready, render: (r) => <Bold v={r.ready} tone="done" /> }, { key: 'input', header: 'Input', width: 85, numeric: true, total: true, value: (r) => r.input }, { key: 'wip', header: 'On line', width: 85, numeric: true, total: true, value: (r) => r.wip },
    { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'line', header: 'Line', width: 70, value: (r) => r.lineName || '' }, { key: 'sewingStart', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.sewingStart) }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) },
    { key: 'fabricPct', header: 'Fabric', width: 85, numeric: true, unit: '%', value: (r) => r.fabricPct, render: (r) => (r.fabricPct === null ? '—' : <span style={{ color: fabricIn(r.fabricPct) ? 'var(--nos-done)' : r.fabricPct ? 'var(--nos-mid)' : 'var(--nos-balance)', fontWeight: 600 }}>{r.fabricPct}%</span>) },
    { key: 'ppMeeting', header: 'PP meeting', width: 120, value: (r) => PP[r.ppMeeting], render: (r) => <Badge tone={r.ppMeeting === 'HELD' ? 'done' : r.ppMeeting === 'DUE' ? 'balance' : 'quiet'}>{PP[r.ppMeeting]}</Badge> }, { key: 'layPlan', header: 'Lay plan', width: 95, value: (r) => (r.layPlan === 'APPROVED' ? 'Approved' : r.layPlan ? 'Draft' : '') },
    { key: 'pe', header: 'Needs', width: 110, value: pe }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  const fx = useFxScope(), over = useTaOver<Joined<Job>>('cutting'), [first, ...rest] = toCut(today);
  const x = useCross<Joined<Job>>([first, ...over, ...rest, { key: 'out', label: 'At print and emb', tone: 'amber', test: (r) => r.atPrint + r.atEmb > 0 }, { key: 'ready', label: 'Ready for input', tone: 'green', test: (r) => r.ready > 0 }, { key: 'left', label: 'Left to cut', tone: 'blue', card: true, test: (r) => r.balance > 0 }]), seen = x.rows(rows, 'cards');
  const ofTa = useMemo(() => filterQuality(all, filter, 'ta'), [all, filter]), byTa = x.rows(ofTa);
  // a part is one of the buttons above the list
  const fabric = ([['cut', 'Fabric in', 'green', (r) => fabricIn(r.fabricPct)], ['fabric', 'Fabric due', 'amber', (r) => fabricDue(r.fabricPct)], ['', 'No fabric record', 'grey', (r) => r.fabricPct === null]] as [string, string, BarItem['parts'][number][1], (r: Joined<Job>) => boolean][]).map(([id, name, tone, test]): BarItem => { const l = seen.filter((r) => r.balance > 0 && test(r)), pcs = sum(l, (r) => r.balance); return { id, name, parts: [[pcs, tone]], value: `${fmtNum(pcs)} pcs`, sub: jobsText(new Set(l.map((r) => r.styleId)).size) }; });
  const add = (k: 'balance' | 'ready' | 'atPrint' | 'atEmb') => sum(seen, (r) => r[k]), jobsOf = (l: Joined<Job>[]) => jobsText(new Set(l.map((r) => r.styleId)).size), left = seen.filter((r) => r.balance > 0), late = seen.filter((r) => stateOf(r, today) === 'LATE');
  return <>
    <Kpis {...x.cards} items={[{ label: 'Left to cut', value: add('balance'), unit: `pcs · ${jobsOf(left)}`, tone: 'blue', pick: 'left' }, { label: 'Late, sewing started', value: sum(late, (r) => r.balance), unit: `pcs · ${jobsOf(late)}`, tone: 'red', pick: 'late' }, { label: 'At print and emb', value: add('atPrint') + add('atEmb'), unit: `pcs · ${jobsOf(seen.filter((r) => r.atPrint + r.atEmb > 0))}`, tone: 'amber', pick: 'out' }, { label: 'Ready for input', value: add('ready'), unit: `pcs · ${jobsOf(seen.filter((r) => r.ready > 0))}`, tone: 'green', pick: 'ready' }]} />
    <div className="sh-band" {...fx}>
      <TaBars title="Left to cut by T&A end" step="cutting" rows={byTa} left={balanceOf} filter={filter} setFilter={setFilter} />
      <Card title="Fabric for what is left to cut"><Share items={fabric} picked={fabric.some((r) => r.id && r.id === x.cards.picked) ? x.cards.picked : ''} onPick={x.cards.onPick} /></Card>
    </div>
    <DataGrid storageKey="cutting-open-jobs" exportName="cutting-and-input" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No open job" />
  </>;
}

function Plan({ data, lines, jobs, kind, setKind, from, setFrom, onMove, onOpen, onAuto }: { data: CuttingData; lines: Joined<PlanLine>[]; jobs: Joined<Job>[]; kind: Kind; setKind: (k: Kind) => void; from: string; setFrom: (d: string) => void; onMove: (id: string, table: string, date: string) => void; onOpen: (at: PlanTarget) => void; onAuto: () => void }) {
  const cuts = lines.filter((l) => l.kind === 'CUT'), relax = lines.filter((l) => l.kind === 'RELAX'), due = cuts.filter((l) => l.date <= data.today), reached = percent(sum(due, (l) => Math.min(l.cut, l.qty)), sum(due, (l) => l.qty)), open = jobs.filter((j) => j.balance > j.planned);
  const columns = useMemo<GridColumn<Joined<Job>>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'color', header: 'Colour', width: 140, value: (r) => colour(r.color) }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'floor', header: 'Floor', width: 110, value: (r) => r.floor || '' },
    { key: 'left', header: 'Not planned', width: 110, numeric: true, total: true, value: (r) => r.balance - r.planned, render: (r) => <Bold v={r.balance - r.planned} tone="balance" /> }, { key: 'planned', header: 'Planned', width: 95, numeric: true, total: true, value: (r) => r.planned }, { key: 'relaxed', header: 'Relaxed', width: 95, numeric: true, total: true, value: (r) => r.relaxed },
    { key: 'fabricPct', header: 'Fabric', width: 90, numeric: true, unit: '%', value: (r) => r.fabricPct }, { key: 'pp', header: 'PP meeting', width: 120, value: (r) => PP[r.ppMeeting] }, { key: 'sewingStart', header: 'Sewing start', width: 115, value: (r) => fmtDate(r.sewingStart) }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) },
  ], []);
  return <>
    <Kpis items={[{ label: 'Planned in these days', value: sum(cuts, (l) => l.qty), unit: 'pcs', tone: 'blue' }, { label: 'Plan reached so far', value: reached === null ? '—' : `${reached}%`, tone: reached !== null && reached >= 100 ? 'green' : 'amber' }, { label: 'Fabric relaxing', value: sum(relax.filter((l) => l.fabricIn), (l) => l.qty), unit: 'pcs', tone: 'green' }, { label: 'Not planned', value: sum(open, (j) => j.balance - j.planned), unit: 'pcs', tone: 'red' }]} />
    <Tools>
      <Tabs value={kind} onChange={setKind} items={[['CUT', 'Daily target'], ['RELAX', 'Relaxation']]} />
      <Button size="sm" aria-label="Earlier" onClick={() => setFrom(shift(from, -7))}>‹</Button><Text type="date" aria-label="From" value={from} onText={(v) => v && setFrom(v)} /><Button size="sm" aria-label="Later" onClick={() => setFrom(shift(from, 7))}>›</Button>
      <span className="spacer" />{data.can && kind === 'CUT' && <Button variant="primary" onClick={onAuto}>Auto plan</Button>}
    </Tools>
    <PlanBoard plan={{ ...data, from, lines }} kind={kind} onMove={onMove} onOpen={onOpen} />
    <DataGrid storageKey="cutting-to-plan" exportName="to-plan" rows={open} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={data.can ? (job) => onOpen({ job }) : undefined} emptyText="Everything is planned" quick={toCut(data.today)} />
  </>;
}

function Entries({ rows, onOpen }: { rows: EntryLine[] | null; onOpen?: (r: EntryRow) => void }) {
  const columns = useMemo<GridColumn<EntryLine>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'process', header: 'Process', width: 140, value: (r) => PROCESS[r.process]?.label }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'color', header: 'Colour', width: 120, value: (r) => r.color },
    { key: 'qty', header: 'Qty', width: 90, numeric: true, total: true, value: (r) => r.qty }, { key: 'rejectQty', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.rejectQty }, { key: 'table', header: 'Table', width: 80, value: (r) => r.tableCode || '' }, { key: 'kg', header: 'Fabric kg', width: 95, numeric: true, decimals: 1, total: true, value: (r) => (r.fabricKg === null ? '' : Number(r.fabricKg)) }, { key: 'entryLine', header: 'Line', width: 75, value: (r) => r.lineName || '' },
    { key: 'party', header: 'Supplier', width: 130, value: (r) => r.party || '' }, { key: 'challanNo', header: 'Challan', width: 110, value: (r) => r.challanNo || '' }, { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
    { key: 'state', header: 'Status', width: 110, value: (r) => (r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'), render: (r) => <Badge tone={r.reversalOfId ? 'mid' : r.reversed ? 'quiet' : 'done'}>{r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'}</Badge> },
  ], []);
  return <DataGrid storageKey="cutting-entries" exportName="cutting-entries" rows={rows || []} columns={columns} rowKey={(r) => r.id} loading={!rows} emptyText="No entry in this period" onRowClick={onOpen ? (r) => { if (!r.reversalOfId && !r.reversed && ENTRY.includes(r.process as (typeof ENTRY)[number])) onOpen(r); } : undefined} />;
}

/** Plan against cut by day and by table, and the fabric used against CAD. */
function Report({ data, plan, loose, flow }: { data: CuttingData; plan: Joined<PlanLine>[]; loose: Joined<Loose>[]; flow: Joined<Flow>[] }) {
  const all = useMemo(() => byDay(flow, plan), [flow, plan]), x = useCross<(typeof all)[number]>([], { date: { of: (r) => r.date, name: fmtDate }, table: { of: (r) => r.tables, name: (t) => `Table ${t}` } }), table = x.chart('table').picked;
  // a cutting table is chosen in the entries, because the pieces of one day and colour can be cut on two tables
  const parts = useMemo(() => (table ? { plan: plan.filter((l) => l.table === table), rows: byDay(flow.filter((f) => f.table === table), plan.filter((l) => l.table === table)) } : { plan, rows: all }), [table, flow, plan, all]);
  const at = (r: { date: string; styleId: string }) => `${r.date}|${r.styleId}`, on = (skip = '') => { const l = x.rows(skip === 'table' ? all : parts.rows, skip), keys = l.length === (skip === 'table' ? all : parts.rows).length ? null : new Set(l.map(at)); return { rows: l, has: (r: { date: string; styleId: string }) => !keys || keys.has(at(r)) }; };
  const { rows, has } = on(), cuts = parts.plan.filter((l) => l.kind === 'CUT' && has(l)), use = fabricUse(rows), planned = sum(cuts, (l) => l.qty), reached = percent(sum(cuts, (l) => Math.min(l.cut, l.qty)), planned), byDate = on('date'), byTab = on('table');
  const days = [...group(byDate.rows, (r) => r.date)].map(([date, l]) => ({ date, plan: sum(l, (r) => r.planned), cut: sum(l, (r) => r.CUT), input: sum(l, (r) => r.INPUT) })).sort((a, b) => a.date.localeCompare(b.date)), tables = byTable(data.tables, plan.filter(byTab.has), loose.filter(byTab.has), data.today).map((t) => ({ name: t.code || 'No table', plan: t.planned, cut: t.cut }));
  type Row = (typeof rows)[number];
  const over = (r: Row) => fabricUse([r]).over;
  const columns: GridColumn<Row>[] = [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'color', header: 'Colour', width: 130, value: (r) => colour(r.color) }, { key: 'table', header: 'Table', width: 80, value: (r) => r.tables.join(', ') },
    { key: 'planned', header: 'Planned', width: 90, numeric: true, total: true, value: (r) => r.planned || '' }, { key: 'cut', header: 'Cut', width: 85, numeric: true, total: true, value: (r) => r.CUT || '' }, { key: 'ps', header: 'Print send', width: 100, numeric: true, total: true, value: (r) => r.PRINT_SEND || '' }, { key: 'pr', header: 'Print back', width: 100, numeric: true, total: true, value: (r) => r.PRINT_RECEIVE || '' }, { key: 'es', header: 'Emb send', width: 95, numeric: true, total: true, value: (r) => r.EMB_SEND || '' }, { key: 'er', header: 'Emb back', width: 95, numeric: true, total: true, value: (r) => r.EMB_RECEIVE || '' }, { key: 'reject', header: 'Reject', width: 80, numeric: true, total: true, value: (r) => r.reject || '' }, { key: 'input', header: 'Input', width: 85, numeric: true, total: true, value: (r) => r.INPUT || '' },
    { key: 'kg', header: 'Fabric kg', width: 95, numeric: true, decimals: 1, total: true, value: (r) => r.kg || '' }, { key: 'dz', header: 'kg / dozen', width: 95, numeric: true, decimals: 2, value: (r) => fabricUse([r]).perDz ?? '' }, { key: 'cad', header: 'CAD kg / dz', width: 105, numeric: true, decimals: 2, value: (r) => r.kgDz ?? '' }, { key: 'over', header: 'Against CAD', width: 110, align: 'right', value: (r) => (over(r) === null ? '' : `${over(r)! > 0 ? '+' : ''}${over(r)}%`), render: (r) => (over(r) === null ? '' : <b style={{ color: over(r)! > 0 ? 'var(--nos-balance)' : 'var(--nos-done)' }}>{over(r)! > 0 ? '+' : ''}{over(r)}%</b>) },
  ];
  return <>
    <Kpis items={[{ label: 'Planned', value: planned, unit: 'pcs', tone: 'blue' }, { label: 'Cut', value: sum(rows, (r) => r.CUT), unit: reached === null ? 'pcs' : `pcs · ${reached}% of the plan reached`, tone: reached === null || reached >= 100 ? 'green' : 'amber' }, { label: 'Input to sewing', value: table ? '—' : sum(rows, (r) => r.INPUT), unit: table ? '' : 'pcs', tone: 'blue' }, { label: 'Fabric used', value: use.kg, unit: `kg${use.perDz === null ? '' : ` · ${use.perDz} per dozen`}${use.over === null ? '' : ` · ${use.over > 0 ? '+' : ''}${use.over}% on CAD`}`, tone: use.over !== null && use.over > 0 ? 'red' : 'green' }]} />
    {all.length > 0 && <div className="ct-charts"><ColumnChart title="By day (pcs)" rows={days} x="date" name={fmtDay} bars={[['plan', 'Planned', '#94a3b8'], ['cut', 'Cut', '#2563eb'], ['input', 'Input', '#16a34a']]} {...x.chart('date')} /><ColumnChart title="By cutting table (pcs)" rows={tables} x="name" bars={[['plan', 'Planned', '#94a3b8'], ['cut', 'Cut', '#2563eb']]} picked={table} onPick={(id) => id !== 'No table' && x.chart('table').onPick(id)} /></div>}
    <DataGrid storageKey="cutting-report" exportName={`cutting-${data.from}`} {...x.table(parts.rows)} columns={columns} rowKey={(r) => r.id} emptyText="No plan and no entry in this period" />
  </>;
}
