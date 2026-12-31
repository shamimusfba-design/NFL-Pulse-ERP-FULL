'use client';
import { useScreenState } from '../../lib/screens';
import { HasTa, isTa, TaPick } from '../../lib/ta';
import { TaList } from '../planning/TaSelect';
import { monthOf, monthText, weekText } from '../../lib/week';
import { DateInput } from '../ui/DateInput';
import { displayJobNo, jobWithBuyer, jobSearch } from '../../lib/display';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Card as BatchCard, cutLines, dyeChoices, EntryRow, flowOf, isDyed, isOpen, Line, linesOf, within } from '../../lib/dyeing';
import { fmtDate } from '../../lib/format';
import { isFiltered, QualityFilter, weekOf, startFilter } from '../../lib/quality';
import { isSoon, Quick, QuickTone, statusQuick } from '../../lib/quick';
import DyeBoard, { readyKg } from '../dyeing/DyeBoard';
import { CapacityPanel, DyeReport, Entries, EntryDetail, ENTRY_NAME, ImportPanel } from '../dyeing/DyeLists';
import { programColumns, Schedule } from '../dyeing/program';
import { PageActions } from '../shell/PageTabs';
import DyeSheet, { EMPTY_SHEET, Sheet } from '../dyeing/DyeSheet';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { useList } from '../../lib/list-store';
import { Alert, Button, Choice, DataGrid, Figures, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast, FilterRow, useCross, useFresh } from '../ui';
import { FilterBar, Selects, usePeriod } from '../yarnknit/shared';
import { Batch, buyerOf, colourGroup, colourKnown, DyeLot, DyeRow, dyeingRows, greigeToDye, Machine, makeBatch, okLots, PROCESSES, suggestBatches } from './desk';
import { batchNo, lotKey, NO_BATCH, PARTS, partsNeeded, recordOf, worstOf } from '../../lib/dye-lots';
import { LAB_TESTS, lastNeeds, testName } from '../../lib/lab-tests';
import { api } from '../../lib/api';
import { Files } from '../sample/Files';
import { JobFile, REPORT_KIND } from '../sample/sample';
import '../quality/quality.css';
import { Tools, Facts, Field, kg, Kpis, LinePicker, LoadError, N, newId, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, useDesk } from './kit';

type Row = Record<string, any>;
type Desk = ReturnType<typeof useDesk<Row[]>>;
type P = { desk: Desk; onClose: () => void; onDone: (text: string) => void };
const STATUS: StatusMap = { 'Plan pending': ['Plan pending', 'red'], 'Loading pending': ['Loading pending', 'amber'], 'WO pending': ['Work order pending', 'amber'], 'WO approval': ['Work order approval', 'amber'], 'Not sent': ['Not sent', 'amber'], Batched: ['Batched', 'blue'], 'In process': ['In process', 'blue'], 'At subcontract': ['At subcontract', 'blue'], 'QC pending': ['At QC', 'amber'], 'Partly delivered': ['Partly delivered', 'blue'], Delivered: ['Delivered', 'green'], Item: ['Item', null], 'No quantity': ['No quantity', null] };
const DIP: StatusMap = { 'Not recorded': ['Not recorded', null], Submitted: ['Submitted', 'amber'], Approved: ['Approved', 'green'], Rejected: ['Rejected', 'red'] };
const RESULT: StatusMap = { 'Not recorded': ['Not done', null], Pass: ['Pass', 'green'], Fail: ['Fail', 'red'], Retest: ['Retest', 'amber'], Hold: ['Hold', 'amber'], RFT: ['RFT', 'green'], NRFT: ['NRFT', 'red'] };
const WO: StatusMap = { 'Awaiting approval': ['Waiting for approval', 'amber'], Approved: ['Approved', 'green'], Cancelled: ['Cancelled', 'red'] };
const ENTRY: { t: string; label: string; role: string }[] = ['dye', 'drcv', 'psend', 'prcv', 'offer', 'dlv', 'grcv', 'giss', 'gsub'].map((t) => ({ t, label: ENTRY_NAME[t], role: t.startsWith('g') ? 'Greige Store' : 'Dyeing Production' }));
const lotName = (l: { b: string }) => l.b || 'No batch no.';
const lineText = (r: DyeRow) => `${jobWithBuyer(r.job, r.buyer)} · ${r.colour}`;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
const num = <T,>(key: string, header: string, f: (r: T) => number, width = 100): GridColumn<T> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f(r)), render: (r) => kg(f(r)) });
const text = <T extends Row>(key: string, header: string, width = 110, f?: (r: T) => string): GridColumn<T> => ({ key, header, width, value: f || ((r) => r[key] || '') });
const date = <T extends Row>(key: string, header: string): GridColumn<T> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(r[key]) : '') });
const stat = <T extends Row>(key: string, header: string, map: StatusMap, width = 115): GridColumn<T> => ({ key, header, width, value: (r) => statusText(map, r[key]), render: (r) => <Status map={map} value={r[key]} /> });

function useDyeing() {
  const desk: Desk = useDesk('/dyeing');
  const s: Row = useMemo(() => Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data])), [desk.state]);
  const rows = useMemo(() => (desk.boot ? dyeingRows(desk.boot.lines, s, desk.boot.sms || {}, desk.boot.asOf) : []), [desk.boot, s]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  return { desk, s, rows, byId, machines: (desk.boot?.machines || []) as Machine[], loading: !desk.boot && !desk.error };
}

export default function DyeingWorkspace() { return <Shell title="Dyeing"><ToastProvider><Suspense fallback={<SkeletonTable rows={8} />}><Dyeing /></Suspense></ToastProvider></Shell>; }
/** The screens of this page: ?view of the address, as in lib/navigation.ts. Empty is the program. */
const VIEWS = ['', 'entry', 'machines', 'orders', 'entries', 'report', 'board'] as const;
type View = (typeof VIEWS)[number];
type Open = { kind: 'entry' | 'import' | 'capacity' } | { kind: 'line'; id: string } | { kind: 'wo'; row: Row } | { kind: 'batch'; batch?: Batch; m?: string; d?: string } | { kind: 'saved'; entry: EntryRow };
const PROGRAM: GridColumn<Line>[] = programColumns(stat('status', 'Status', STATUS, 145), ([{ key: 'late', header: 'Late (days)', width: 95, numeric: true, value: (r) => r.late || '' }, date('ship', 'Shipment'), stat('labdip', 'Lab dip', DIP), stat('test', 'Lab test', RESULT, 95), stat('inspection', 'Inspection', RESULT, 100), { ...num<Line>('offered', 'At QC (kg)', (r) => r.offered, 95), render: (r) => (r.offered > 0.5 ? kg(r.offered) : '') }] as GridColumn<Line>[]));
const WO_COLUMNS: GridColumn<Row>[] = [text('job', 'Job', 150), text('no', 'Work order', 130), date('at', 'Date'), text('fac', 'Factory', 130), text('proc', 'Process', 170, (r) => (r.proc || []).map((p: string) => PROCESSES.find(([k]) => k === p)?.[1] || p).join(', ')), { key: 'lines', header: 'Colours', width: 85, numeric: true, value: (r) => (r.rows || []).length }, num('kg', 'Quantity', (r) => N(r.kg)), stat('st', 'Status', WO, 150)];
/** Fabric left to deliver, the lines that a planner or the floor has to act on first. */
const quickOf = (today: string): Quick<Line>[] => [
  { key: 'late', label: 'Late', tone: 'red', test: (r) => isOpen(r) && !!r.late }, { key: 'soon', label: 'T&A end in 7 days', tone: 'amber', test: (r) => isOpen(r) && isSoon(r.tpe, today, 7) },
  ...statusQuick<Line>(STATUS as Record<string, [string, QuickTone]>, (r) => r.status, ['Plan pending', 'Loading pending']),
  { key: 'ready', label: 'Ready to load', tone: 'green', test: (r) => isOpen(r) && readyKg(r) > 0.5 }, { key: 'qc', label: 'At QC', tone: 'amber', test: (r) => r.offered > 0.5 },
];
function Dyeing() {
  const { show } = useToast(), { desk, s, rows, byId, machines: every, loading } = useDyeing(), boot = desk.boot as any, { load } = desk;
  const asked = useSearchParams().get('view') as View, view: View = VIEWS.includes(asked) ? asked : '', day = usePeriod(), span = usePeriod('month'), period = view === 'board' ? day : span, [plan, setPlan] = useScreenState<'week' | 'list'>('DyeingWorkspace.Dyeing.plan', 'week'), [open, setOpen] = useState<Open | null>(null), [error, setError] = useState(''), [from, setFrom] = useScreenState('DyeingWorkspace.Dyeing.from', todayDhaka()), [filter, setFilter] = useScreenState<QualityFilter>('DyeingWorkspace.Dyeing.filter', startFilter), [sheet, setSheet] = useState<Sheet>(EMPTY_SHEET);
  useFresh(load);
  const close = useCallback(() => setOpen(null), []);
  const done = (t: string) => { show(t); setOpen(null); }, reload = async (t: string) => { done(t); await load(); };
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f(); } catch (e: any) { setError(e.message); } };
  const today: string = boot?.today || todayDhaka(), reportDate: string = boot?.reportDate || boot?.asOf || '', machines = useMemo(() => every.filter((m: any) => !m.off), [every]);
  const batches: BatchCard[] = useMemo(() => s.batches || [], [s]), wos: Row[] = useMemo(() => [...(s.wos || [])].reverse(), [s]), ent = useMemo(() => s.ent || {}, [s]);
  const lines = useMemo(() => linesOf(rows, ent, boot?.jobs || {}, today), [rows, ent, boot, today]), lineById = useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines]), pool = useMemo(() => dyeChoices(lines), [lines]);
  const cut = useMemo(() => cutLines(lines, filter), [lines, filter]), wide = useMemo(() => (filter.line ? cutLines(lines, { ...filter, line: '' }) : cut), [lines, filter, cut]), ids = useMemo(() => new Set(cut.map((l) => l.id)), [cut]), found = isFiltered(filter);
  /** What is still to do stands first, by the end of its T&A. */
  const table = useMemo(() => [...cut].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (isOpen(a) ? (a.tpe || '9').localeCompare(b.tpe || '9') : 0)), [cut]);
  const flow = useMemo(() => within(flowOf(cut, ent), period.from, period.to), [cut, ent, period.from, period.to]);
  const quick = useMemo(() => quickOf(today), [today]), x = useCross<Line>(quick), seen = view === '' ? x.rows(cut, 'cards') : cut;
  const active = seen.filter(isOpen), late = active.filter((l) => l.late), waiting = active.filter((l) => l.status === 'Loading pending'), ready = active.filter((l) => readyKg(l) > 0.5), orders = found ? wos.filter((w) => (w.rows || []).some((id: string) => ids.has(id))) : wos;
  const batched = useMemo(() => new Set(batches.filter((b) => b.conf && b.d <= today && !isDyed(b, ent)).flatMap((b) => b.parts.map((p) => p.i))), [batches, ent, today]);
  const planned = useMemo(() => batches.flatMap((b) => b.parts.filter((p) => !found || ids.has(p.i))), [batches, found, ids]);
  const planner = desk.can('Dyeing Planner'), producer = desk.can('Dyeing Production', 'Dyeing Planner');

  const suggest = () => run(async () => {
    let made = 0, left = 0;
    await desk.save((x) => { const r = suggestBatches(rows, x.batches || [], machines, x.set || {}, today, () => `b${newId()}`); made = r.made.length; left = r.unplaced; if (!made) throw new Error(left > 0.5 ? 'No free machine slot for the ready colours in the next days' : 'No colour is ready: lab dip approved, greige in store and planned in-house'); return { batches: [...(x.batches || []), ...r.made] }; });
    show(`${made} ${made === 1 ? 'batch' : 'batches'} added${left > 0.5 ? `, ${kg(left)} kg did not fit` : ''}`);
  });
  const move = (id: string, m: string, d: string) => run(async () => { await desk.save((x) => ({ batches: x.batches.map((b: Batch) => (b.id === id ? { ...b, m, d } : b)) })); show('Batch moved'); });
  const line = open?.kind === 'line' ? lineById.get(open.id) : null;
  const dated = ['board', 'entries', 'report'].includes(view);
  const selects = <Selects ta={{ step: 'dyeing', own: true }} pool={pool} filter={filter} setFilter={setFilter} extra={[['floor', 'Dyeing factory', 'All factories'], ['line', 'Stage', 'All stages']]} />;
  const figures = <Figures {...(view === '' ? x.cards : {})} items={[['To deliver', sum(active, (r) => r.balance), 'kg'], ['Late', sum(late, (r) => r.balance), 'kg', 'balance', 'late'], ['Ready to load', sum(ready, (r) => readyKg(r)), 'kg', 'mid', 'ready'], ['At QC', sum(seen, (r) => r.offered), 'kg', 'mid', 'qc']]} />;

  return (
    <div className="fl-page">
      <PageActions>
        {view === 'machines' && desk.can('Dyeing Planner', 'Management') && <Button onClick={() => setOpen({ kind: 'capacity' })}>Capacity</Button>}
        {view === 'machines' && planner && <><Button onClick={suggest}>Auto plan</Button><Button onClick={() => setOpen({ kind: 'batch' })}>+ Batch</Button></>}
        {view === '' && planner && <Button onClick={() => setOpen({ kind: 'import' })}>Import</Button>}
        {desk.can('Dyeing Production', 'Greige Store', 'Dyeing Planner') && <Button variant="primary" onClick={() => setOpen({ kind: 'entry' })}>+ Entry</Button>}
      </PageActions>
      <LoadError error={desk.error} retry={load} /><LoadError error={error} retry={() => setError('')} />
      <FilterBar filter={filter} setFilter={setFilter} hint="Job, colour, fabric or batch" after={dated && period.dates}>{dated && period.pick}{selects}</FilterBar>
      {loading ? <SkeletonTable rows={8} /> : boot && <>
        {view === '' && <DataGrid storageKey="dyeing-program-2" exportName="dyeing-program" {...x.table(table)} columns={PROGRAM} rowKey={(r) => r.id} frozenColumns={2} top={figures} emptyText="No dyeing lines" onRowClick={(row) => row.status !== 'Item' && setOpen({ kind: 'line', id: row.id })} />}
        {view === 'board' && <DyeBoard lines={cut} pool={wide} flow={flow} machines={machines} batches={batches} ent={ent} rules={s.set || {}} today={today} reportDate={reportDate} period={period.label} filter={filter} setFilter={setFilter} filters={<>{period.pick}{selects}</>} onLine={(l) => l.status !== 'Item' && setOpen({ kind: 'line', id: l.id })} onBatch={(o) => setOpen({ kind: 'batch', ...o })} canPlan={planner} />}
        {view === 'entry' && (producer ? <DyeSheet rows={cut} all={lines} today={today} batched={batched} sheet={sheet} setSheet={setSheet} onSaved={(t) => { show(t); load(); }} /> : <Alert tone="info">Day entry is for Dyeing Production and the Dyeing Planner</Alert>)}
        {view === 'machines' && <>
          <Tools><Tabs value={plan} onChange={setPlan} items={[['week', 'Week plan'], ['list', 'Schedule', planned.length]]} />{plan === 'week' && <WeekPick from={from} setFrom={setFrom} />}<span className="spacer" />{figures}</Tools>
          {plan === 'week' ? <Board machines={machines} batches={batches} byId={byId} ent={ent} today={today} show={found ? ids : null} from={from} canPlan={planner} onOpen={(o) => setOpen({ kind: 'batch', ...o })} onMove={move} />
            : <Schedule batches={batches} byId={lineById} ent={ent} show={found ? ids : null} onOpen={(batch) => setOpen({ kind: 'batch', batch })} />}
        </>}
        {view === 'orders' && <DataGrid storageKey="dyeing-wo" exportName="dyeing-work-orders" rows={orders} columns={WO_COLUMNS} rowKey={(r) => r.no} emptyText="No work orders yet" onRowClick={(row) => setOpen({ kind: 'wo', row })} />}
        {view === 'entries' && <Entries lines={cut} ent={ent} rev={s.rev || {}} from={period.from} to={period.to} onOpen={(entry) => setOpen({ kind: 'saved', entry })} />}
        {view === 'report' && <DyeReport flow={flow} lines={cut} from={period.from} to={period.to} />}
        {open?.kind === 'entry' && <EntryPanel desk={desk} rows={rows} today={today} onClose={close} onDone={reload} />}
        {line && <LinePanel key={line.id} desk={desk} s={s} row={line} rows={rows} onClose={close} onDone={done} />}
        {open?.kind === 'wo' && <WorkOrderPanel desk={desk} wo={open.row} byId={byId} onClose={close} onDone={done} />}
        {open?.kind === 'batch' && <BatchPanel desk={desk} s={s} rows={rows} byId={byId} machines={machines} batch={open.batch} at={{ m: open.m, d: open.d }} today={today} onClose={close} onDone={done} onReload={reload} />}
        {open?.kind === 'saved' && <EntryDetail entry={open.entry} can={desk.can(ENTRY.find((e) => e.t === open.entry.t)?.role || '', 'Dyeing Planner')} onClose={close} onDone={reload} />}
        {open?.kind === 'import' && <ImportPanel last={s.rep} today={today} onClose={close} onDone={reload} />}
        {open?.kind === 'capacity' && <CapacityPanel machines={every} rules={s.set || {}} canRules={planner} save={desk.save} onClose={close} onDone={reload} />}
      </>}
    </div>
  );
}

const dayAfter = (d: string, k: number) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
function WeekPick({ from, setFrom }: { from: string; setFrom: (d: string) => void }) {
  return <><Button size="sm" aria-label="Earlier" onClick={() => setFrom(dayAfter(from, -7))}>‹</Button><DateInput className="fl-input" aria-label="From" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /><Button size="sm" aria-label="Later" onClick={() => setFrom(dayAfter(from, 7))}>›</Button></>;
}
function Board({ machines, batches, byId, ent, today, show, from, canPlan, onOpen, onMove }: { machines: Machine[]; batches: BatchCard[]; byId: Map<string, DyeRow>; ent: Record<string, any[]>; today: string; /** the lines that the filter has found */ show: Set<string> | null; from: string; canPlan: boolean; onOpen: (o: { batch?: Batch; m?: string; d?: string }) => void; onMove: (id: string, m: string, d: string) => void }) {
  const [over, setOver] = useState(''); const [drag, setDrag] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => dayAfter(from, i));
  return (
    <>
      <div className="fb-board">
        <div className="fb-row fb-head"><div className="fb-name">Machine</div>{days.map((d) => { const l = batches.filter((b) => b.d === d); return <div className="fb-day" style={{ minHeight: 0 }} key={d}><b style={{ fontSize: 13 }}>{fmtDate(d)}</b><small style={{ color: 'var(--nos-ink-3)' }}>{kg(sum(l, (b) => b.kg))} kg</small></div>; })}</div>
        {machines.map((m) => <div className="fb-row" key={m.id}><div className="fb-name">{m.id}<small>{kg(m.cap)} kg</small></div>
          {days.map((d) => <div key={d} className={`fb-day${over === m.id + d ? ' over' : ''}`} onDoubleClick={() => canPlan && onOpen({ m: m.id, d })} onDragOver={(e) => { e.preventDefault(); if (over !== m.id + d) setOver(m.id + d); }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); if (drag) onMove(drag, m.id, d); setDrag(''); }}>
            {batches.filter((b) => b.m === m.id && b.d === d).map((b) => <button type="button" key={b.id} className={`fb-batch${b.conf ? ' ok' : ''}${isDyed(b, ent) ? ' done' : b.d < today ? ' behind' : ''}${show && !b.parts.some((p) => show.has(p.i)) ? ' is-dim' : ''}`} draggable={canPlan && !b.conf} onDragStart={(e) => { setDrag(b.id); e.dataTransfer.setData('text/plain', b.id); }} onClick={() => onOpen({ batch: b })}><b>{b.c}</b>{kg(b.kg)} kg · {Math.round((b.kg / m.cap) * 100)}%{b.jobs > 1 ? ` · ${b.jobs} jobs` : ` · ${byId.get(b.parts[0]?.i)?.job || ''}`}{isDyed(b, ent) ? ' · dyed' : b.d < today ? <span className="fb-late"> · not dyed</span> : b.tpe && b.d > b.tpe && <span className="fb-late"> · late</span>}</button>)}
          </div>)}</div>)}
      </div>
    </>
  );
}

function EntryPanel({ desk, rows, today, onClose, onDone }: P & { rows: DyeRow[]; today: string }) {
  const allowed = ENTRY.filter((e) => desk.can(e.role, 'Dyeing Planner'));
  const [l, setL] = useState<DyeRow | null>(null), [ref] = useState(newId);
  const [f, setF] = useState({ t: allowed[0]?.t || 'dye', d: todayDhaka(), q: '', f: '', k: 'aop', b: '', lot: '', ch: '', body: '', lrib: '', sj: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const row = l && (rows.find((r) => r.id === l.id) || l), dlv = f.t === 'dlv', split = dlv || (['dye', 'drcv'].includes(f.t) && Boolean(row) && partsNeeded(row!.need).length > 1), lots = !row ? [] : dlv ? okLots(row) : f.t === 'offer' ? row.lots.filter((x) => x.open) : [], lot = lots.find((x) => (x.b || NO_BATCH) === f.lot) || (lots.length === 1 ? lots[0] : null), blocked = dlv && row && !lots.length;
  const save = async () => {
    const parts = { body: N(f.body), lrib: N(f.lrib), sj: N(f.sj) }, q = split ? parts.body + parts.lrib + parts.sj : N(f.q), one = row && partsNeeded(row.need)[0];
    if (!(q > 0)) throw new Error('Enter the kg');
    const r = await post('/dyeing/entries', { date: f.d, ref, rows: [{ lineId: row!.id, t: f.t, q, ...(['gsub', 'psend'].includes(f.t) ? { f: f.f.trim() } : {}), ...(['psend', 'prcv'].includes(f.t) ? { k: f.k } : {}), ...(['dye', 'drcv'].includes(f.t) ? { b: f.b.trim(), ...(split ? {} : one ? { [one.id]: q } : {}) } : {}), ...(lots.length ? { b: lot!.b || NO_BATCH } : {}), ...(split ? parts : {}), ...(dlv ? { ch: f.ch.trim() } : {}) }] });
    onDone(`${lineText(row!)}: ${kg(q)} kg saved${!dlv ? '' : r.lost?.length ? '. Not on the list of the finished fabric store, enter the challan there' : '. The finished fabric store has the challan'}`);
  };
  return (
    <SidePanel title="Dyeing entry" onClose={onClose} disabled={!l || Boolean(blocked) || (lots.length > 0 && !lot)} onSave={save}>
      <LinePicker rows={rows.filter((r) => !['Item', 'No quantity'].includes(r.status))} value={l} onPick={(r) => { setL(r); if (r) setF((x) => ({ ...x, b: '', lot: '' })); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.f || ''} · ${kg(r.balance)} kg balance`} />
      {row && <>
        <Field label="Entry" wide><Pick value={f.t} onText={set('t')} options={allowed.map((e) => [e.t, e.label])} /></Field>
        <Facts rows={[['Required', `${kg(row.required)} kg`], ['Greige', `${kg(row.greige)} kg`], ['Dyed', `${kg(row.dyed)} kg`], ['At QC', `${kg(row.offered)} kg`], ['Delivered', `${kg(row.delivered)} kg`], ['Balance', `${kg(row.balance)} kg`], ...shortFacts(row)]} />
        <Lots lots={row.lots} />
        {blocked ? <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>No batch of this colour has a lab test pass and an inspection pass</div> : <>
          {lots.length > 1 && <Field label="Batch" wide><Pick required value={f.lot} empty="Select" onText={set('lot')} options={lots.map((x) => [x.b || NO_BATCH, `${lotName(x)} · ${kg(x.left)} kg`])} /></Field>}
          <Field label="Date"><Text type="date" required max={today} value={f.d} onText={set('d')} /></Field>
          {dlv && <Field label="Challan no."><Text required value={f.ch} onText={set('ch')} /></Field>}
          {split ? PARTS.map((p) => <Field key={p.id} label={`${p.name} (kg)`}><Num value={f[p.id]} onText={set(p.id)} /></Field>) : <Field label="Quantity (kg)"><Num required value={f.q} onText={set('q')} /></Field>}
          {['dye', 'drcv'].includes(f.t) && <Field label="Batch no."><Text value={f.b} onText={set('b')} /></Field>}
          {['psend', 'prcv'].includes(f.t) && <Field label="Process"><Pick value={f.k} onText={set('k')} options={PROCESSES.slice(1)} /></Field>}
          {['gsub', 'psend'].includes(f.t) && <Field label="Factory"><Choice list={f.t === 'gsub' ? 'SUPPLIER_DYEING' : 'SUPPLIER_FABRIC_FINISH'} required value={f.f} onText={set('f')} /></Field>}
        </>}
      </>}
    </SidePanel>
  );
}
/** Balance of body, rib and single jersey, when the line has more than one of them. */
const shortFacts = (r: DyeRow): [string, React.ReactNode][] => (partsNeeded(r.need).length > 1 ? partsNeeded(r.need).map((p) => [`${p.name} balance`, `${kg(r.short[p.id])} of ${kg(r.need[p.id])} kg`]) : []);
/** The batches of a colour with what is left of each and its results. */
function Lots({ lots }: { lots: DyeLot[] }) {
  if (!lots.length) return null;
  return <><h3 className="fb-h fl-wide">Batches</h3>{lots.map((l) => <div className="fl-job fl-wide dy-lot" key={l.b}><span>{lotName(l)}<br /><small>Lab <Status map={RESULT} value={l.test} /> Inspection <Status map={RESULT} value={l.inspection} />{l.release && ' Released'}</small></span><b>{kg(l.left)} of {kg(l.dyed)} kg left</b></div>)}</>;
}
function LinePanel({ desk, s, row, rows, onClose, onDone }: P & { s: Row; row: DyeRow; rows: DyeRow[] }) {
  const open = ['Plan pending', 'WO pending', 'Loading pending'].includes(row.status) && !row.allocated && !s.rowWo?.[row.id];
  const canPlan = open && desk.can('Dyeing Planner');
  const others = rows.filter((r) => r.id !== row.id && r.job === row.job && r.b === row.b && r.status === 'Plan pending');
  const [route, setRoute] = useState(row.route || ''); const [fac, setFac] = useState(row.factory === 'NFL' ? '' : row.factory); const [proc, setProc] = useState<string[]>([]); const [all, setAll] = useState(others.length > 0);
  const [hold, setHold] = useState<string>(s.hold?.[row.id]?.rs || ''), problems = useList('DYE_PROBLEM', [s.hold?.[row.id]?.rs]); const [note, setNote] = useState<string>(s.hold?.[row.id]?.n || '');
  const [cond, setCond] = useState(''), [pick, setPick] = useState(''), stuck = row.lots.filter((l) => l.open && !l.ok), one = stuck.find((l) => (l.b || NO_BATCH) === pick) || (stuck.length === 1 ? stuck[0] : null);
  const canHold = desk.can('Dyeing Planner', 'Dyeing Production', 'Finishing QC', 'Testing Lab'), canRelease = desk.can('Merchandiser', 'Management') && stuck.length > 0;
  const planned = canPlan && route && (route !== row.route || (route === 'Subcontract' && fac !== row.factory) || row.status === 'Plan pending');
  const save = async () => {
    const said: string[] = [];
    await desk.save((x) => {
      const out: Row = {};
      if (planned) {
        const list = all ? [row, ...others] : [row], factory = route === 'In-house' ? 'NFL' : fac.trim(), at = todayDhaka();
        if (route === 'Subcontract' && (!factory || factory === 'NFL')) throw new Error('Enter the subcontract factory');
        out.plan = { ...x.plan, ...Object.fromEntries(list.map((r) => [r.id, { route, fac: factory, proc, by: 'Dyeing Planner', at }])) };
        if (route === 'Subcontract') {
          const seq = N(x.woSeq) + 1, no = `DWO-${at.slice(2, 4)}-${String(seq).padStart(4, '0')}`;
          out.woSeq = seq; out.wos = [...x.wos, { no, name: jobWithBuyer(row.job, row.buyer), job: displayJobNo(row.job), route, fac: factory, proc, rows: list.map((r) => r.id), kg: Math.round(sum(list, (r) => r.required)), st: 'Awaiting approval', by: 'Dyeing Planner', at, rm: '' }];
          out.rowWo = { ...x.rowWo, ...Object.fromEntries(list.map((r) => [r.id, no])) }; said.push(`work order ${no}`);
        } else said.push(`${list.length} colour${list.length > 1 ? 's' : ''} planned in-house`);
      }
      const had = x.hold?.[row.id];
      if (canHold && (hold !== (had?.rs || '') || note !== (had?.n || ''))) { const { [row.id]: _, ...rest } = x.hold || {}; out.hold = hold ? { ...rest, [row.id]: { rs: hold, n: note } } : rest; said.push('reason saved'); }
      if (cond.trim()) { if (!one) throw new Error('Choose the batch to release'); out.cond = { ...x.cond, [lotKey(row.key, one.b)]: { b: one.b, by: desk.can('Merchandiser') ? 'Merchandiser' : 'Management', n: cond.trim(), d: todayDhaka() } }; said.push(`${one.b || 'fabric'} released for delivery`); }
      if (!Object.keys(out).length) throw new Error('Nothing changed');
      return out;
    });
    onDone(`${lineText(row)}: ${said.join(', ')}`);
  };
  const ents: Row[] = s.ent?.[row.id] || [];
  return (
    <SidePanel title={lineText(row)} onClose={onClose} onSave={canPlan || canHold || canRelease ? save : undefined}>
      <Facts rows={[['Fabric', row.f], ['GSM / dia', [row.gsm, row.dia].filter(Boolean).join(' / ')], ['Required', `${kg(row.required)} kg`], ['Greige', `${kg(row.greige)} kg`], ['Dyed', `${kg(row.dyed)} kg`], ['Delivered', `${kg(row.delivered)} kg`], ['Balance', `${kg(row.balance)} kg`], ...shortFacts(row), ['Dyeing at', row.factory], ['T&A end', row.tpe && fmtDate(row.tpe)], ['Lab dip', statusText(DIP, row.labdip)], ['Released', row.lots.map((l) => (l.release ? (s.cond?.[lotKey(row.key, l.b)] || s.cond?.[row.key])?.n : '')).filter(Boolean).join(', ')]]} />
      <Lots lots={row.lots} />
      {canPlan && <><h3 className="fb-h fl-wide">Dyeing plan</h3>
        <Field label="Where"><Pick value={route} empty="Select" onText={setRoute} options={['In-house', 'Subcontract']} /></Field>
        {route === 'Subcontract' && <Field label="Factory"><Choice list="SUPPLIER_DYEING" value={fac} onText={setFac} /></Field>}
        <div className="fl-f fl-wide">Process<div className="fl-chips">{PROCESSES.map(([k, label]) => <button type="button" key={k} aria-pressed={proc.includes(k)} onClick={() => setProc((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))}>{label}</button>)}</div></div>
        {others.length > 0 && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Also the {others.length} other unplanned colours of this job</label>}</>}
      {canHold && <><Field label="Problem"><Pick value={hold} empty="None" onText={setHold} options={problems} /></Field><Field label="Remarks"><Text value={note} onText={setNote} /></Field></>}
      {canRelease && stuck.length > 1 && <Field label="Batch to release" wide><Pick value={pick} empty="Select" onText={setPick} options={stuck.map((l) => [l.b || NO_BATCH, `${lotName(l)} · ${kg(l.left)} kg`])} /></Field>}
      {canRelease && <Field label="Release without full QC, reason" wide><Text value={cond} onText={setCond} /></Field>}
      {ents.length > 0 && <><h3 className="fb-h fl-wide">Entries</h3>{ents.map((e, i) => <div className="fl-job fl-wide" key={i}><span>{fmtDate(e.d)} · {ENTRY.find((x) => x.t === e.t)?.label || e.t}{batchNo(e.b) ? ` · ${batchNo(e.b)}` : ''}{e.f ? ` · ${e.f}` : ''}</span><b>{kg(e.q)} kg</b></div>)}</>}
    </SidePanel>
  );
}

function WorkOrderPanel({ desk, wo, byId, onClose, onDone }: P & { wo: Row; byId: Map<string, DyeRow> }) {
  const waiting = wo.st === 'Awaiting approval', can = waiting && desk.can('Planning & Control', 'Dyeing Planner'), drop = can || (wo.st === 'Approved' && desk.can('Planning & Control'));
  const [cancel, setCancel] = useState(false), [why, setWhy] = useState('');
  return (
    <SidePanel title={wo.no} onClose={onClose} tone={cancel ? 'danger' : 'primary'} saveLabel={cancel ? 'Cancel work order' : 'Approve'} extra={<>{wo.st === 'Approved' && wo.route === 'Subcontract' && desk.can('Planning & Control', 'Dyeing Planner', 'Dyeing Production') && <a className="nos-btn nos-btn-secondary" href={`/modules/work-orders?new=DYEING&from=${encodeURIComponent(wo.no)}`}>Make sheet</a>}{drop && <Button type="button" onClick={() => setCancel(!cancel)}>{cancel ? 'Back' : 'Cancel work order'}</Button>}</>} onSave={can || cancel ? async () => {
      if (cancel) await desk.save((s) => ({ wos: s.wos.map((w: Row) => (w.no === wo.no ? { ...w, st: 'Cancelled', why: why.trim(), xAt: todayDhaka() } : w)), rowWo: Object.fromEntries(Object.entries(s.rowWo).filter(([, v]) => v !== wo.no)), plan: Object.fromEntries(Object.entries(s.plan).filter(([k]) => !wo.rows.includes(k))) }));
      else await desk.save((s) => ({ wos: s.wos.map((w: Row) => (w.no === wo.no ? { ...w, st: 'Approved', apBy: desk.can('Planning & Control') ? 'Planning & Control' : 'Dyeing Planner', apAt: todayDhaka() } : w)) }));
      onDone(`${wo.no} ${cancel ? 'cancelled' : 'approved'}`);
    } : undefined}>
      <Facts rows={[['Job', wo.job], ['Factory', wo.fac], ['Quantity', `${kg(wo.kg)} kg`], ['Status', statusText(WO, wo.st)], ['Date', wo.at && fmtDate(wo.at)], ['Approved by', wo.apBy], ['Cancelled', wo.st === 'Cancelled' && [fmtDate(wo.xAt), wo.why].filter(Boolean).join(', ')]]} />
      {cancel && <Field label="Why is it cancelled?" wide><Text autoFocus required maxLength={300} value={why} onText={setWhy} /></Field>}
      {(wo.rows || []).map((id: string) => { const r = byId.get(id); return r && <div className="fl-job fl-wide" key={id}><span>{r.colour}<br /><small>{r.f}</small></span><b>{kg(r.required)} kg</b></div>; })}
    </SidePanel>
  );
}

function BatchPanel({ desk, s, rows, byId, machines, batch, at, today, onClose, onDone, onReload }: P & { s: Row; rows: DyeRow[]; byId: Map<string, DyeRow>; machines: Machine[]; batch?: BatchCard; at: { m?: string; d?: string }; today: string; onReload: (t: string) => Promise<void> }) {
  const [parts, setParts] = useState<{ i: string; kg: string }[]>(batch?.parts.map((p) => ({ i: p.i, kg: String(p.kg) })) || []);
  const [m, setM] = useState(batch?.m || at.m || ''); const [d, setD] = useState(batch?.d || at.d || todayDhaka()); const [remove, setRemove] = useState(false), [reason, setReason] = useState(''), [on, setOn] = useState(today), [rib, setRib] = useState<Record<string, { lrib: string; sj: string }>>({}), [more, setMore] = useState({ mw: batch?.mw || '', rm: batch?.rm || '', cc: batch?.cc || '' });
  const planner = desk.can('Dyeing Planner') && !batch?.conf, maxl = N(s.set?.maxl) || 85;
  const free = (r: DyeRow) => Math.max(0, greigeToDye(r) - r.allocated + (batch?.parts.filter((p) => p.i === r.id).reduce((a, p) => a + p.kg, 0) || 0));
  const ready = rows.filter((r) => r.status === 'Loading pending' && r.labdip === 'Approved' && colourKnown(r) && free(r) > 0.5);
  const first = parts[0] && byId.get(parts[0].i), group = first ? ready.filter((r) => colourGroup(r) === colourGroup(first) && !parts.some((p) => p.i === r.id)) : [];
  const total = parts.reduce((a, p) => a + N(p.kg), 0), machine = machines.find((x) => x.id === m);
  const dyed = batch ? isDyed(batch, s.ent || {}) : false, cancel = Boolean(batch?.conf) && !dyed && desk.can('Dyeing Planner');
  const unload = Boolean(batch?.conf) && !dyed && desk.can('Dyeing Production', 'Dyeing Planner');
  /** Rib and single jersey in a job of the batch: as the order has them, until somebody corrects it. */
  const splitOf = (i: string, q: number) => { const need = byId.get(i)?.need, all = need ? need.body + need.lrib + need.sj : 0, share = (k: 'lrib' | 'sj') => String(all ? Math.round((q * need![k]) / all) : 0); return rib[i] || { lrib: share('lrib'), sj: share('sj') }; };
  const mixed = (batch?.parts || []).filter((p) => { const r = byId.get(p.i); return r && partsNeeded(r.need).length > 1; });
  const put = (r: DyeRow) => { setParts((p) => [...p, { i: r.id, kg: String(Math.round(free(r))) }]); if (!m) { const best = [...machines].sort((a, b) => a.cap - b.cap).find((x) => (x.cap * maxl) / 100 >= free(r)); if (best) setM(best.id); } };
  const build = (id: string) => makeBatch(m, d, parts.map((p) => ({ i: p.i, kg: N(p.kg) })), byId, id);
  const save = (issue: boolean) => async () => {
    if (cancel && remove) { await post(`/dyeing/batches/${batch!.id}/cancel`, { reason }); return onReload(`${batch!.card} cancelled`); }
    if (unload) { await post(`/dyeing/batches/${batch!.id}/dyed`, { date: on, split: mixed.map((p) => { const x = splitOf(p.i, p.kg); return { lineId: p.i, lrib: N(x.lrib), sj: N(x.sj) }; }) }); return onReload(`${batch!.card}: ${kg(batch!.kg)} kg dyed`); }
    if (remove) { await desk.save((x) => ({ batches: x.batches.filter((b: Batch) => b.id !== batch!.id) })); return onDone('Batch removed'); }
    if (!parts.length || parts.some((p) => !(N(p.kg) > 0))) throw new Error('Every job needs a quantity');
    if (total > ((machine?.cap || 0) * maxl) / 100 + 0.5) throw new Error(`The safe load of ${m} is ${kg(((machine?.cap || 0) * maxl) / 100)} kg`);
    let card = '';
    await desk.save((x) => {
      const id = batch?.id || `b${newId()}`; const b: Batch = { ...build(id), ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) }; const out: Row = {};
      if (issue) { const seq = N(x.bcSeq) + 1; card = `BC-${d.replace(/-/g, '').slice(2)}-${String(seq).padStart(3, '0')}`; b.card = card; b.conf = true; b.ok = true; out.bcSeq = seq; }
      out.batches = batch ? x.batches.map((o: Batch) => (o.id === id ? b : o)) : [...x.batches, b]; return out;
    });
    onDone(issue ? `Batch card ${card} issued` : 'Batch saved');
  };
  const [issue, setIssue] = useState(false);
  return (
    <SidePanel title={batch?.card || (batch ? 'Batch' : 'New batch')} onClose={onClose} tone={remove ? 'danger' : 'primary'} disabled={!parts.length || !m} saveLabel={cancel && remove ? 'Cancel card' : unload ? 'Mark dyed' : remove ? 'Remove' : issue ? 'Issue batch card' : 'Save'} onSave={planner || unload ? save(issue) : undefined} extra={(planner || cancel) && batch && <Button type="button" onClick={() => setRemove(!remove)}>{remove ? 'Back' : cancel ? 'Cancel card' : 'Remove'}</Button>}>
      {!parts.length && <LinePicker label="Ready colours" rows={ready} value={null} onPick={(r) => r && put(r)} id={(r) => r.id} text={lineText} sub={(r) => `${r.shade} · ${kg(free(r))} kg${r.tpe ? ` · T&A ${fmtDate(r.tpe)}` : ''}`} />}
      {parts.length > 0 && <>
        <Facts rows={[['Colour', first?.colour], ['Shade', first?.shade], ['Load', `${kg(total)} kg`], ['Machine filled', machine ? `${Math.round((total / machine.cap) * 100)}%` : ''], ['T&A end', first?.tpe && fmtDate(first.tpe)], ['Status', batch?.conf ? (dyed ? 'Dyed' : 'Card issued') : 'Planned']]} />
        <Field label="Machine"><Pick value={m} disabled={!planner} empty="Select" onText={setM} options={machines.map((x) => [x.id, `${x.id} · ${kg(x.cap)} kg`])} /></Field>
        <Field label="Date"><Text type="date" value={d} readOnly={!planner} onText={(v) => v && setD(v)} /></Field>
        <Field label="Matching with"><Text readOnly={!planner} maxLength={80} value={more.mw} onText={(mw) => setMore({ ...more, mw })} /></Field>
        <Field label="CC date"><Text type="date" readOnly={!planner} value={more.cc} onText={(cc) => setMore({ ...more, cc })} /></Field>
        <Field label="Remarks" wide><Text readOnly={!planner} maxLength={200} value={more.rm} onText={(rm) => setMore({ ...more, rm })} /></Field>
        {unload && !remove && <Field label="Dyed on"><Text type="date" required max={today} value={on} onText={setOn} /></Field>}{cancel && remove && <Field label="Reason for cancelling" wide><Text required minLength={2} maxLength={200} value={reason} onText={setReason} /></Field>}
        <div className="fl-f fl-wide">Jobs (kg)<div className="fb-lines">{parts.map((p, i) => <div key={p.i}><span style={{ alignSelf: 'center', fontSize: 14, color: 'var(--nos-ink)' }}>{jobWithBuyer(byId.get(p.i)?.job, byId.get(p.i)?.buyer)}</span><Num aria-label="Kg" readOnly={!planner} value={p.kg} onText={(v) => setParts((x) => x.map((q, j) => (j === i ? { ...q, kg: v } : q)))} />{planner && <Button type="button" size="sm" variant="quiet" aria-label="Remove job" onClick={() => setParts((x) => x.filter((_, j) => j !== i))}>✕</Button>}</div>)}</div></div>
        {unload && !remove && mixed.map((p) => { const r = byId.get(p.i)!, x = splitOf(p.i, p.kg), body = p.kg - N(x.lrib) - N(x.sj); return <div className="fl-f fl-wide" key={p.i}>{jobWithBuyer(r.job, r.buyer)}: body {kg(body)} kg<div className="fb-lines dy-split"><div>{partsNeeded(r.need).filter((q) => q.id !== 'body').map((q) => <Field key={q.id} label={`${q.name} (kg)`}><Num max={p.kg} value={x[q.id as 'lrib' | 'sj']} onText={(v) => setRib({ ...rib, [p.i]: { ...x, [q.id]: v } })} /></Field>)}</div></div></div>; })}
        {planner && group.length > 0 && <div className="fl-f fl-wide">Same colour, other jobs<div className="fl-chips">{group.slice(0, 12).map((r) => <button type="button" key={r.id} onClick={() => put(r)}>{jobWithBuyer(r.job, r.buyer)}<small>{kg(free(r))} kg</small></button>)}</div></div>}
        {planner && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={issue} onChange={(e) => setIssue(e.target.checked)} />Issue the batch card, no more changes after this</label>}
      </>}
    </SidePanel>
  );
}

// ==================== dyeing lab, testing lab, fabric inspection ====================
type Check = 'dyeing-lab' | 'testing-lab' | 'fabric-quality';
const TITLE: Record<Check, string> = { 'dyeing-lab': 'Dyeing Lab', 'testing-lab': 'Testing Lab', 'fabric-quality': 'Fabric Quality' };
const LOOKS: [string, string][] = [['sh', 'Shade'], ['gs', 'GSM'], ['wd', 'Width / dia'], ['hf', 'Handfeel']];
type KeyRow = Row & { key: string; /** batch no. of the lab test and the inspection; the lab dip is for the whole colour */ b: string; row: DyeRow };
/** Filters above the lab and inspection lists: they change the figures and the list. */
type LabFilter = { month: string; week: string; mr: string; buyer: string; f: string; q: string; ta: TaPick | null };
const NO_LAB: LabFilter = { month: '', week: '', mr: '', buyer: '', f: '', q: '', ta: null };
/** The T&A date of the colour; done when it is dyed, less the 2% that never comes. */
const labTa = (r: KeyRow): HasTa => ({ jobNo: r.job, taEnd: { end: r.tpe || null, done: r.dyed > 0 && r.dyed >= r.required * 0.98 } });
const LAB_KEY: Record<Exclude<keyof LabFilter, 'q' | 'ta'>, (r: KeyRow) => string> = { month: (r) => monthOf(r.tpe), week: (r) => weekOf(r.tpe), mr: (r) => r.mr, buyer: (r) => r.buyer, f: (r) => r.f };
const labRows = (rows: KeyRow[], f: LabFilter, skip?: keyof LabFilter) => {
  const on = (Object.keys(LAB_KEY) as (keyof typeof LAB_KEY)[]).filter((k) => k !== skip && f[k]), words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const ta = skip === 'ta' ? null : f.ta;
  return on.length || words.length || ta ? rows.filter((r) => on.every((k) => LAB_KEY[k](r) === f[k]) && (!ta || isTa(labTa(r), ta)) && words.every((w) => `${jobSearch(r.job, r.buyer)} ${r.colour} ${r.f} ${r.shade} ${r.b}`.toLowerCase().includes(w))) : rows;
};
function LabFilters({ rows, filter, setFilter }: { rows: KeyRow[]; filter: LabFilter; setFilter: (f: LabFilter) => void }) {
  const due = useMemo(() => labRows(rows, filter, 'ta').map(labTa), [rows, filter]);
  const select = (k: keyof typeof LAB_KEY, label: string, all: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[k]} onChange={(e) => setFilter({ ...filter, [k]: e.target.value })}><option value="">{all}</option>{[...new Set([...labRows(rows, filter, k).map(LAB_KEY[k]), filter[k]])].filter(Boolean).sort().map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  return <FilterRow><Text aria-label="Search job, colour or batch" placeholder="Job, colour or batch" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{select('month', 'T&A end month', 'All T&A months', (m) => monthText(m, 'No T&A date'))}{select('week', 'T&A end week', 'All T&A weeks', (w) => weekText(w, 'No T&A date'))}<TaList step="" own rows={due} value={filter.ta} onPick={(ta) => setFilter({ ...filter, ta })} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('f', 'Fabric', 'All fabrics')}{select('buyer', 'Buyer', 'All buyers')}{Object.values(filter).some(Boolean) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_LAB)}>Clear</Button>}</FilterRow>;
}
export function FabricCheckWorkspace({ kind }: { kind: Check }) { return <Shell title={TITLE[kind]}><ToastProvider><Checks kind={kind} /></ToastProvider></Shell>; }
function Checks({ kind }: { kind: Check }) {
  const { show } = useToast();
  const { desk, s, rows, loading } = useDyeing();
  const lab = kind === 'dyeing-lab', slice = lab ? 'labdip' : kind === 'testing-lab' ? 'tests' : 'fqc';
  const [tab, setTab] = useScreenState<'todo' | 'all' | 'rft'>('DyeingWorkspace.Checks.tab', 'todo'); const [open, setOpen] = useState<KeyRow | 'rft' | null>(null);
  const done = (t: string) => { show(t); setOpen(null); };
  const [filter, setFilter] = useScreenState('DyeingWorkspace.Checks.filter', () => ({ ...NO_LAB, q: startFilter().q }));
  const allKeys = useMemo(() => {
    const m = new Map<string, KeyRow>();
    for (const r of rows) {
      if (r.status === 'Item' || r.status === 'No quantity') continue;
      // The lab dip is one for the colour. The lab test and the inspection are for every batch that was dyed.
      const parts = lab || !r.lots.length ? [{ b: '', dyed: r.dyed, offered: r.offered, delivered: r.delivered, open: r.status !== 'Delivered', test: r.test, inspection: r.inspection }] : r.lots;
      for (const l of parts) {
        const id = lotKey(r.key, l.b), k = m.get(id), rec = (lab ? s.labdip?.[r.key] : recordOf(s[slice], r.key, { b: l.b, d: (l as DyeLot).d || '' })) || {};
        if (!k) m.set(id, { key: id, b: l.b, row: r, buyer: r.buyer, mr: r.mr || '', job: r.job, colour: r.colour, f: r.f || '', shade: r.shade, required: r.required, dyed: l.dyed, offered: l.offered, delivered: l.delivered, tpe: r.tpe || '', open: l.open, labdip: r.labdip, test: l.test, inspection: l.inspection, round: rec.rd || null, d: rec.d || '', ...(lab ? { pt: rec.pt, op: rec.op, ds: rec.ds, da: rec.da } : {}), note: rec.n || rec.find || '', rec });
        else { k.required += r.required; k.dyed += l.dyed; k.offered += l.offered; k.delivered += l.delivered; k.open = k.open || l.open; if (r.tpe && (!k.tpe || r.tpe < k.tpe)) k.tpe = r.tpe; if (r.f && !k.f.includes(r.f)) k.f += `, ${r.f}`; for (const f of ['test', 'inspection'] as const) if (k[f] !== l[f]) k[f] = worstOf([k[f], l[f]]) || 'Not recorded'; }
      }
    }
    return [...m.values()].sort((a, b) => b.offered - a.offered || (a.tpe || '9').localeCompare(b.tpe || '9'));
  }, [rows, s, slice, lab]);
  const keys = useMemo(() => labRows(allKeys, filter), [allKeys, filter]);
  const field = lab ? 'labdip' : kind === 'testing-lab' ? 'test' : 'inspection';
  const todo = keys.filter((k) => (lab ? k.open && !k.dyed && !k.delivered && k.labdip !== 'Approved' : k.open && (k.dyed > 0 || k.offered > 0) && k[field] !== 'Pass'));
  const count = (v: string) => keys.filter((k) => k[field] === v).length;
  const rft: Row[] = useMemo(() => {
    if (!lab) return [];
    const cards = new Map<string, Row>((s.batches || []).filter((b: Row) => b.card).map((b: Row) => [b.card, b])), byId = new Map(rows.map((r) => [r.id, r]));
    return (s.rft || []).map((x: Row, i: number) => ({ ...shadeOf(x.b, cards.get(x.b), rows, byId), ...x, id: String(i) })).reverse();
  }, [s, rows, lab]);
  const right = rft.filter((x) => x.res === 'RFT').length;
  const columns: GridColumn<KeyRow>[] = [text('buyer', 'Buyer', 110), text('job', 'Job', 100), text('colour', 'Colour', 190), ...(lab ? [] : [text<KeyRow>('b', 'Batch', 130)]), text('f', 'Fabric', 190), text('shade', 'Shade', 80), num('required', 'Required', (r) => r.required), ...(lab ? [] : [num<KeyRow>('dyed', 'Dyed', (r) => r.dyed), num<KeyRow>('offered', 'Offered', (r) => r.offered)]), date('tpe', 'T&A end'), ...(lab ? [stat<KeyRow>('labdip', 'Lab dip', DIP), { key: 'round', header: 'Round', width: 75, numeric: true, value: (r: KeyRow) => r.round }, text<KeyRow>('pt', 'Pantone', 120), text<KeyRow>('op', 'Approved shade', 130), date<KeyRow>('ds', 'Submitted on'), date<KeyRow>('da', 'Approved on')] : [stat<KeyRow>('test', 'Lab test', RESULT, 100), stat<KeyRow>('inspection', 'Inspection', RESULT, 105)]), text('mr', 'Merchandiser', 125), date('d', 'Checked'), text('note', 'Findings', 220)];
  const rftCols: GridColumn<Row>[] = [text('buyer', 'Buyer', 118), text('job', 'Job', 146, (r) => r.job || r.jc || ''), date('d', 'Date'), text('c', 'Colour', 170), text('b', 'Batch no.', 140), text('f', 'Fabric type', 160), { ...num<Row>('kg', 'Quantity (kg)', (r) => N(r.kg)), render: (r) => (N(r.kg) ? kg(r.kg) : '') }, text('nl', 'New lab / recipe', 140), text('m', 'Machine no.', 115), stat('res', 'RFT / NRFT', RESULT, 105), text('a', 'Topping / addition', 145), text('rs', 'Reason', 180), text('n', 'Findings', 220)];
  const jobs = (desk.boot as Row | undefined)?.jobs as Record<string, { id?: string }> | undefined, jobId = (k: KeyRow) => jobs?.[k.key.split('|')[0]]?.id, buyerOfJob = useMemo(() => new Map(rows.map((r) => [r.key.split('|')[0], r.buyer])), [rows]);
  const canRft = desk.can('Dyeing Lab', 'Testing Lab');
  return (
    <div className="fl-page">
      <Tools>
        {lab && canRft && <Button variant="primary" onClick={() => setOpen('rft')}>+ Bulk shade check</Button>}
        <span className="spacer" />
        <Tabs value={tab} onChange={setTab} items={[['todo', 'To do', todo.length], ['all', lab ? 'All colours' : 'All batches'], ...(lab ? [['rft', 'Bulk shade'] as ['rft', string]] : [])]} />
      </Tools>
      {tab !== 'rft' && <LabFilters rows={allKeys} filter={filter} setFilter={setFilter} />}
      <LoadError error={desk.error} retry={desk.load} />
      <Kpis items={lab
        ? [{ label: 'Waiting for lab dip', value: todo.length, unit: 'colours', tone: 'red' }, { label: 'Submitted', value: count('Submitted'), unit: 'colours', tone: 'amber' }, { label: 'Approved', value: count('Approved'), unit: 'colours', tone: 'green' }, { label: 'Rejected', value: count('Rejected'), unit: 'colours', tone: 'red' }, { label: 'Right first time', value: rft.length ? `${Math.round((right / rft.length) * 1000) / 10}%` : '—', tone: 'blue' }]
        : [{ label: 'Waiting', value: todo.length, unit: 'batches', tone: 'amber' }, { label: 'Waiting quantity', value: sum(todo, (k) => k.offered || k.dyed), unit: 'kg', tone: 'blue' }, { label: 'Passed', value: count('Pass'), unit: 'batches', tone: 'green' }, { label: 'Failed', value: count('Fail'), unit: 'batches', tone: 'red' }, { label: 'Hold or retest', value: count('Hold') + count('Retest'), unit: 'batches', tone: 'amber' }]} />
      {tab === 'rft' ? <DataGrid storageKey="bulk-shade" exportName="bulk-shade-checks" rows={rft} columns={rftCols} rowKey={(r) => r.id} loading={loading} emptyText="No bulk shade checks yet" />
        : <DataGrid storageKey={`check-${kind}`} exportName={kind} rows={tab === 'todo' ? todo : keys} columns={columns} rowKey={(r) => r.key} loading={loading} emptyText="Nothing waiting" onRowClick={setOpen} />}
      {open && open !== 'rft' && (lab ? <DipPanel k={open} rec={s.labdip?.[open.key]} styleId={jobId(open)} desk={desk} onClose={() => setOpen(null)} onDone={done} /> : <ResultPanel kind={kind} k={open} rec={open.rec} styleId={jobId(open)} needs={lastNeeds(s.tests, (key) => buyerOfJob.get(key.split('|')[0]) === open.buyer)} desk={desk} onClose={() => setOpen(null)} onDone={done} />)}
      {open === 'rft' && <RftPanel s={s} rows={rows} desk={desk} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}
const keyFacts = (k: KeyRow): [string, React.ReactNode][] => [['Batch', k.b], ['Fabric', k.f], ['Shade', k.shade], ['Required', `${kg(k.required)} kg`], ['Dyed', `${kg(k.dyed)} kg`], ['Offered', k.offered ? `${kg(k.offered)} kg` : ''], ['T&A end', k.tpe && fmtDate(k.tpe)]];
/** Reports of the lab on the job: they stand in Job 360 too. */
function LabFiles({ styleId, kind, can }: { styleId?: string; kind: 'TEST_REPORT' | 'LAB_DIP_REPORT'; can: boolean }) {
  const [files, setFiles] = useState<JobFile[]>([]), load = useCallback(async () => { if (styleId) setFiles(await api(`/merch/files/of/${styleId}?kind=${kind}`)); }, [styleId, kind]);
  useEffect(() => { load().catch(() => setFiles([])); }, [load]);
  return styleId ? <div className="fl-f fl-wide">Reports of this job<Files files={files} owner={{ styleId }} kinds={REPORT_KIND.filter(([x]) => x === kind)} readOnly={!can} onChange={load} /></div> : null;
}
function DipPanel({ k, rec, styleId, desk, onClose, onDone }: P & { k: KeyRow; rec?: Row; styleId?: string }) {
  const can = desk.can('Dyeing Lab', 'Merchandiser'); const [st, setSt] = useState(''); const [n, setN] = useState(''); const [f, setF] = useState({ pt: String(rec?.pt || ''), ld: String(rec?.ld || ''), op: String(rec?.op || '') });
  const typed = (['pt', 'ld', 'op'] as const).some((x) => f[x].trim() !== String(rec?.[x] || ''));
  return (
    <SidePanel title={lineText(k.row)} onClose={onClose} disabled={!st && !typed} onSave={can ? async () => {
      const facts = Object.fromEntries(Object.entries(f).map(([x, v]) => [x, v.trim()]));
      if (!st) { await desk.save((s) => ({ labdip: { ...s.labdip, [k.key]: { ...s.labdip[k.key], ...facts } } })); return onDone(`${lineText(k.row)}: saved`); }
      await desk.save((s) => { const o = s.labdip[k.key] || {}; let rd = N(o.rd); if (st === 'Submitted') rd += 1; else if (!rd) rd = 1; return { labdip: { ...s.labdip, [k.key]: { ...o, ...facts, st, rd, d: todayDhaka(), ...(st === 'Submitted' ? { ds: todayDhaka(), da: '' } : { da: st === 'Approved' ? todayDhaka() : '' }), by: desk.can('Dyeing Lab') ? 'Dyeing Lab' : 'Merchandiser', ...(n ? { n } : {}) } } }; }); onDone(`${lineText(k.row)}: ${st.toLowerCase()}`);
    } : undefined}>
      <Facts rows={[...keyFacts(k), ['Lab dip', statusText(DIP, k.labdip)], ['Round', rec?.rd], ['Pantone', !can && rec?.pt], ['Lab dip no.', !can && rec?.ld], ['Approved shade', !can && rec?.op], ['Submitted', rec?.ds && fmtDate(rec.ds)], ['Approved', rec?.da && fmtDate(rec.da)], ['Date', !rec?.ds && !rec?.da && rec?.d && fmtDate(rec.d)], ['Findings', rec?.n]]} />
      {can && <><Field label="Pantone no."><Text maxLength={60} value={f.pt} onText={(pt) => setF({ ...f, pt })} /></Field><Field label="Lab dip no."><Text maxLength={60} value={f.ld} onText={(ld) => setF({ ...f, ld })} /></Field><Field label="Approved shade / option" wide><Text maxLength={60} value={f.op} onText={(op) => setF({ ...f, op })} /></Field><div className="fl-f fl-wide">Lab dip<div className="fl-chips">{['Submitted', 'Approved', 'Rejected'].map((x) => <button type="button" key={x} aria-pressed={st === x} onClick={() => setSt(x)}>{x}</button>)}</div></div><Field label="Findings" wide><Text required={st === 'Rejected'} value={n} onText={setN} /></Field></>}
      <LabFiles styleId={styleId} kind="LAB_DIP_REPORT" can={desk.can('Dyeing Lab', 'Merchandiser')} />
    </SidePanel>
  );
}
function ResultPanel({ kind, k, rec, styleId, needs, desk, onClose, onDone }: P & { kind: Check; k: KeyRow; rec?: Row; styleId?: string; /** what this buyer asked for last time */ needs: Record<string, string> }) {
  const test = kind === 'testing-lab', can = desk.can(test ? 'Testing Lab' : 'Finishing QC');
  const [t, setT] = useState<Row>(rec?.t || {}); const [v, setV] = useState<Record<string, { got?: string; need?: string }>>(rec?.v || {}); const [look, setLook] = useState<Row>(() => Object.fromEntries(LOOKS.map(([x]) => [x, rec?.[x] || 'OK'])));
  const [f, setF] = useState({ rl: String(rec?.rl || ''), pt: String(rec?.pt || ''), res: test ? '' : rec?.res || '', find: rec?.find || '' });
  const vals = Object.values(t).filter((v) => v === 'Pass' || v === 'Fail'); const result = test ? (f.res === 'Retest' ? 'Retest' : vals.includes('Fail') ? 'Fail' : vals.length ? 'Pass' : '') : f.res;
  return (
    <SidePanel title={lineText(k.row)} onClose={onClose} disabled={!result} onSave={can ? async () => {
      const base = { b: k.b, res: result, find: f.find.trim(), d: todayDhaka(), by: test ? 'Testing Lab' : 'Finishing QC' };
      await desk.save((s) => (test ? { tests: { ...s.tests, [k.key]: { ...base, t: Object.fromEntries(Object.entries(t).filter(([, r]) => r === 'Pass' || r === 'Fail')), v: Object.fromEntries(Object.entries(t).filter(([, r]) => r === 'Pass' || r === 'Fail').map(([x]) => [x, { got: (v[x]?.got || '').trim(), need: (v[x]?.need ?? needs[x] ?? '').trim() }])) } } } : { fqc: { ...s.fqc, [k.key]: { ...base, rl: N(f.rl), pt: N(f.pt), ...look } } })); onDone(`${lineText(k.row)}${k.b ? ` · ${k.b}` : ''}: ${result.toLowerCase()}`);
    } : undefined}>
      <Facts rows={[...keyFacts(k), ['Lab test', statusText(RESULT, k.test)], ['Inspection', statusText(RESULT, k.inspection)], ['Last check', rec?.d && fmtDate(rec.d)]]} />
      {test ? LAB_TESTS.map((g) => <section className="fl-wide dy-tests" key={g.group}><h3>{g.group}</h3>{g.tests.map((x) => { const on = t[x] === 'Pass' || t[x] === 'Fail'; return <div key={x} className={on ? 'is-on' : ''}><span>{testName(x)}</span><div className="fl-seg">{['Pass', 'Fail', 'N/A'].map((r) => <button type="button" key={r} disabled={!can} aria-pressed={(t[x] || 'N/A') === r} onClick={() => setT({ ...t, [x]: r })}>{r}</button>)}</div>{on && <><Text aria-label={`${testName(x)}: result`} placeholder="Result" maxLength={60} readOnly={!can} value={v[x]?.got || ''} onText={(got) => setV({ ...v, [x]: { ...v[x], got } })} /><Text aria-label={`${testName(x)}: requirement`} placeholder="Requirement" maxLength={60} readOnly={!can} value={v[x]?.need ?? needs[x] ?? ''} onText={(need) => setV({ ...v, [x]: { ...v[x], need } })} /></>}</div>; })}</section>)
        : <><Field label="Rolls checked"><Num step={1} readOnly={!can} value={f.rl} onText={(rl) => setF({ ...f, rl })} /></Field><Field label="Points per 100 yd²"><Num readOnly={!can} value={f.pt} onText={(pt) => setF({ ...f, pt })} /></Field>{LOOKS.map(([x, label]) => <div className="fl-f" key={x}>{label}<div className="fl-seg">{['OK', 'Not OK'].map((v) => <button type="button" key={v} disabled={!can} aria-pressed={look[x] === v} onClick={() => setLook({ ...look, [x]: v })}>{v}</button>)}</div></div>)}<div className="fl-f fl-wide">Result<div className="fl-chips">{['Pass', 'Fail', 'Hold'].map((x) => <button type="button" key={x} disabled={!can} aria-pressed={f.res === x} onClick={() => setF({ ...f, res: x })}>{x}</button>)}</div></div></>}
      {test && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" disabled={!can} checked={f.res === 'Retest'} onChange={(e) => setF({ ...f, res: e.target.checked ? 'Retest' : '' })} />Retest needed</label>}
      <Field label="Findings" wide><Text readOnly={!can} required={Boolean(result) && result !== 'Pass'} value={f.find} onText={(find) => setF({ ...f, find })} /></Field>
      {test && <LabFiles styleId={styleId} kind="TEST_REPORT" can={can} />}
    </SidePanel>
  );
}
/** What a batch number stands for: a batch card of the machine plan, or a number in the factory's report. */
function shadeOf(no: string, card: Row | undefined, rows: DyeRow[], byId: Map<string, DyeRow>): Row {
  const own = card ? (card.parts.map((p: Row) => byId.get(p.i)).filter(Boolean) as DyeRow[]) : rows.filter((r) => r.bn && String(r.bn).split(/[\s,+/&]+/).includes(no)), all = (f: (r: DyeRow) => string) => [...new Set(own.map(f).filter(Boolean))].join(', ');
  return { buyer: all((r) => r.buyer), job: all((r) => displayJobNo(r.job)), c: card?.c || all((r) => r.colour), f: all((r) => r.f || ''), kg: card?.kg || Math.round(sum(own.filter((r) => String(r.bn) === no), (r) => r.dyed)), m: card?.m || '' };
}
function RftPanel({ s, rows, desk, onClose, onDone }: P & { s: Row; rows: DyeRow[] }) {
  const cards: Row[] = (s.batches || []).filter((b: Row) => b.conf); const byId = new Map(rows.map((r) => [r.id, r]));
  const [f, setF] = useState({ b: '', res: 'RFT', nl: '', rs: '', a: '', n: '' }); const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Bulk shade check" onClose={onClose} onSave={async () => {
      const no = f.b.trim(), of = shadeOf(no, cards.find((b) => b.card === no), rows, byId);
      if (!of.job) throw new Error('This batch no. is not in the dyeing program');
      await desk.save((x) => ({ rft: [...x.rft, { d: todayDhaka(), b: no, jc: `${of.job} · ${of.c}`, ...of, nl: f.nl, res: f.res, rs: f.res === 'NRFT' ? f.rs : '', a: f.res === 'NRFT' ? f.a : '', n: f.n, by: 'Dyeing Lab' }] })); onDone(`Batch ${no}: ${f.res}`);
    }}>
      <Field label="Batch no." wide><datalist id="dye-cards">{cards.map((b) => <option key={b.id} value={b.card}>{b.c}</option>)}</datalist><Text list="dye-cards" required value={f.b} onText={set('b')} /></Field>
      <div className="fl-f fl-wide">Result<div className="fl-chips">{[['RFT', 'Right first time'], ['NRFT', 'Not right']].map(([v, l]) => <button type="button" key={v} aria-pressed={f.res === v} onClick={() => set('res')(v)}>{l}</button>)}</div></div>
      <Field label="New lab / recipe"><Pick value={f.nl} empty="None" onText={set('nl')} options={['1st batch', 'New lab', 'New recipe', 'Repeat batch']} /></Field>
      {f.res === 'NRFT' && <><Field label="Reason"><Pick required value={f.rs} empty="Select" onText={set('rs')} options={['Shade off', 'Uneven / patchy', 'Shade variation roll to roll', 'Crease mark', 'Spot / stain', 'Other']} /></Field><Field label="Topping / addition"><Pick value={f.a} empty="None" onText={set('a')} options={['Topping', 'Addition', 'Re-dye', 'Stripping', 'Accept with buyer OK']} /></Field></>}
      <Field label="Findings" wide><Text value={f.n} onText={set('n')} /></Field>
    </SidePanel>
  );
}
