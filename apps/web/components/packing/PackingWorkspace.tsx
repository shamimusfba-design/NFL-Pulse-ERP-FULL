'use client';
import TaSelect, { TaBars } from '../planning/TaSelect';
import { monthText, weekName, weekOf, weekText } from '../../lib/week';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { barsBy } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { audited, By, byMode, choiceRows, colorRows, ColorRow, Cut, cutPack, dayText, daysTo, dueTone, isWork, made, onTime, PackData, PackJob, pct, PoRow, poRows, rejectPct, report, ReportRow, sum } from '../../lib/packing';
import { choices, Filterable, isFiltered, NO_FILTER, QualityFilter, showPct, startFilter, factoryOf, inFactory } from '../../lib/quality';
import { Facts, Kpis, LoadError, PickList, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { isPast, isSoon, Quick, statusQuick } from '../../lib/quick';
import { useFxScope } from '../fx';
import { ChallanPanel } from '../outside/OutsidePanels';
import { EntryPanel } from '../production/EntryPanel';
import { EntryRow, modeText, PROCESS, SHIP_MODE, Process, StyleHit, todayDhaka } from '../production/floor';
import { ReversePanel } from '../production/FloorWorkspace';
import { ImportPanel } from '../production/ImportPanel';
import Shell from '../Shell';
import { Badge, BarKey, BarList, Button, Card, ColumnChart, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast, FilterRow, useFresh } from '../ui';
import PackSheet, { AUDIT, EMPTY_SHEET, Sheet } from './PackSheet';
import { LIMIT } from '../../lib/limits';
import '../merch/merch.css';
import '../quality/quality.css';
import '../cutting/cutting.css';
import './packing.css';

type Desk = 'finishing' | 'shipment';
type Tab = 'orders' | 'jobs' | 'sheet' | 'entries' | 'report';
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
const DESK = {
  finishing: { title: 'Finishing & Packing', entry: ['FINISH', 'PACK'] as Process[], tabs: [['jobs', 'Jobs'], ['sheet', 'Day entry'], ['entries', 'Entries'], ['report', 'Report']] as [Tab, string][] },
  shipment: { title: 'Shipment', entry: ['SHIP'] as Process[], tabs: [['orders', 'Orders'], ['jobs', 'Packed goods'], ['sheet', 'New challan'], ['entries', 'Challans'], ['report', 'Report']] as [Tab, string][] },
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
  const [data, setData] = useState<PackData | null>(null), [entries, setEntries] = useState<EntryRow[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>(ship ? 'orders' : 'jobs'), [panel, setPanel] = useState<Panel | null>(null), [sheet, setSheet] = useState<Sheet>(EMPTY_SHEET);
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
  useEffect(() => { load(); }, [load]); useFresh(load);

  const cut = useMemo(() => (data ? cutPack(data, filter) : null), [data, filter]), pool = useMemo<Filterable[]>(() => (data ? choiceRows(data, desk) : []), [data, desk]), all = useMemo(() => (data ? colorRows(data.jobs) : []), [data]);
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
      <FilterRow>
        <Text aria-label="Search job, style, colour or PO" placeholder="Job, style, colour or PO" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </FilterRow>
      <LoadError error={error} retry={load} />
      {!data || !cut ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'orders' && <Orders rows={cut.pos} data={data} filter={filter} setFilter={setFilter} onOpen={openJob} />}
        {tab === 'jobs' && <Jobs key={desk} desk={desk} rows={cut.colors} data={data} filter={filter} setFilter={setFilter} today={data.today} onOpen={openJob} />}
        {tab === 'sheet' && can && <PackSheet desk={desk} rows={cut.colors} all={all} today={data.today} sheet={sheet} setSheet={setSheet} onSaved={saved} />}
        {tab === 'entries' && <Entries desk={desk} rows={seen} full={(entries?.length || 0) >= MAX} can={can} onOpen={(id) => { const row = entries!.find((e) => e.id === id)!; if (ship || can) setPanel({ kind: 'entryRow', row }); }} />}
        {tab === 'report' && <Report desk={desk} data={data} filter={filter} setFilter={setFilter} />}
      </>}
      {job && data && <JobPanel key={job.styleId} job={job} data={data} desk={desk} onEntry={openEntry} onClose={close} />}
      {panel?.kind === 'entry' && <EntryPanel key={panel.process} process={panel.process} initial={panel.style} lines={[]} onClose={close} onSaved={saved} />}
      {panel?.kind === 'excel' && <ImportPanel processes={def.entry} onClose={close} onSaved={saved} />}
      {panel?.kind === 'entryRow' && (ship ? <ChallanPanel row={panel.row} rows={entries || []} canCorrect={can} onClose={close} onSaved={(t) => { close(); saved(t); }} /> : <ReversePanel row={panel.row} onClose={close} onSaved={saved} />)}
    </div>
  );
}

/** Every purchase order against what was shipped. */
function Orders({ rows, data, filter, setFilter, onOpen }: { rows: PoRow[]; data: PackData; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onOpen: (id: string) => void }) {
  const { today } = data, fx = useFxScope(), isOpen = (r: PoRow) => r.state !== 'SHIPPED', x = useCross<PoRow>([...statusQuick<PoRow>({ ...PO_STATE, OPEN: ['Later', 'blue'] }, (r) => r.state, ['PASSED', 'SHORT', 'READY', 'OPEN', 'SHIPPED']),
    { key: 'soon', label: 'Ships soon', tone: 'amber', card: true, test: (r) => isOpen(r) && isSoon(r.ccd, today, LIMIT.shipAmber) }, { key: 'packed', label: 'Packed', tone: 'green', card: true, test: (r) => isOpen(r) && r.ready > 0 }]), open = x.rows(rows, 'cards').filter(isOpen), past = open.filter((r) => r.state === 'PASSED'), soon = open.filter((r) => isSoon(r.ccd, today, LIMIT.shipAmber)), left = (l: PoRow[]) => sum(l, (r) => r.left), ready = (l: PoRow[]) => sum(l, (r) => r.ready), sorted = useMemo(() => [...rows].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9')), [rows]);
  // what is past its date stands in one bar, the coming weeks after it
  const ofWeek = useMemo(() => cutPack(data, filter, 'week').pos, [data, filter]), ofBuyer = useMemo(() => cutPack(data, filter, 'buyer').pos, [data, filter]);
  const weeks = (() => { const l = x.rows(ofWeek), gone = (r: PoRow) => r.state === 'PASSED'; return [...barsBy(l.filter(gone), () => '', [['red', (r) => r.left]], { none: 'Date passed' }), ...barsBy(l.filter((r) => !gone(r)), (r) => (r.ccd ? weekOf(r.ccd) : ''), [['green', (r) => r.ready], ['blue', (r) => r.left - r.ready]], { sort: 'id', top: 6, keep: filter.week, name: weekName, none: 'No ship date', rest: (n) => (n === 1 ? '1 later week' : `${n} later weeks`) })]; })();
  const buyers = barsBy(x.rows(ofBuyer), (r) => r.buyer, [['red', (r) => (r.state === 'PASSED' ? r.left : 0)], ['blue', (r) => (r.state === 'PASSED' ? 0 : r.left)]], { keep: filter.buyer, none: 'No buyer' });
  const columns = useMemo<GridColumn<PoRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 150, value: (r) => statusText(PO_STATE, r.state), render: (r) => <Status map={PO_STATE} value={r.state} /> }, { key: 'po', header: 'PO', width: 120, value: (r) => r.no }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'destination', header: 'Destination', width: 115, value: (r) => r.destination || '' },
    { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd), render: (r) => <Due d={r.ccd} today={today} open={r.left > 0} /> }, { key: 'days', header: 'Days left', width: 95, align: 'right', value: (r) => (r.left > 0 && r.ccd ? dayText(r.ccd, today) : '') },
    { key: 'qty', header: 'PO qty', width: 95, numeric: true, total: true, value: (r) => r.qty }, { key: 'shipped', header: 'Shipped', width: 95, numeric: true, total: true, value: (r) => r.shipped }, { key: 'left', header: 'To ship', width: 95, numeric: true, total: true, value: (r) => r.left, render: (r) => <Bold v={r.left} tone="balance" /> }, { key: 'ready', header: 'Packed for it', width: 115, numeric: true, total: true, value: (r) => r.ready, render: (r) => <Bold v={r.ready} tone="done" /> },
    { key: 'doneOn', header: 'Shipped on', width: 105, value: (r) => fmtDate(r.doneOn), render: (r) => <span style={r.doneOn && r.ccd && r.doneOn > r.ccd ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.doneOn)}</span> }, { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  return <>
    <Kpis {...x.cards} items={[{ label: 'To ship', value: left(open), unit: `pcs · ${fmtNum(open.length)} orders`, tone: 'blue' }, { label: 'Date passed', value: left(past), unit: `pcs · ${fmtNum(past.length)} orders`, tone: 'red', pick: 'PASSED' }, { label: `Ships in ${LIMIT.shipAmber} days`, value: left(soon), unit: `pcs · ${pct(ready(soon), left(soon)) ?? 0}% packed`, tone: 'amber', pick: 'soon' }, { label: 'Packed for them', value: ready(open), unit: 'pcs', tone: 'green', pick: 'packed' }]} />
    <div className="mh-two" {...fx}>
      <Card title="To ship by week" action={<BarKey items={[['green', 'Packed'], ['blue', 'To pack'], ['red', 'Date passed']]} />}><BarList items={weeks} picked={filter.week} onPick={(id) => setFilter(toggle(filter, 'week', id))} /></Card>
      <Card title="To ship by buyer" action={<BarKey items={[['blue', 'In time'], ['red', 'Date passed']]} />}><BarList items={buyers} picked={filter.buyer} onPick={(id) => setFilter(toggle(filter, 'buyer', id))} /></Card>
    </div>
    <DataGrid storageKey="shipment-orders" exportName="shipment-orders" {...x.table(sorted)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No order here" quickBase={isOpen} />
  </>;
}

const workOf = (r: ColorRow) => (isWork(r) ? r.toFinish + r.toPack : 0);
/** Days that the oldest pieces wait for finishing or packing. */
const waitOf = (r: ColorRow, today: string) => { const since = [r.toFinish > 0 ? r.finishSince : null, r.toPack > 0 ? r.packSince : null].filter(Boolean).sort()[0]; return isWork(r) && since ? Math.max(0, -daysTo(since, today)!) : null; };
/** Every job and colour, step by step. */
function Jobs({ desk, rows, data, filter, setFilter, today, onOpen }: { desk: Desk; rows: ColorRow[]; data: PackData; filter: QualityFilter; setFilter: (f: QualityFilter) => void; today: string; onOpen: (id: string) => void }) {
  const ship = desk === 'shipment', states = ship ? (['READY', 'AUDIT', 'FAILED', 'SHIPPED'] as const) : (['FAILED', 'FINISH', 'PACK', 'AUDIT', 'READY', 'SHIPPED'] as const), base = ship ? rows.filter((r) => r.packed > 0) : rows;
  const isOpen = (r: ColorRow) => r.state !== 'SHIPPED' && r.state !== 'SEWING' && (!ship || r.stock > 0), is = (r: ColorRow, s: string) => (s === 'READY' && ship ? r.stock > 0 && audited(r) : s === 'AUDIT' && ship ? r.stock > 0 && r.audit === 'NONE' : r.state === s);
  const quick: Quick<ColorRow>[] = [{ key: 'late', label: 'Ship date passed', tone: 'red', test: (r) => isOpen(r) && isPast(r.due, today) }, ...states.map((s): Quick<ColorRow> => ({ key: s, label: STATE[s][0], tone: STATE[s][1], test: (r) => is(r, s) })), ...(ship ? [] : [{ key: 'long', label: `Waiting over ${LIMIT.packLong} days`, tone: 'amber' as const, test: (r: ColorRow) => (waitOf(r, today) || 0) > LIMIT.packLong }]),
    ...(ship ? [] : [{ key: 'finish', label: 'To finish', tone: 'blue' as const, card: true, test: (r: ColorRow) => isWork(r) && r.toFinish > 0 }, { key: 'pack', label: 'To pack', tone: 'blue' as const, card: true, test: (r: ColorRow) => isWork(r) && r.toPack > 0 }, { key: 'audit', label: 'Audit open', tone: 'amber' as const, card: true, test: (r: ColorRow) => r.stock > 0 && !audited(r) }, { key: 'past', label: 'Date passed', tone: 'red' as const, card: true, test: (r: ColorRow) => isPast(r.due, today) && workOf(r) > 0 }])], fx = useFxScope(), x = useCross(quick), seen = x.rows(base, 'cards'), work = seen.filter(isWork), add = (f: (r: ColorRow) => number) => sum(seen, f), sorted = useMemo(() => (ship ? rows.filter((r) => r.packed > 0) : [...rows]).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), [ship, rows]);
  const byTa = useMemo(() => (ship ? [] : cutPack(data, filter, 'ta').colors), [ship, data, filter]), ofFloor = useMemo(() => (ship ? [] : cutPack(data, filter, 'floor').colors.filter(isWork)), [ship, data, filter]), byFloor = barsBy(x.rows(ofFloor), (r) => r.floor, [['amber', (r) => r.toFinish], ['blue', (r) => r.toPack]], { none: 'No line planned', keep: filter.floor });
  const pace = (step: 'FINISH' | 'PACK', qty: number) => (data.pace[step] && !isFiltered(filter) && qty ? ` · ${Math.round((qty / data.pace[step]!) * 10) / 10} days of work` : ''), toFinish = sum(work, (r) => r.toFinish), toPack = sum(work, (r) => r.toPack), past = work.filter((r) => isPast(r.due, today) && workOf(r) > 0);
  const columns = useMemo<GridColumn<ColorRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 125, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> }, { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'due', header: 'Ship date', width: 95, value: (r) => fmtDate(r.due), render: (r) => <Due d={r.due} today={today} open={r.state !== 'SHIPPED'} /> },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty ?? '' }, { key: 'sewn', header: 'Sewn', width: 85, numeric: true, total: true, value: (r) => r.sewn }, { key: 'toFinish', header: 'To finish', width: 95, numeric: true, total: true, value: (r) => r.toFinish, render: (r) => <Bold v={r.toFinish} tone="mid" /> }, { key: 'finished', header: 'Finished', width: 90, numeric: true, total: true, value: (r) => r.finished }, { key: 'reject', header: 'Reject', width: 80, numeric: true, total: true, value: (r) => r.reject, render: (r) => <Bold v={r.reject} tone="balance" /> },
    { key: 'toPack', header: 'To pack', width: 90, numeric: true, total: true, value: (r) => r.toPack, render: (r) => <Bold v={r.toPack} tone="mid" /> }, { key: 'packed', header: 'Packed', width: 85, numeric: true, total: true, value: (r) => r.packed }, { key: 'stock', header: 'Packed stock', width: 115, numeric: true, total: true, value: (r) => r.stock, render: (r) => <Bold v={r.stock} tone="done" /> }, { key: 'cartons', header: 'Cartons', width: 85, numeric: true, total: true, value: (r) => (r.cartons > 0 ? r.cartons : '') },
    { key: 'audit', header: 'Final audit', width: 110, value: (r) => (r.packed ? AUDIT[r.audit] : ''), render: (r) => (r.packed ? <Badge tone={audited(r) ? 'done' : r.audit === 'FAILED' ? 'balance' : 'mid'}>{AUDIT[r.audit]}</Badge> : '') }, { key: 'shipped', header: 'Shipped', width: 90, numeric: true, total: true, value: (r) => r.shipped }, { key: 'wait', header: 'Days waiting', width: 115, numeric: true, value: (r) => waitOf(r, today) ?? '' }, { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  const shown = ship ? ['state', 'toFinish', 'finished', 'reject', 'toPack', 'sewn', 'wait'] : [];
  return <>
    <Kpis {...x.cards} items={ship ? [{ label: 'Ready to ship', value: add((r) => (audited(r) ? r.stock : 0)), unit: 'pcs', tone: 'green', pick: 'READY' }, { label: 'Not audited', value: add((r) => (r.audit === 'NONE' ? r.stock : 0)), unit: 'pcs', tone: 'amber', pick: 'AUDIT' }, { label: 'Audit failed', value: add((r) => (r.audit === 'FAILED' ? r.stock : 0)), unit: 'pcs', tone: 'red', pick: 'FAILED' }, { label: 'Packed stock', value: add((r) => r.stock), unit: `pcs · ${fmtNum(add((r) => Math.max(0, r.cartons)))} cartons`, tone: 'blue' }] : [{ label: 'To finish', value: toFinish, unit: `pcs${pace('FINISH', toFinish)}`, tone: 'blue', pick: 'finish' }, { label: 'To pack', value: toPack, unit: `pcs${pace('PACK', toPack)}`, tone: 'blue', pick: 'pack' }, { label: 'Ship date passed', value: sum(past, workOf), unit: `pcs · ${fmtNum(new Set(past.map((r) => r.styleId)).size)} jobs`, tone: 'red', pick: 'past' }, { label: 'Audit open', value: add((r) => (audited(r) ? 0 : r.stock)), unit: 'pcs packed', tone: 'amber', pick: 'audit' }]} />
    {!ship && <div className="mh-two" {...fx}>
      <TaBars title="To finish and pack by T&A end" step="finishing" rows={x.rows(byTa)} left={workOf} filter={filter} setFilter={setFilter} />
      <Card title="To finish and pack by floor" action={<BarKey items={[['amber', 'To finish'], ['blue', 'To pack']]} />}><BarList items={byFloor} picked={filter.floor} onPick={(id) => setFilter({ ...toggle(filter, 'floor', id), line: '' })} /></Card>
    </div>}
    <DataGrid storageKey={`packing-jobs-${desk}`} exportName={ship ? 'packed-goods' : 'finishing-jobs'} {...x.table(sorted)} columns={columns.filter((c) => !shown.includes(c.key))} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No job here" quickBase={isOpen} />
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
function Report({ desk, data, filter, setFilter }: { desk: Desk; data: PackData; filter: QualityFilter; setFilter: (f: QualityFilter) => void }) {
  const ship = desk === 'shipment', [by, setBy] = useState<By>('date'), x = useCross<{ date: string }>([], { date: { of: (r) => r.date, name: fmtDate } }), day = x.chart('date');
  const all = useMemo(() => { const of = (skip?: keyof QualityFilter) => { const c = cutPack(data, filter, skip); return { flow: c.flow.filter((f) => (ship ? f.process === 'SHIP' || f.process === 'PACK' : f.process !== 'SHIP')), parts: c.parts }; }; return { all: of(), buyer: of('buyer'), list: of(by === 'date' || by === 'job' ? undefined : by) }; }, [data, filter, ship, by]);
  const left = (c: Pick<Cut, 'flow' | 'parts'>, skip = '') => ({ flow: x.rows(c.flow, skip), parts: x.rows(c.parts, skip) }), used = left(all.all), cut = used, list = report(left(all.list, by === 'date' ? 'date' : ''), by), days = report(left(all.all, 'date'), 'date').reverse(), buyers = report(left(all.buyer), 'buyer').filter((r, i) => i < 12 || r.buyer === filter.buyer);
  // a click on a line of the table chooses it for the whole page, as a click on a bar does
  const idOf = (r: ReportRow) => (by === 'date' ? r.date : by === 'factory' ? factoryOf(r) : by === 'job' ? '' : r[by] || ''), chosen = by === 'date' ? day.picked : by === 'job' ? '' : filter[by], pick = (r: ReportRow) => { const id = idOf(r); if (by === 'date') day.onPick(id); else if (id && by === 'factory') setFilter(inFactory(filter, chosen === id ? '' : id)); else if (id && by !== 'job') setFilter(toggle(filter, by, id)); };
  const late = sum(cut.parts, (p) => (p.late ? p.qty : 0)), time = onTime(cut.parts), reject = rejectPct(used.flow), n = (key: keyof ReportRow, header: string): GridColumn<ReportRow> => ({ key, header, width: 95, numeric: true, total: true, value: (r) => (r[key] as number) || '' }), p = (key: 'rejectPct' | 'onTime', header: string): GridColumn<ReportRow> => ({ key, header, width: 95, align: 'right', value: (r) => (r[key] === null ? '' : showPct(r[key])) });
  const head: Record<By, GridColumn<ReportRow>[]> = { date: [{ key: 'date', header: 'Date', width: 100, value: (r) => fmtDate(r.date) }], factory: [{ key: 'factory', header: 'Factory', width: 160, value: (r) => factoryOf(r) || 'No factory' }], job: [{ key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: jobText }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }], buyer: [{ key: 'buyer', header: 'Buyer', width: 160, value: (r) => r.buyer || 'No buyer' }], floor: [{ key: 'floor', header: 'Floor', width: 160, value: (r) => r.floor || 'No line' }] };
  const columns = [...head[by], ...(ship ? [n('packed', 'Packed'), n('shipped', 'Shipped'), n('shipCartons', 'Cartons'), n('late', 'Shipped late'), p('onTime', 'On time')] : [n('sewn', 'Sewn'), n('finished', 'Finished'), n('reject', 'Reject'), p('rejectPct', 'Reject %'), n('packed', 'Packed'), n('packCartons', 'Cartons')])];
  const bars: [string, string, string][] = ship ? [['packed', 'Packed', '#2563eb'], ['shipped', 'Shipped', '#16a34a']] : [['finished', 'Finished', '#2563eb'], ['packed', 'Packed', '#16a34a']];
  return <>
    <Kpis items={ship ? [{ label: 'Shipped', value: made(cut.flow, 'SHIP'), unit: 'pcs', tone: 'green' }, { label: 'Cartons', value: made(cut.flow, 'SHIP', 'cartons'), tone: 'blue' }, { label: 'On time', value: showPct(time), tone: time === null || time >= 95 ? 'green' : time >= 80 ? 'amber' : 'red' }, { label: 'Shipped late', value: late, unit: 'pcs', tone: 'red' }] : [{ label: 'Finished', value: made(cut.flow, 'FINISH'), unit: 'pcs', tone: 'blue' }, { label: 'Reject', value: showPct(reject), unit: `${fmtNum(made(cut.flow, 'FINISH', 'reject'))} pcs`, tone: 'red' }, { label: 'Packed', value: made(cut.flow, 'PACK'), unit: 'pcs', tone: 'green' }, { label: 'Cartons', value: made(cut.flow, 'PACK', 'cartons'), tone: 'green' }]} />
    {used.flow.length > 0 && <div className="ct-charts"><ColumnChart title="By day (pcs)" rows={days} x="date" name={fmtDay} bars={bars} {...day} /><ColumnChart title="By buyer (pcs)" rows={buyers} x="buyer" bars={bars} picked={filter.buyer} onPick={(id) => setFilter(toggle(filter, 'buyer', id))} /></div>}
    <Tools><Tabs<By> value={by} onChange={setBy} items={BY} /></Tools>
    <DataGrid key={by} storageKey={`packing-report-${desk}-${by}`} exportName={`${desk}-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={chosen ? list.find((r) => idOf(r) === chosen)?.id : undefined} onRowClick={by === 'job' ? undefined : pick} emptyText="Nothing in this period" />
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
