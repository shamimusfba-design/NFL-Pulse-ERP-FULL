'use client';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { audited, By, byMode, choiceRows, colorRows, ColorRow, Cut, cutPack, dayText, dueTone, made, onTime, PackData, PackJob, PoRow, poRows, rejectPct, report, ReportRow, sum } from '../../lib/packing';
import { choices, Filterable, isFiltered, NO_FILTER, QualityFilter, showPct, startFilter, factoryOf, inFactory } from '../../lib/quality';
import { Facts, Kpis, LoadError, PickList, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { ChallanPanel } from '../outside/OutsidePanels';
import { EntryPanel } from '../production/EntryPanel';
import { EntryRow, modeText, PROCESS, SHIP_MODE, Process, StyleHit, todayDhaka } from '../production/floor';
import { ReversePanel } from '../production/FloorWorkspace';
import { ImportPanel } from '../production/ImportPanel';
import Shell from '../Shell';
import { Badge, Button, Card, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import PackingBoard from './PackingBoard';
import PackSheet, { AUDIT, EMPTY_SHEET, Sheet } from './PackSheet';
import '../quality/quality.css';
import '../cutting/cutting.css';
import './packing.css';

type Desk = 'finishing' | 'shipment';
type Tab = 'board' | 'orders' | 'jobs' | 'sheet' | 'entries' | 'report';
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
const DESK = {
  finishing: { title: 'Finishing & Packing', entry: ['FINISH', 'PACK'] as Process[], tabs: [['board', 'Board'], ['sheet', 'Day entry'], ['jobs', 'Jobs'], ['entries', 'Entries'], ['report', 'Report']] as [Tab, string][] },
  shipment: { title: 'Shipment', entry: ['SHIP'] as Process[], tabs: [['board', 'Board'], ['orders', 'Orders'], ['jobs', 'Packed goods'], ['sheet', 'New challan'], ['entries', 'Challans'], ['report', 'Report']] as [Tab, string][] },
};
const STATE: StatusMap = { FAILED: ['Audit failed', 'red'], FINISH: ['To finish', 'amber'], PACK: ['To pack', 'amber'], AUDIT: ['Audit open', 'blue'], READY: ['Ready to ship', 'green'], SHIPPED: ['Shipped', 'green'], SEWING: ['In sewing', null] };
const PO_STATE: StatusMap = { PASSED: ['Date passed', 'red'], SHORT: ['Ships soon, short', 'red'], READY: ['Ready', 'green'], OPEN: ['Open', 'blue'], SHIPPED: ['Shipped', null] };
type Panel = { kind: 'job'; id: string } | { kind: 'entry'; process: Process; style?: StyleHit | null } | { kind: 'excel' } | { kind: 'entryRow'; row: EntryRow };
const MAX = 2000, axis = { fontSize: 11, fill: 'var(--nos-ink-3)' }, jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo, r.buyer), INK = { due: 'balance', mid: 'mid', done: 'done', '': 'ink' } as const;
const Bold = ({ v, tone }: { v: number; tone: string }) => <b style={v ? { color: `var(--nos-${tone})` } : { opacity: 0.5 }}>{fmtNum(v)}</b>;
const Due = ({ d, today, open }: { d: string | null; today: string; open: boolean }) => <span style={open ? { color: `var(--nos-${INK[dueTone(d, today)]})`, fontWeight: 600 } : undefined}>{fmtDate(d)}</span>;

export default function PackingWorkspace({ desk }: { desk: Desk }) { return <Shell title={DESK[desk].title}><ToastProvider><Workspace desk={desk} /></ToastProvider></Shell>; }

function Workspace({ desk }: { desk: Desk }) {
  const { show: toast } = useToast(), def = DESK[desk], ship = desk === 'shipment', asked = useRef(0);
  const [data, setData] = useState<PackData | null>(null), [entries, setEntries] = useState<EntryRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('board'), [panel, setPanel] = useState<Panel | null>(null), [sheet, setSheet] = useState<Sheet>(EMPTY_SHEET);
  const [period, setPeriod] = useState<Period>('today'), [dates, setDates] = useState({ from: todayDhaka(-6), to: todayDhaka() }), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const [from, to] = period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  const withEntries = tab === 'entries', steps = def.entry.join(',');
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    try {
      const [d, e] = await Promise.all([api(`/production/packing?from=${from}&to=${to}`), withEntries ? api(`/production/entries?process=${steps}&from=${from}&to=${to}`) : null]);
      if (!Array.isArray(d?.jobs) || (withEntries && !Array.isArray(e))) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData(d); setEntries(e); setError(''); }
    } catch (err: any) { if (n === asked.current) setError(err.message); }
  }, [from, to, withEntries, steps]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);

  const cut = useMemo(() => (data ? cutPack(data, filter) : null), [data, filter]), weekPos = useMemo(() => (data ? cutPack(data, filter, 'week').pos : []), [data, filter]), pool = useMemo<Filterable[]>(() => (data ? choiceRows(data, desk) : []), [data, desk]), all = useMemo(() => (data ? colorRows(data.jobs) : []), [data]);
  const seen = useMemo(() => { if (!entries || !cut) return null; const by = new Map(cut.jobs.map((j) => [j.styleId, j])); return entries.filter((e) => by.has(e.styleId)).map((e) => ({ ...e, ccd: by.get(e.styleId)!.ccd, floor: by.get(e.styleId)!.floor })); }, [entries, cut]);
  const typing = Object.values(sheet.typed).some((t) => Object.values(t).some(Boolean));
  useEffect(() => { if (!typing) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, [typing]);
  const saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]), close = useCallback(() => setPanel(null), []), openJob = useCallback((id: string) => setPanel({ kind: 'job', id }), []);
  const can = !!data && (ship ? data.canShip : data.canFinish);
  const openEntry = async (process: Process, j?: PackJob) => {
    const hits = j ? await api(`/production/styles?q=${encodeURIComponent(j.jobNo)}&process=${process}`).catch(() => []) : [];
    setPanel({ kind: 'entry', process, style: Array.isArray(hits) ? hits.find((h: StyleHit) => h.styleId === j?.styleId) : null });
  };
  const names = useMemo(() => new Map(data?.jobs.map((j) => [j.lineId, j.lineName])), [data]);
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'floor' | 'line', label: string, any: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{choices(pool, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <><PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step={desk === 'shipment' ? 'exFactory' : 'finishing'} pool={pool} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines', (v) => names.get(v) || v)}</>;
  const job = panel?.kind === 'job' ? data?.jobs.find((j) => j.styleId === panel.id) : undefined;
  return (
    <div className="fl-page">
      <Tools>
        {can && <>{def.entry.map((p, i) => <Button key={p} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => openEntry(p)}>+ {PROCESS[p].label}</Button>)}<Button onClick={() => setPanel({ kind: 'excel' })}>Excel</Button></>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={def.tabs.filter(([id]) => id !== 'sheet' || can)} />
      </Tools>
      <div className="qc-filter">
        <Text aria-label="Search job, style, colour or PO" placeholder="Job, style, colour or PO" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </div>
      <LoadError error={error} retry={load} />
      {!data || !cut ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'board' && <PackingBoard desk={desk} data={data} cut={cut} weekPos={weekPos} period={from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`} filter={filter} setFilter={setFilter} filters={filters} onJob={openJob} />}
        {tab === 'orders' && <Orders rows={cut.pos} today={data.today} onOpen={openJob} />}
        {tab === 'jobs' && <Jobs key={desk} desk={desk} rows={cut.colors} today={data.today} onOpen={openJob} />}
        {tab === 'sheet' && can && <PackSheet desk={desk} rows={cut.colors} all={all} today={data.today} sheet={sheet} setSheet={setSheet} onSaved={saved} />}
        {tab === 'entries' && <Entries desk={desk} rows={seen} full={(entries?.length || 0) >= MAX} can={can} onOpen={(id) => { const row = entries!.find((e) => e.id === id)!; if (ship || can) setPanel({ kind: 'entryRow', row }); }} />}
        {tab === 'report' && <Report desk={desk} cut={cut} />}
      </>}
      {job && data && <JobPanel key={job.styleId} job={job} data={data} desk={desk} onEntry={openEntry} onClose={close} />}
      {panel?.kind === 'entry' && <EntryPanel key={panel.process} process={panel.process} initial={panel.style} lines={[]} onClose={close} onSaved={saved} />}
      {panel?.kind === 'excel' && <ImportPanel processes={def.entry} onClose={close} onSaved={saved} />}
      {panel?.kind === 'entryRow' && (ship ? <ChallanPanel row={panel.row} rows={entries || []} canCorrect={can} onClose={close} onSaved={(t) => { close(); saved(t); }} /> : <ReversePanel row={panel.row} onClose={close} onSaved={saved} />)}
    </div>
  );
}

/** Every purchase order against what was shipped. */
function Orders({ rows, today, onOpen }: { rows: PoRow[]; today: string; onOpen: (id: string) => void }) {
  const [state, setState] = useState(''), open = rows.filter((r) => r.state !== 'SHIPPED'), of = (s: string) => (s ? rows.filter((r) => r.state === s) : open);
  const columns = useMemo<GridColumn<PoRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 150, value: (r) => statusText(PO_STATE, r.state), render: (r) => <Status map={PO_STATE} value={r.state} /> }, { key: 'po', header: 'PO', width: 120, value: (r) => r.no }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'destination', header: 'Destination', width: 115, value: (r) => r.destination || '' },
    { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd), render: (r) => <Due d={r.ccd} today={today} open={r.left > 0} /> }, { key: 'days', header: 'Days left', width: 95, align: 'right', value: (r) => (r.left > 0 && r.ccd ? dayText(r.ccd, today) : '') },
    { key: 'qty', header: 'PO qty', width: 95, numeric: true, total: true, value: (r) => r.qty }, { key: 'shipped', header: 'Shipped', width: 95, numeric: true, total: true, value: (r) => r.shipped }, { key: 'left', header: 'To ship', width: 95, numeric: true, total: true, value: (r) => r.left, render: (r) => <Bold v={r.left} tone="balance" /> }, { key: 'ready', header: 'Packed for it', width: 115, numeric: true, total: true, value: (r) => r.ready, render: (r) => <Bold v={r.ready} tone="done" /> },
    { key: 'doneOn', header: 'Shipped on', width: 105, value: (r) => fmtDate(r.doneOn), render: (r) => <span style={r.doneOn && r.ccd && r.doneOn > r.ccd ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.doneOn)}</span> }, { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  return <>
    <Kpis items={[{ label: 'To ship', value: sum(open, (r) => r.left), unit: `pcs · ${fmtNum(open.length)} orders`, tone: 'blue' }, { label: 'Packed for them', value: sum(open, (r) => r.ready), unit: 'pcs', tone: 'green' }, { label: 'Ships soon, short', value: of('SHORT').length, unit: 'orders', tone: 'red' }, { label: 'Date passed', value: of('PASSED').length, unit: 'orders', tone: 'red' }, { label: 'Shipped', value: sum(rows, (r) => r.shipped), unit: 'pcs', tone: 'green' }]} />
    <Tools><Tabs value={state} onChange={setState} items={[['', 'Open'], ...(['SHORT', 'PASSED', 'READY', 'OPEN', 'SHIPPED'] as const).map((s) => [s, s === 'OPEN' ? 'Later' : statusText(PO_STATE, s), of(s).length] as [string, string, number])]} /></Tools>
    <DataGrid storageKey="shipment-orders" exportName="shipment-orders" rows={[...of(state)].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9'))} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No order here" />
  </>;
}

/** Every job and colour, step by step. */
function Jobs({ desk, rows, today, onOpen }: { desk: Desk; rows: ColorRow[]; today: string; onOpen: (id: string) => void }) {
  const ship = desk === 'shipment', states = ship ? (['READY', 'AUDIT', 'FAILED', 'SHIPPED'] as const) : (['FAILED', 'FINISH', 'PACK', 'AUDIT', 'READY', 'SHIPPED'] as const), base = ship ? rows.filter((r) => r.packed > 0) : rows;
  const [state, setState] = useState(''), of = (s: string) => (!s ? base.filter((r) => r.state !== 'SHIPPED' && r.state !== 'SEWING' && (!ship || r.stock > 0)) : s === 'READY' && ship ? base.filter((r) => r.stock > 0 && audited(r)) : s === 'AUDIT' && ship ? base.filter((r) => r.stock > 0 && r.audit === 'NONE') : base.filter((r) => r.state === s)), list = of(state), add = (f: (r: ColorRow) => number) => sum(base, f);
  const columns = useMemo<GridColumn<ColorRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 125, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> }, { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'due', header: 'Ship date', width: 95, value: (r) => fmtDate(r.due), render: (r) => <Due d={r.due} today={today} open={r.state !== 'SHIPPED'} /> },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty ?? '' }, { key: 'sewn', header: 'Sewn', width: 85, numeric: true, total: true, value: (r) => r.sewn }, { key: 'toFinish', header: 'To finish', width: 95, numeric: true, total: true, value: (r) => r.toFinish, render: (r) => <Bold v={r.toFinish} tone="mid" /> }, { key: 'finished', header: 'Finished', width: 90, numeric: true, total: true, value: (r) => r.finished }, { key: 'reject', header: 'Reject', width: 80, numeric: true, total: true, value: (r) => r.reject, render: (r) => <Bold v={r.reject} tone="balance" /> },
    { key: 'toPack', header: 'To pack', width: 90, numeric: true, total: true, value: (r) => r.toPack, render: (r) => <Bold v={r.toPack} tone="mid" /> }, { key: 'packed', header: 'Packed', width: 85, numeric: true, total: true, value: (r) => r.packed }, { key: 'stock', header: 'Packed stock', width: 115, numeric: true, total: true, value: (r) => r.stock, render: (r) => <Bold v={r.stock} tone="done" /> }, { key: 'cartons', header: 'Cartons', width: 85, numeric: true, total: true, value: (r) => (r.cartons > 0 ? r.cartons : '') },
    { key: 'audit', header: 'Final audit', width: 110, value: (r) => (r.packed ? AUDIT[r.audit] : ''), render: (r) => (r.packed ? <Badge tone={audited(r) ? 'done' : r.audit === 'FAILED' ? 'balance' : 'mid'}>{AUDIT[r.audit]}</Badge> : '') }, { key: 'shipped', header: 'Shipped', width: 90, numeric: true, total: true, value: (r) => r.shipped }, { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  const shown = ship ? ['state', 'toFinish', 'finished', 'reject', 'toPack', 'sewn'] : [];
  return <>
    <Kpis items={ship ? [{ label: 'Ready to ship', value: add((r) => (audited(r) ? r.stock : 0)), unit: 'pcs', tone: 'green' }, { label: 'Not audited', value: add((r) => (r.audit === 'NONE' ? r.stock : 0)), unit: 'pcs', tone: 'amber' }, { label: 'Audit failed', value: add((r) => (r.audit === 'FAILED' ? r.stock : 0)), unit: 'pcs', tone: 'red' }, { label: 'Packed stock', value: add((r) => r.stock), unit: `pcs · ${fmtNum(add((r) => Math.max(0, r.cartons)))} cartons`, tone: 'blue' }] : [{ label: 'To finish', value: add((r) => r.toFinish), unit: 'pcs', tone: 'amber' }, { label: 'To pack', value: add((r) => r.toPack), unit: 'pcs', tone: 'amber' }, { label: 'Packed stock', value: add((r) => r.stock), unit: 'pcs', tone: 'green' }, { label: 'Audit open', value: add((r) => (audited(r) ? 0 : r.stock)), unit: 'pcs', tone: 'blue' }, { label: 'Reject', value: add((r) => r.reject), unit: 'pcs', tone: 'red' }]} />
    <Tools><Tabs value={state} onChange={setState} items={[['', 'Open'], ...states.map((s) => [s, statusText(STATE, s), of(s).length] as [string, string, number])]} /></Tools>
    <DataGrid storageKey={`packing-jobs-${desk}`} exportName={ship ? 'packed-goods' : 'finishing-jobs'} rows={[...list].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))} columns={columns.filter((c) => !shown.includes(c.key))} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No job here" />
  </>;
}

type Seen = EntryRow & { ccd: string | null; floor: string | null };
function Entries({ desk, rows, full, can, onOpen }: { desk: Desk; rows: Seen[] | null; full: boolean; can: boolean; onOpen: (id: string) => void }) {
  const ship = desk === 'shipment';
  const columns = useMemo<GridColumn<Seen>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, ...(ship ? [{ key: 'challanNo', header: 'Challan', width: 125, value: (r: Seen) => r.challanNo || '' }] : [{ key: 'process', header: 'Process', width: 115, value: (r: Seen) => PROCESS[r.process].label }]),
    { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, ...(ship ? [{ key: 'party', header: 'Forwarder', width: 140, value: (r: Seen) => r.party || '' }] : []), ...(ship ? [{ key: 'styleNo', header: 'Style', width: 130, value: (r: Seen) => r.styleNo }, { key: 'poNo', header: 'PO', width: 120, value: (r: Seen) => r.poNo || '' }] : []), { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'qty', header: 'Qty', width: 90, numeric: true, total: true, value: (r) => r.qty }, ...(ship ? [] : [{ key: 'rejectQty', header: 'Reject', width: 85, numeric: true, total: true, value: (r: Seen) => r.rejectQty || '' }]),
    { key: 'cartons', header: 'Cartons', width: 90, numeric: true, total: true, value: (r) => r.cartons || '' }, ...(ship ? [{ key: 'mode', header: 'Mode', width: 90, value: (r: Seen) => modeText(r.shipMode) }, { key: 'floor', header: 'Floor', width: 95, value: (r: Seen) => r.floor || '' }] : [{ key: 'styleNo', header: 'Style', width: 130, value: (r: Seen) => r.styleNo }]), { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
    { key: 'state', header: 'Status', width: 110, value: (r) => (r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'), render: (r) => <Badge tone={r.reversalOfId ? 'mid' : r.reversed ? 'quiet' : 'done'}>{r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'}</Badge> },
  ], [ship]);
  const modes = byMode(rows || []), total = sum(rows || [], (r) => r.qty), challans = new Set((rows || []).filter((r) => !r.reversalOfId && !r.reversed).map((r) => `${r.date}|${r.challanNo}`)).size;
  return <>{ship && rows && <Kpis items={[{ label: 'Shipped', value: total, unit: `pcs · ${fmtNum(challans)} ${challans === 1 ? 'challan' : 'challans'}`, tone: 'green' }, { label: 'Cartons', value: sum(rows, (r) => r.cartons || 0), tone: 'blue' }, ...SHIP_MODE.filter(([k]) => modes.get(k)).map(([k, l]) => ({ label: `By ${l.toLowerCase()}`, value: modes.get(k)!, unit: 'pcs', tone: k === 'SEA' ? 'blue' as const : 'amber' as const }))]} />}
  <DataGrid storageKey={`packing-entries-${desk}`} exportName={ship ? 'daily-export-report' : 'finishing-entries'} rows={rows || []} columns={columns} rowKey={(r) => r.id} loading={!rows} emptyText={ship ? 'No challan in this period' : 'No entry in this period'} toolbarLeft={full ? <Badge tone="mid">Newest {fmtNum(MAX)} entries</Badge> : undefined} onRowClick={(r) => { if (ship || (can && !r.reversalOfId && !r.reversed)) onOpen(r.id); }} /></>;
}

const BY: [By, string][] = [['date', 'Day'], ['factory', 'Factory'], ['job', 'Job'], ['buyer', 'Buyer'], ['floor', 'Floor']];
function Report({ desk, cut }: { desk: Desk; cut: Cut }) {
  const ship = desk === 'shipment', [by, setBy] = useState<By>('date'), used = useMemo(() => ({ flow: cut.flow.filter((f) => (ship ? f.process === 'SHIP' || f.process === 'PACK' : f.process !== 'SHIP')), parts: cut.parts }), [cut, ship]), list = useMemo(() => report(used, by), [used, by]), days = useMemo(() => report(used, 'date').reverse(), [used]), buyers = useMemo(() => report(used, 'buyer').slice(0, 12), [used]);
  const late = sum(cut.parts, (p) => (p.late ? p.qty : 0)), time = onTime(cut.parts), reject = rejectPct(used.flow), n = (key: keyof ReportRow, header: string): GridColumn<ReportRow> => ({ key, header, width: 95, numeric: true, total: true, value: (r) => (r[key] as number) || '' }), p = (key: 'rejectPct' | 'onTime', header: string): GridColumn<ReportRow> => ({ key, header, width: 95, align: 'right', value: (r) => (r[key] === null ? '' : showPct(r[key])) });
  const head: Record<By, GridColumn<ReportRow>[]> = { date: [{ key: 'date', header: 'Date', width: 100, value: (r) => fmtDate(r.date) }], factory: [{ key: 'factory', header: 'Factory', width: 160, value: (r) => factoryOf(r) || 'No factory' }], job: [{ key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: jobText }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }], buyer: [{ key: 'buyer', header: 'Buyer', width: 160, value: (r) => r.buyer || 'No buyer' }], floor: [{ key: 'floor', header: 'Floor', width: 160, value: (r) => r.floor || 'No line' }] };
  const columns = [...head[by], ...(ship ? [n('packed', 'Packed'), n('shipped', 'Shipped'), n('shipCartons', 'Cartons'), n('late', 'Shipped late'), p('onTime', 'On time')] : [n('sewn', 'Sewn'), n('finished', 'Finished'), n('reject', 'Reject'), p('rejectPct', 'Reject %'), n('packed', 'Packed'), n('packCartons', 'Cartons')])];
  const bars: [string, string, string][] = ship ? [['packed', 'Packed', '#2563eb'], ['shipped', 'Shipped', '#16a34a']] : [['finished', 'Finished', '#2563eb'], ['packed', 'Packed', '#16a34a']];
  const chart = (title: string, l: object[], key: string, tick: (v: string) => string) => <Card title={title}><ResponsiveContainer width="100%" height={210}><BarChart data={l} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey={key} tickFormatter={tick} tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickFormatter={(v) => fmtNum(Number(v))} tickLine={false} axisLine={false} /><Tooltip labelFormatter={(v) => tick(String(v))} formatter={(v) => fmtNum(Number(v))} /><Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />{bars.map(([k, name, fill]) => <Bar {...FX_BAR} key={k} dataKey={k} name={name} fill={fill} maxBarSize={28} />)}</BarChart></ResponsiveContainer></Card>;
  return <>
    <Kpis items={ship ? [{ label: 'Shipped', value: made(cut.flow, 'SHIP'), unit: 'pcs', tone: 'green' }, { label: 'Cartons', value: made(cut.flow, 'SHIP', 'cartons'), tone: 'blue' }, { label: 'On time', value: showPct(time), tone: time === null || time >= 95 ? 'green' : time >= 80 ? 'amber' : 'red' }, { label: 'Shipped late', value: late, unit: 'pcs', tone: 'red' }] : [{ label: 'Finished', value: made(cut.flow, 'FINISH'), unit: 'pcs', tone: 'blue' }, { label: 'Reject', value: showPct(reject), unit: `${fmtNum(made(cut.flow, 'FINISH', 'reject'))} pcs`, tone: 'red' }, { label: 'Packed', value: made(cut.flow, 'PACK'), unit: 'pcs', tone: 'green' }, { label: 'Cartons', value: made(cut.flow, 'PACK', 'cartons'), tone: 'green' }]} />
    {used.flow.length > 0 && <div className="ct-charts">{chart('By day (pcs)', days, 'date', (v) => fmtDay(v))}{chart('By buyer (pcs)', buyers, 'buyer', (v) => v)}</div>}
    <Tools><Tabs<By> value={by} onChange={setBy} items={BY} /></Tools>
    <DataGrid key={by} storageKey={`packing-report-${desk}-${by}`} exportName={`${desk}-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} emptyText="Nothing in this period" />
  </>;
}

/** One job: every colour step by step, the purchase orders and the challans. */
function JobPanel({ job: j, data, desk, onEntry, onClose }: { job: PackJob; data: PackData; desk: Desk; onEntry: (p: Process, j: PackJob) => void; onClose: () => void }) {
  const [list, setList] = useState<EntryRow[]>([]), pos = useMemo(() => poRows([j], data.today), [j, data.today]), next = pos.find((p) => p.left > 0), rows = useMemo(() => colorRows([j]), [j]), reject = sum(rows, (r) => r.reject), finished = sum(rows, (r) => r.finished), can = desk === 'shipment' ? data.canShip : data.canFinish, room = { FINISH: rows.some((r) => r.toFinish), PACK: rows.some((r) => r.toPack), SHIP: rows.some((r) => r.stock) } as Record<string, boolean>;
  useEffect(() => { let on = true; api(`/production/entries?styleId=${j.styleId}&process=SHIP`).then((r) => on && Array.isArray(r) && setList(r)).catch(() => {}); return () => { on = false; }; }, [j.styleId]);
  const q = (n: number) => (n ? fmtNum(n) : '—');
  return (
    <SidePanel title={jobText(j)} onClose={onClose} extra={<>{can && DESK[desk].entry.map((p) => <Button key={p} type="button" disabled={!room[p]} onClick={() => onEntry(p, j)}>+ {PROCESS[p].label}</Button>)}<Link className="nos-btn nos-btn-quiet" href={`/jobs/${encodeURIComponent(j.jobNo)}`}>Job 360</Link></>}>
      <div className="fl-job fl-wide pk-job"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span></div>
      <Facts rows={[['Order', `${fmtNum(j.orderQty)} pcs`], ['Next ship date', next?.ccd ? <span><Due d={next.ccd} today={data.today} open /> · {dayText(next.ccd, data.today)}</span> : j.shippedAll ? 'Shipped' : '—'], ['Sewing line', j.lineName ? `Line ${j.lineName}` : '—'], ['Finishing reject', reject ? showPct((reject / (finished + reject)) * 100) : '—']]} />
      {rows.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Colour</th><th>Order</th><th>Sewn</th><th>To finish</th><th>To pack</th><th>Packed stock</th><th>Audit</th><th>Shipped</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{r.color}</td><td>{r.orderQty === null ? '—' : fmtNum(r.orderQty)}</td><td>{q(r.sewn)}</td><td className={r.toFinish ? 'r' : ''}>{q(r.toFinish)}</td><td className={r.toPack ? 'r' : ''}>{q(r.toPack)}</td><td className="g">{q(r.stock)}</td><td className={r.packed ? (r.audit === 'FAILED' ? 'r' : audited(r) ? 'g' : '') : ''}>{r.packed ? AUDIT[r.audit] : '—'}</td><td>{q(r.shipped)}</td></tr>)}</tbody></table></div>}
      {pos.some((p) => p.no) && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>PO</th><th>Ship date</th><th>Qty</th><th>Shipped</th><th>To ship</th><th>Packed for it</th></tr></thead><tbody>{pos.map((p) => <tr key={p.id}><td>{p.no}</td><td className={p.state === 'PASSED' || p.state === 'SHORT' ? 'r' : ''}>{fmtDate(p.ccd) || '—'}</td><td>{fmtNum(p.qty)}</td><td>{q(p.shipped)}</td><td className={p.left ? 'r' : 'g'}>{q(p.left)}</td><td>{q(p.ready)}</td></tr>)}</tbody></table></div>}
      {list.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Challan</th><th>Date</th><th>PO</th><th>Mode</th><th>Colour</th><th>Pcs</th><th>Cartons</th></tr></thead><tbody>{list.map((e) => <tr key={e.id}><td>{e.challanNo}</td><td>{fmtDate(e.date)}</td><td>{e.poNo || ''}</td><td>{modeText(e.shipMode)}</td><td>{e.color}</td><td>{fmtNum(e.qty)}</td><td>{e.cartons ? fmtNum(e.cartons) : ''}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}
