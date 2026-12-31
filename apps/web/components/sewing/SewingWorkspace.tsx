'use client';
import { targetScreen, useScreenState } from '../../lib/screens';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { barsBy } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { Quick, statusQuick } from '../../lib/quick';
import { group, IeData, showPct, toneOf, totals } from '../../lib/ie';
import { choices, Filterable, filterQuality, isFiltered, NO_FILTER, QualityFilter, FACTORIES, factoryOf, inFactory } from '../../lib/quality';
import { build, Built, By, cut, dhuPct, hourRows, missingHours, rejectPct, report, ReportRow, SewData, SewJob, sum } from '../../lib/sewing';
import { publishedDay } from '../../lib/tv';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import { EntryPanel, LineOption } from '../production/EntryPanel';
import { EntryRow, PROCESS, StyleHit, todayDhaka } from '../production/floor';
import { ReversePanel } from '../production/FloorWorkspace';
import { ImportPanel } from '../production/ImportPanel';
import Shell from '../Shell';
import { Badge, Button, ColumnChart, DataGrid, FactorySelect, FilterRow, FilterSelect, GridColumn, NameTable, SkeletonTable, ToastProvider, useCross, useFresh, useToast } from '../ui';
import HourGrid from './HourGrid';
import JobPanel from './JobPanel';
import LineList from './LineList';
import SewingBoard from './SewingBoard';
import '../merch/merch.css';
import '../quality/quality.css';
import '../cutting/cutting.css';
import './sewing.css';

export type SewingTab = 'lines' | 'hours' | 'jobs' | 'entries' | 'report';
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
export const STATE: StatusMap = { LATE: ['Late for shipment', 'red'], BEHIND: ['Behind', 'amber'], RUNNING: ['Running', 'green'], TO_START: ['To start', null], NO_LINE: ['No line', 'amber'], DONE: ['Sewn', 'blue'] };
type Panel = { kind: 'job'; id: string } | { kind: 'entry'; process: 'SEW' | 'INPUT'; style?: StyleHit | null; start?: { lineId?: string } } | { kind: 'excel' } | { kind: 'reverse'; row: EntryRow };
type EntryLine = EntryRow & Filterable;
const MAX = 2000, jobText = (r: { jobNo: string; buyer: string }) => (r.jobNo ? displayJobNo(r.jobNo) : ''), INK = { done: 'done', mid: 'mid', due: 'balance', '': 'ink' } as const;
const Red = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on ? <b style={{ color: 'var(--nos-balance)' }}>{children}</b> : <>{children}</>);

export default function SewingWorkspace({ tab = 'lines' }: { tab?: SewingTab }) { return <Shell title="Sewing Lines"><ToastProvider><Workspace start={tab} /></ToastProvider></Shell>; }
/** Wall screen of a sewing floor, without menus. ?factory= and ?floor= keep one factory or floor on one TV. */
export function SewingWall() {
  useEffect(() => { let lock: any; (navigator as any).wakeLock?.request('screen').then((x: any) => { lock = x; }).catch(() => {}); return () => lock?.release?.(); }, []);
  return <main className="sw-wall"><ToastProvider><Workspace start="lines" wall /></ToastProvider></main>;
}

function Workspace({ start, wall }: { start: SewingTab; wall?: boolean }) {
  const { show: toast } = useToast(), asked = useRef(0), address = useSearchParams(), askedFloor = address?.get('floor') || '', askedFactory = address?.get('factory') || '';
  const [data, setData] = useState<{ sew: SewData; ie: IeData } | null>(null), [entries, setEntries] = useState<EntryRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useScreenState<SewingTab>('SewingWorkspace.tab', start), [panel, setPanel] = useState<Panel | null>(null), [lineOptions, setLineOptions] = useState<LineOption[]>([]);
  const [period, setPeriod] = useScreenState<Period>('SewingWorkspace.period', 'today'), [dates, setDates] = useScreenState('SewingWorkspace.dates', { from: todayDhaka(-6), to: todayDhaka() }), [filter, setFilter] = useScreenState<QualityFilter>('SewingWorkspace.filter', { ...NO_FILTER, floor: askedFloor, factory: FACTORIES.includes(askedFactory) ? askedFactory : '' }), [sheet, setSheet] = useState<{ day: string; typed: Record<string, string> }>({ day: '', typed: {} });

  const range = period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  const hourly = tab === 'hours', withEntries = hourly || tab === 'entries', to = range[1], from = hourly ? to : range[0]; // hours are typed for one day: the last day of the period
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    try {
      const [sew, ie, e] = await Promise.all([api(`/production/sewing/board?from=${from}&to=${to}`), api(`/ie-floor?from=${from}&to=${to}`), withEntries ? api(`/production/entries?process=${hourly ? 'SEW' : 'SEW,INPUT'}&from=${from}&to=${to}`) : null]);
      if (!Array.isArray(sew?.lines) || !Array.isArray(ie?.days) || (withEntries && !Array.isArray(e))) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData({ sew, ie }); setEntries(e); setError(''); }
    } catch (err: any) { if (n === asked.current) setError(err.message); }
  }, [from, to, withEntries, hourly]);
  useEffect(() => { load(); }, [load]); useFresh(load, wall ? 60_000 : 120_000);
  useEffect(() => { if (!wall) api('/masters/lines').then((rows) => { if (Array.isArray(rows)) setLineOptions(rows.filter((l: any) => l.floor?.section?.code !== 'SEW-TNA').map((l: any) => ({ id: l.id, label: `${l.floor.section.factory.code} · ${l.name}` }))); }).catch(() => {}); }, [wall]);

  const all = useMemo(() => (data ? build(data.sew, data.ie) : null), [data]), rows = useMemo(() => (all ? cut(all, filter) : null), [all, filter]), onBoard = useMemo(() => (all && wall ? cut(all, filter, 'line') : null), [all, filter, wall]);
  const single = from === to, missing = useMemo(() => (all && data && single ? missingHours(all.rows, all.waiting, data.ie.setting.normalHours) : new Map<string, number[]>()), [all, data, single]);
  const byStyle = useMemo(() => new Map(data?.sew.jobs.map((j) => [j.styleId, j])), [data]), byDbLine = useMemo(() => new Map(data?.sew.lines.flatMap((l) => l.ids.map((id) => [id, l] as const))), [data]);
  const seen = useMemo(() => (entries || []).map((r): EntryLine => { const j = byStyle.get(r.styleId), l = r.lineId ? byDbLine.get(r.lineId) : undefined; return { ...r, merchandiser: j?.merchandiser || null, ccd: j?.ccd || null, floor: l?.floor || null, lineId: l?.key || r.lineId, lineName: r.lineName }; }), [entries, byStyle, byDbLine]);
  const sheetRows = useMemo(() => (data && all && hourly && entries ? hourRows(data.sew, all, entries, to) : null), [data, all, hourly, entries, to]);

  const saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]), close = useCallback(() => setPanel(null), []);
  const typed = sheet.day === to ? sheet.typed : {}, setTyped: React.Dispatch<React.SetStateAction<Record<string, string>>> = (v) => setSheet((s) => { const old = s.day === to ? s.typed : {}; return { day: to, typed: typeof v === 'function' ? v(old) : v }; });
  const typing = Object.keys(typed).length > 0;
  useEffect(() => { if (!typing) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, [typing]);
  const openEntry = async (process: 'SEW' | 'INPUT', j?: SewJob) => {
    const hits = j ? await api(`/production/styles?q=${encodeURIComponent(j.jobNo)}&process=${process}`).catch(() => []) : [], key = filter.line || (j && (data?.sew.lines.find((l) => l.jobs.some((x) => x.styleId === j.styleId && x.wip > 0))?.key || j.lineId));
    setPanel({ kind: 'entry', process, style: Array.isArray(hits) ? hits.find((h: StyleHit) => h.styleId === j?.styleId) : null, start: { lineId: lineOptions.find((o) => data?.sew.lines.find((l) => l.key === key)?.ids.includes(o.id))?.id } });
  };

  const names = useMemo(() => new Map(data?.sew.lines.map((l) => [l.key, l.line])), [data]);
  const pool = useMemo<Filterable[]>(() => (all ? [...all.rows, ...all.waiting, ...all.flow, ...all.jobs.filter((j) => j.state !== 'DONE'), ...(tab === 'entries' ? seen : [])] : []), [all, tab, seen]);
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'floor' | 'line', label: string, any: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{choices(pool, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <><PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step="sewing" pool={pool} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines', (v) => names.get(v) || v.split('|')[1] || v)}</>;
  // The wall TV keeps the board that is read from far away.
  if (wall) return <><LoadError error={error} retry={load} />{data && onBoard ? <SewingBoard data={data.sew} rows={onBoard} missing={missing} period={single ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`} filter={filter} setFilter={setFilter} filters={filters} wall /> : (!error && <SkeletonTable rows={8} />)}</>;
  const can = data?.sew, output = !!can?.canSew, job = panel?.kind === 'job' ? byStyle.get(panel.id) : undefined;
  return (
    <div className="fl-page">
      <Tools>
        {output && <Button variant="primary" onClick={() => openEntry('SEW')}>+ Output</Button>}{can?.canInput && <Button onClick={() => openEntry('INPUT')}>+ Input</Button>}{output && <Button onClick={() => setPanel({ kind: 'excel' })}>Excel</Button>}
        {publishedDay() && !data?.sew.liveDay && <b>Figures of {fmtDate(publishedDay())}</b>}<span className="spacer" />
        <Tabs<SewingTab> value={tab} onChange={setTab} items={[['lines', 'Lines'], ['hours', 'Hourly entry', missing.size], ['jobs', 'Jobs'], ['entries', 'Entries'], ['report', 'Report']]} />
        <Link className="nos-btn nos-btn-quiet" href={`/floor-display?${new URLSearchParams(Object.entries({ factory: filter.factory, floor: filter.floor }).filter(([, v]) => v))}`} target={targetScreen() ? undefined : '_blank'}>TV screen</Link>
      </Tools>
      <FilterRow>
        <Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <>{!hourly && <Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} />}<Text type="date" aria-label={hourly ? 'Day' : 'To'} value={dates.to} min={hourly ? undefined : dates.from} max={todayDhaka()} onText={(v) => v && setDates({ from: v < dates.from ? v : dates.from, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </FilterRow>
      <LoadError error={error} retry={load} />
      {!data || !rows ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'lines' && <LineList data={data.sew} all={all!} missing={missing} filter={filter} setFilter={setFilter} onLine={(line) => { setFilter({ ...filter, line }); setTab(output ? 'hours' : 'jobs'); }} />}
        {tab === 'hours' && <>
          <Day rows={rows} day={to} />
          {sheetRows ? <HourGrid rows={filterQuality(sheetRows, filter)} date={to} normalHours={data.ie.setting.normalHours} can={output} typed={typed} setTyped={setTyped} onSaved={saved} onCell={(ids) => { const row = entries?.find((e) => e.id === ids[ids.length - 1]); if (row) setPanel({ kind: 'reverse', row }); }} /> : <SkeletonTable rows={8} />}
        </>}
        {tab === 'jobs' && <Jobs rows={rows.jobs} all={all!.jobs} filter={filter} setFilter={setFilter} onOpen={(id) => setPanel({ kind: 'job', id })} />}
        {tab === 'entries' && <Entries rows={entries ? filterQuality(seen, filter) : null} full={(entries?.length || 0) >= MAX} onOpen={(row) => { if (row.process === 'SEW' ? data.sew.canSew : data.sew.canInput) setPanel({ kind: 'reverse', row: entries!.find((e) => e.id === row.id)! }); }} />}
        {tab === 'report' && <Report all={all!} filter={filter} setFilter={setFilter} limit={data.sew.dhuLimit} />}
      </>}
      {job && <JobPanel key={job.styleId} job={job} states={STATE} canSew={output} canInput={!!can?.canInput} onEntry={openEntry} onClose={close} />}
      {panel?.kind === 'entry' && <EntryPanel key={panel.process} process={panel.process} initial={panel.style} start={panel.start} lines={lineOptions} onClose={close} onSaved={saved} />}
      {panel?.kind === 'excel' && <ImportPanel processes={can?.canInput ? ['SEW', 'INPUT'] : ['SEW']} onClose={close} onSaved={saved} />}
      {panel?.kind === 'reverse' && <ReversePanel row={panel.row} onClose={close} onSaved={saved} />}
    </div>
  );
}

function Day({ rows, day }: { rows: Built; day: string }) {
  const t = totals(rows.rows), out = rejectPct(rows.flow);
  return <Kpis items={[{ label: `Output ${fmtDay(day)}`, value: t.output, unit: 'pcs', tone: 'green' }, { label: 'Target due', value: t.due, unit: 'pcs', tone: 'blue' }, { label: 'Achievement', value: showPct(t.achievement), tone: t.achievement === null ? 'blue' : toneOf(t.achievement) === 'done' ? 'green' : toneOf(t.achievement) === 'mid' ? 'amber' : 'red' }, { label: 'On the lines', value: sum(rows.waiting, (w) => Math.max(0, w.wip)), unit: 'pcs', tone: 'amber' }, { label: 'Reject', value: showPct(out), tone: 'red' }]} />;
}

const leftOf = (r: SewJob) => (r.state === 'DONE' ? 0 : Math.max(0, r.orderQty - r.sewn));
/** Every job against its line plan. */
function Jobs({ rows, all, filter, setFilter, onOpen }: { rows: SewJob[]; /** without the filter: a chart is added up without its own choice */ all: SewJob[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onOpen: (id: string) => void }) {
  const isLive = (r: SewJob) => r.state !== 'DONE', isOn = (r: SewJob) => r.wip > 0 || (isLive(r) && !!(r.input || r.sewn)), status = (...keys: SewJob['state'][]) => statusQuick<SewJob>(STATE, (r) => r.state, keys);
  const x = useCross<SewJob>([...status('LATE', 'BEHIND'), { key: 'ON', label: 'Started', tone: 'blue', test: isOn }, ...status('RUNNING', 'TO_START', 'NO_LINE', 'DONE'), { key: 'wip', label: 'On the lines', tone: 'amber', card: true, test: (r) => isOn(r) && r.wip > 0 }, { key: 'left', label: 'Left to sew', tone: 'blue', card: true, test: (r) => leftOf(r) > 0 }, { key: 'ready', label: 'Ready for input', tone: 'green', card: true, test: (r) => isLive(r) && r.ready > 0 }]);
  const seen = x.rows(rows, 'cards'), live = seen.filter(isLive), on = seen.filter(isOn), shown = useMemo(() => [...rows].sort((a, b) => Number(!(a.input || a.sewn)) - Number(!(b.input || b.sewn)) || (a.start || '9').localeCompare(b.start || '9')), [rows]);
  const columns = useMemo<GridColumn<SewJob>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 170, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor || '' }, { key: 'line', header: 'Line', width: 80, value: (r) => r.lineName || '' },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'input', header: 'Input', width: 85, numeric: true, total: true, value: (r) => r.input }, { key: 'sewn', header: 'Sewn', width: 85, numeric: true, total: true, value: (r) => r.sewn }, { key: 'wip', header: 'On line', width: 95, numeric: true, total: true, value: (r) => r.wip }, { key: 'left', header: 'Left to sew', width: 115, numeric: true, total: true, value: (r) => Math.max(0, r.orderQty - r.sewn) }, { key: 'ready', header: 'Ready', width: 85, numeric: true, total: true, value: (r) => r.ready },
    { key: 'behind', header: 'Behind plan', width: 110, numeric: true, total: true, value: (r) => r.behind, render: (r) => <Red on={r.behind > 0}>{fmtNum(r.behind)}</Red> }, { key: 'dailyTarget', header: 'Target / day', width: 110, numeric: true, value: (r) => r.dailyTarget || '' }, { key: 'rate', header: 'Output / day', width: 115, numeric: true, value: (r) => r.rate ?? '' },
    { key: 'start', header: 'Plan start', width: 95, value: (r) => fmtDate(r.start) }, { key: 'finish', header: 'Plan finish', width: 100, value: (r) => fmtDate(r.finish) }, { key: 'started', header: 'Started', width: 95, value: (r) => fmtDate(r.started) }, { key: 'forecast', header: 'Expected end', width: 118, value: (r) => fmtDate(r.forecast), render: (r) => <Red on={r.state === 'LATE'}>{fmtDate(r.forecast)}</Red> }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], []);
  const fx = useFxScope(), late = seen.filter((r) => r.state === 'LATE'), ofFloor = useMemo(() => filterQuality<SewJob>(all, filter, 'floor'), [all, filter]);
  const of = (...states: SewJob['state'][]) => (r: SewJob) => (states.includes(r.state) ? leftOf(r) : 0), byFloor = barsBy(x.rows(ofFloor), (r) => r.floor, [['blue', of('RUNNING', 'TO_START', 'NO_LINE')], ['amber', of('BEHIND')], ['red', of('LATE')]], { none: 'No line planned', keep: filter.floor });
  return <>
    <Kpis {...x.cards} items={[{ label: 'On the lines', value: sum(on, (r) => r.wip), unit: `pcs · ${fmtNum(on.filter((r) => r.wip > 0).length)} jobs`, tone: 'amber', pick: 'wip' }, { label: 'Left to sew', value: sum(live, (r) => Math.max(0, r.orderQty - r.sewn)), unit: `pcs · ${fmtNum(live.length)} jobs`, tone: 'blue', pick: 'left' }, { label: 'Late for shipment', value: sum(late, leftOf), unit: `pcs · ${fmtNum(late.length)} jobs`, tone: 'red', pick: 'LATE' }, { label: 'Ready for input', value: sum(live, (r) => r.ready), unit: 'pcs', tone: 'green', pick: 'ready' }]} />
    <div className="sh-band" {...fx}>
      <NameTable title="Left to sew, pcs" items={byFloor} picked={filter.floor} onPick={(id) => setFilter({ ...toggle(filter, 'floor', id), line: '' })} rows={[['In time', (r) => fmtNum(r.parts[0][0])], ['Behind', (r) => fmtNum(r.parts[1][0]), 'amber'], ['Late for shipment', (r) => fmtNum(r.parts[2][0]), 'red'], ['Jobs', (r) => (r.sub || '').replace(/ jobs?$/, '')]]} />
    </div>
    <DataGrid storageKey="sewing-jobs" exportName="sewing-jobs" {...x.table(shown)} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No job here" quickBase={isLive} />
  </>;
}

function Entries({ rows, full, onOpen }: { rows: EntryLine[] | null; full: boolean; onOpen: (r: EntryLine) => void }) {
  const columns = useMemo<GridColumn<EntryLine>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'process', header: 'Process', width: 130, value: (r) => PROCESS[r.process]?.label }, { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor || '' }, { key: 'entryLine', header: 'Line', width: 80, value: (r) => r.lineName || '' }, { key: 'hour', header: 'Hour', width: 80, align: 'right', value: (r) => r.hour ?? '' },
    { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'qty', header: 'Qty', width: 90, numeric: true, total: true, value: (r) => r.qty }, { key: 'rejectQty', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.rejectQty }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
    { key: 'state', header: 'Status', width: 110, value: (r) => (r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'), render: (r) => <Badge tone={r.reversalOfId ? 'mid' : r.reversed ? 'quiet' : 'done'}>{r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'}</Badge> },
  ], []);
  return <DataGrid storageKey="sewing-entries" exportName="sewing-entries" rows={rows || []} columns={columns} rowKey={(r) => r.id} loading={!rows} emptyText="No entry in this period" toolbarLeft={full ? <Badge tone="mid">Newest {fmtNum(MAX)} entries</Badge> : undefined} onRowClick={(r) => { if (!r.reversalOfId && !r.reversed) onOpen(r); }} />;
}

const BY: [By, string][] = [['date', 'Day'], ['factory', 'Factory'], ['line', 'Line'], ['floor', 'Floor'], ['job', 'Job'], ['buyer', 'Buyer']];
/** Output against target, efficiency, rejects and DHU, added up in the way that is asked. */
function Report({ all, filter, setFilter, limit }: { all: Built; filter: QualityFilter; setFilter: (f: QualityFilter) => void; limit: number }) {
  const [by, setBy] = useScreenState<By>('SewingWorkspace.Report.by', 'date'), x = useCross<{ date: string }>([], { date: { of: (r) => r.date, name: fmtDate } }), day = x.chart('date');
  const cuts = useMemo(() => ({ all: cut(all, filter), floor: cut(all, filter, 'floor'), list: cut(all, filter, by === 'date' || by === 'job' ? undefined : by) }), [all, filter, by]), left = (b: Built, skip = ''): Built => ({ ...b, rows: x.rows(b.rows, skip), flow: x.rows(b.flow, skip), checks: x.rows(b.checks, skip) });
  const rows = left(cuts.all), list = report(left(cuts.list, by === 'date' ? 'date' : ''), by), t = totals(rows.rows), reject = rejectPct(rows.flow), dhu = dhuPct(rows.checks), days = report(left(cuts.all, 'date'), 'date').reverse();
  const hours = (() => { const m = new Map<number, number>(); for (const r of rows.rows) for (const [h, q] of Object.entries(r.hours)) m.set(Number(h), (m.get(Number(h)) || 0) + q); return [...m].sort((a, b) => a[0] - b[0]).map(([hour, output]) => ({ hour: `Hour ${hour}`, output })); })();
  const floors = [...group(left(cuts.floor).rows, (r) => r.floor)].map(([floor, l]) => { const s = totals(l); return { floor, output: s.output, due: s.due }; }).sort((a, b) => a.floor.localeCompare(b.floor));
  // a click on a line of the table chooses it for the whole page, as a click on a bar does
  const idOf = (r: ReportRow) => (r.id === '—' || by === 'job' ? '' : r.id), chosen = by === 'date' ? day.picked : by === 'job' ? '' : filter[by], pick = (r: ReportRow) => { const id = idOf(r); if (!id) return; if (by === 'date') day.onPick(id); else if (by === 'factory') setFilter(inFactory(filter, chosen === id ? '' : id)); else if (by === 'floor') setFilter({ ...toggle(filter, by, id), line: '' }); else if (by !== 'job') setFilter(toggle(filter, by, id)); };
  const head: Record<By, GridColumn<ReportRow>[]> = {
    date: [{ key: 'date', header: 'Date', width: 100, value: (r) => fmtDate(r.date) }], factory: [{ key: 'factory', header: 'Factory', width: 160, value: (r) => r.factory || 'No factory' }], line: [{ key: 'line', header: 'Line', width: 90, value: (r) => r.line }, { key: 'floor', header: 'Floor', width: 140, value: (r) => r.floor }], floor: [{ key: 'floor', header: 'Floor', width: 160, value: (r) => r.floor || 'No line' }],
    job: [{ key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: jobText }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }], buyer: [{ key: 'buyer', header: 'Buyer', width: 160, value: (r) => r.buyer || 'No buyer' }],
  };
  const columns: GridColumn<ReportRow>[] = [...head[by],
    { key: 'input', header: 'Input', width: 90, numeric: true, total: true, value: (r) => r.input }, { key: 'due', header: 'Target due', width: 105, numeric: true, total: true, value: (r) => r.due || '' }, { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (r) => r.output }, { key: 'reached', header: 'Reached', width: 95, align: 'right', value: (r) => (r.achievement === null ? '' : showPct(r.achievement)), render: (r) => (r.achievement === null ? '' : <b style={{ color: `var(--nos-${INK[toneOf(r.achievement)]})` }}>{showPct(r.achievement)}</b>) },
    { key: 'eff', header: 'Efficiency', width: 100, align: 'right', value: (r) => (r.efficiency === null ? '' : showPct(r.efficiency)) }, { key: 'lines', header: 'Lines', width: 75, numeric: true, value: (r) => r.lines }, { key: 'reject', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.reject }, { key: 'rejectPct', header: 'Reject %', width: 90, align: 'right', value: (r) => (r.rejectPct === null ? '' : showPct(r.rejectPct)) },
    { key: 'checked', header: 'Checked', width: 90, numeric: true, total: true, value: (r) => r.checked || '' }, { key: 'dhu', header: 'DHU', width: 80, align: 'right', value: (r) => (r.dhu === null ? '' : showPct(r.dhu)), render: (r) => (r.dhu === null ? '' : <Red on={r.dhu >= limit}>{showPct(r.dhu)}</Red>) },
  ];
  const both: [string, string, string][] = [['due', 'Target due', '#94a3b8'], ['output', 'Output', '#16a34a']];
  return <>
    <Kpis items={[{ label: 'Output', value: t.output, unit: `pcs · target ${fmtNum(t.due)}`, tone: 'blue' }, { label: 'Target reached', value: showPct(t.achievement), tone: toneOf(t.achievement) === 'due' ? 'red' : toneOf(t.achievement) === 'mid' ? 'amber' : 'green' }, { label: 'Efficiency', value: showPct(t.efficiency), tone: 'blue' }, { label: 'DHU', value: showPct(dhu), unit: reject === null ? undefined : `reject ${showPct(reject)}`, tone: dhu !== null && dhu >= limit ? 'red' : 'green' }]} />
    {days.length > 0 && <div className="ct-charts">{days.length > 1 ? <ColumnChart title="Output by day (pcs)" rows={days} x="date" name={fmtDay} bars={both} {...day} /> : <ColumnChart title="Output by hour (pcs)" rows={hours} x="hour" name={(v) => v.replace('Hour ', '')} bars={[['output', 'Output', '#16a34a']]} />}<ColumnChart title="Output by floor (pcs)" rows={floors} x="floor" bars={both} picked={filter.floor} onPick={(id) => setFilter({ ...toggle(filter, 'floor', id), line: '' })} /></div>}
    <Tools><Tabs<By> value={by} onChange={setBy} items={BY} /></Tools>
    <DataGrid key={by} storageKey={`sewing-report-${by}`} exportName={`sewing-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={chosen || undefined} onRowClick={by === 'job' ? undefined : pick} emptyText="Nothing sewn in this period" />
  </>;
}
