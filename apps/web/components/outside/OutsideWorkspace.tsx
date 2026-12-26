'use client';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { daysSince, group, sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { bySupplier, dueOf, Holding, isLate, OutFlow, OutJob, OutsideData, Placed, placed, placeJobs, rejectPct, stateOf } from '../../lib/outside';
import { PrintHouse, printRows } from '../../lib/print-desk';
import { IN_HOUSE } from '../../lib/print-house';
import { choices, filterQuality, isFiltered, NO_FILTER, QualityFilter, showPct, startFilter, inFactory } from '../../lib/quality';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import PrintHouseBoard from '../print-house/PrintHouseBoard';
import { PartPanel, RunPanel, SetupPanel } from '../print-house/PrintPanels';
import { PrintPrograms } from '../print-house/PrintPrograms';
import { EntryPanel } from '../production/EntryPanel';
import { EntryRow, PROCESS, Process, StyleHit, todayDhaka } from '../production/floor';
import { ImportPanel } from '../production/ImportPanel';
import Shell from '../Shell';
import { WorkOrders } from '../subcontract/SubcontractWorkspace';
import { Badge, Button, Card, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import OutsideBoard from './OutsideBoard';
import { ChallanPanel, JobPanel } from './OutsidePanels';
import { LIMIT } from '../../lib/limits';
import '../quality/quality.css';
import '../cutting/cutting.css';

type Tab = 'board' | 'house' | 'parts' | 'jobs' | 'orders' | 'entries' | 'report';
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
const KIND = { PRINT: { name: 'Printing', type: 'PRINTING', send: 'PRINT_SEND', receive: 'PRINT_RECEIVE' }, EMB: { name: 'Embroidery', type: 'EMBROIDERY', send: 'EMB_SEND', receive: 'EMB_RECEIVE' } } as const;
const STATE: StatusMap = { LATE: ['Late', 'red'], SEND: ['To send', 'amber'], OUT: ['Outside', 'blue'], SHORT: ['Partly done', 'amber'], CUT: ['Not cut yet', null], DONE: ['Back', 'green'] };
type Panel = { kind: 'job'; id: string } | { kind: 'entry'; process: Process; style?: StyleHit | null; party?: string; color?: string } | { kind: 'excel' } | { kind: 'challan'; row: EntryRow } | { kind: 'part'; id: string } | { kind: 'setup'; id?: string } | { kind: 'run'; id?: string };
const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' }, jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo, r.buyer), key = (v: string | null) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const Bold = ({ v, tone }: { v: number; tone: string }) => <b style={v ? { color: `var(--nos-${tone})` } : { opacity: 0.5 }}>{fmtNum(v)}</b>;

const NO_JOBS: OutsideData['jobs'] = [];
export default function OutsideWorkspace({ kind }: { kind: 'PRINT' | 'EMB' }) { return <Shell title={KIND[kind].name}><ToastProvider><Workspace kind={kind} /></ToastProvider></Shell>; }

function Workspace({ kind }: { kind: 'PRINT' | 'EMB' }) {
  const { show: toast } = useToast(), k = KIND[kind];
  const [data, setData] = useState<OutsideData | null>(null), [entries, setEntries] = useState<EntryRow[] | null>(null), [house, setHouse] = useState<PrintHouse | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('board'), [panel, setPanel] = useState<Panel | null>(null);
  const [period, setPeriod] = useState<Period>('today'), [dates, setDates] = useState({ from: todayDhaka(-6), to: todayDhaka() }), [filter, setFilter] = useState<QualityFilter>(startFilter), [party, setParty] = useState('');
  const [from, to] = period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  const asked = useRef(0), withEntries = tab === 'entries', inHouse = tab === 'house' || tab === 'parts';
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    try {
      const [d, e, h] = await Promise.all([api(`/production/outside?kind=${kind}&from=${from}&to=${to}`), withEntries ? api(`/production/entries?process=${KIND[kind].send},${KIND[kind].receive}&from=${from}&to=${to}`) : null, inHouse ? api(`/production/print-house?from=${from}&to=${to}`) : null]);
      if (!Array.isArray(d?.holding) || (withEntries && !Array.isArray(e)) || (inHouse && !Array.isArray(h?.programs))) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData(d); setEntries(e); if (h) setHouse(h); setError(''); }
    } catch (err: any) { if (n === asked.current) setError(err.message); }
  }, [kind, from, to, withEntries, inHouse]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);

  const all = useMemo(() => { if (!data) return null; const places = placeJobs(data.jobs); return { jobs: data.jobs, holding: placed(data.holding, places), flow: placed(data.flow, places), orders: placed(data.orders, places) }; }, [data]);
  const cut = useMemo(() => all && { jobs: filterQuality(all.jobs, filter), holding: filterQuality(all.holding, filter), flow: filterQuality(all.flow, filter), orders: filterQuality(all.orders, filter) }, [all, filter]);
  // The board gets every supplier, so the pressed one stays beside the others; the lists show only its rows.
  const mine = useMemo(() => {
    if (!cut || !party) return cut;
    const holding = cut.holding.filter((h) => h.partyKey === party), ids = new Set(holding.map((h) => `${h.styleId}|${h.color}`));
    return { jobs: cut.jobs.filter((j) => ids.has(j.id)), holding, flow: cut.flow.filter((f) => f.partyKey === party), orders: cut.orders.filter((o) => key(o.vendorName) === party) };
  }, [cut, party]);
  const parts = useMemo(() => (house && data ? printRows(house.programs, placeJobs(data.jobs)) : null), [house, data]), shownParts = useMemo(() => parts && filterQuality(parts, filter), [parts, filter]);
  const seen = useMemo(() => { if (!entries || !data) return null; const places = placeJobs(data.jobs); return filterQuality(entries.map((e) => ({ merchandiser: null, ccd: null, ...places.get(e.styleId), ...e, floor: places.get(e.styleId)?.floor || null, lineId: places.get(e.styleId)?.lineId || null, lineName: places.get(e.styleId)?.lineName || null })), filter).filter((e) => !party || key(e.party) === party); }, [entries, data, filter, party]);

  const saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]), close = useCallback(() => setPanel(null), []);
  const openEntry = async (process: Process, j?: { jobNo: string; styleId: string }, to?: string, color?: string) => {
    const hits = j ? await api(`/production/styles?q=${encodeURIComponent(j.jobNo)}&process=${process}`).catch(() => []) : [];
    setPanel({ kind: 'entry', process, color, style: Array.isArray(hits) ? hits.find((h: StyleHit) => h.styleId === j?.styleId) : null, party: to || (party && data?.holding.find((h) => h.partyKey === party)?.party) || undefined });
  };
  const suppliers = useMemo(() => [...new Map([...(data?.holding || []).map((h) => [h.partyKey, h.party] as const), ...(data?.orders || []).map((o) => [key(o.vendorName), o.vendorName] as const)])].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const select = (f: 'month' | 'week' | 'mr' | 'buyer' | 'floor', label: string, any: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[f]} onChange={(e) => setFilter({ ...filter, [f]: e.target.value })}><option value="">{any}</option>{choices(data?.jobs || [], filter, f).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <><PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step={kind === 'PRINT' ? 'printing' : 'embroidery'} pool={data?.jobs || NO_JOBS} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}
    {!inHouse && <FilterSelect aria-label="Supplier" value={party} onChange={(e) => setParty(e.target.value)}><option value="">All suppliers</option>{suppliers.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</FilterSelect>}</>;
  const periodText = from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`, can = (p: Process) => !!data && (p === k.send ? data.canSend : data.canReceive);
  return (
    <div className="fl-page">
      <Tools>
        {inHouse && house?.canWork && <><Button variant="primary" onClick={() => setPanel({ kind: 'run' })}>+ Print production</Button><Button onClick={() => setPanel({ kind: 'setup' })}>+ Printed part</Button></>}
        {!inHouse && ([k.send, k.receive] as Process[]).filter(can).map((p, i) => <Button key={p} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => openEntry(p)}>+ {PROCESS[p].label}</Button>)}
        {!inHouse && data && (data.canSend || data.canReceive) && <Button onClick={() => setPanel({ kind: 'excel' })}>Excel</Button>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={[['board', 'Board'], ...(kind === 'PRINT' ? [['house', 'In-house'], ['parts', 'Print program']] as [Tab, string][] : []), ['jobs', 'Jobs'], ['orders', 'Work orders'], ['entries', 'Challans'], ['report', 'Report']]} />
      </Tools>
      <div className="qc-filter">
        <Text aria-label="Search job, style or colour" placeholder="Job, style or colour" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {(isFiltered(filter) || (party && !inHouse)) && <Button size="sm" variant="quiet" onClick={() => { setFilter(NO_FILTER); setParty(''); }}>Clear</Button>}
      </div>
      <LoadError error={error} retry={load} />
      {!data || !cut || !mine || (inHouse && !shownParts) ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'board' && <OutsideBoard name={k.name} data={data} jobs={cut.jobs} holding={cut.holding} flow={cut.flow} period={periodText} filter={filter} setFilter={setFilter} party={party} setParty={setParty} filters={filters} onJob={(id) => setPanel({ kind: 'job', id })} />}
        {tab === 'house' && house && shownParts && <PrintHouseBoard house={house} rows={shownParts} period={periodText} filter={filter} setFilter={setFilter} filters={filters} onPart={(id) => setPanel({ kind: 'part', id })} />}
        {tab === 'parts' && shownParts && <PrintPrograms rows={shownParts} onPart={(id) => setPanel({ kind: 'part', id })} />}
        {tab === 'jobs' && <Jobs rows={mine.jobs} data={data} holding={mine.holding} onOpen={(id) => setPanel({ kind: 'job', id })} />}
        {tab === 'orders' && <WorkOrders rows={mine.orders} can={data.canOrder} canMove={data.canSend} process={k.type} onSaved={saved} />}
        {tab === 'entries' && <Entries rows={seen} onOpen={(row) => setPanel({ kind: 'challan', row })} />}
        {tab === 'report' && <Report data={data} holding={mine.holding} flow={mine.flow} />}
      </>}
      {data && panel && (panel.kind === 'job' ? <JobPanel key={panel.id} rows={data.jobs.filter((j) => j.styleId === panel.id)} holding={data.holding.filter((h) => h.styleId === panel.id)} today={data.today} send={k.send} receive={k.receive} canSend={data.canSend} canReceive={data.canReceive} onEntry={openEntry} onClose={close} />
        : panel.kind === 'entry' ? <EntryPanel key={panel.process} process={panel.process} initial={panel.style} start={{ color: panel.color }} party={panel.party} lines={[]} onClose={close} onSaved={saved} />
        : panel.kind === 'excel' ? <ImportPanel processes={([k.send, k.receive] as Process[]).filter(can)} onClose={close} onSaved={saved} />
        : panel.kind === 'part' ? house && parts && (() => { const row = parts.find((p) => p.id === panel.id); return row ? <PartPanel key={row.id} house={house} row={row} rows={parts} onSetup={() => setPanel({ kind: 'setup', id: row.id })} onRun={() => setPanel({ kind: 'run', id: row.id })} onHand={data.canReceive ? () => openEntry('PRINT_RECEIVE', row, IN_HOUSE, row.color) : undefined} onClose={close} onSaved={saved} /> : null; })()
        : panel.kind === 'setup' ? house && parts && <SetupPanel key={panel.id || 'new'} house={house} row={parts.find((p) => p.id === panel.id)} jobs={parts} onClose={close} onSaved={(t) => { close(); saved(t); }} />
        : panel.kind === 'run' ? house && parts && <RunPanel key={panel.id || 'new'} house={house} rows={parts} start={parts.find((p) => p.id === panel.id)} onClose={close} onSaved={saved} />
        : <ChallanPanel row={panel.row} rows={entries || []} canCorrect={can(panel.row.process)} onClose={close} onSaved={(t) => { close(); saved(t); }} />)}
    </div>
  );
}

function Jobs({ rows, data, holding, onOpen }: { rows: OutJob[]; data: OutsideData; holding: Holding[]; onOpen: (id: string) => void }) {
  const list = useMemo(() => { const by = group(holding, (h) => `${h.styleId}|${h.color}`); return rows.map((r) => { const own = by.get(r.id) || [], out = own.filter((h) => h.out > 0); return { ...r, state: stateOf(r, own, data.today), at: out.map((h) => h.party).join(', '), due: out.map(dueOf).filter(Boolean).sort()[0] || null }; }); }, [rows, holding, data.today]);
  type Row = (typeof list)[number];
  const columns = useMemo<GridColumn<Row>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'state', header: 'Status', width: 115, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> }, { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'artwork', header: 'Artwork', width: 150, value: (r) => r.artwork || '' },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'cut', header: 'Cut', width: 85, numeric: true, total: true, value: (r) => r.cut }, { key: 'toSend', header: 'To send', width: 90, numeric: true, total: true, value: (r) => r.toSend, render: (r) => <Bold v={r.toSend} tone="mid" /> }, { key: 'sent', header: 'Sent', width: 85, numeric: true, total: true, value: (r) => r.sent }, { key: 'back', header: 'Back', width: 85, numeric: true, total: true, value: (r) => r.back }, { key: 'reject', header: 'Reject', width: 80, numeric: true, total: true, value: (r) => r.reject, render: (r) => <Bold v={r.reject} tone="balance" /> }, { key: 'out', header: 'Outside', width: 90, numeric: true, total: true, value: (r) => r.out, render: (r) => <Bold v={r.out} tone={r.state === 'LATE' ? 'balance' : 'ink'} /> },
    { key: 'at', header: 'Supplier', width: 150, value: (r) => r.at }, { key: 'due', header: 'Due back', width: 95, value: (r) => fmtDate(r.due), render: (r) => <span style={r.state === 'LATE' ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.due)}</span> },
    { key: 'line', header: 'Line', width: 70, value: (r) => r.lineName || '' }, { key: 'neededBy', header: 'Needed by', width: 105, value: (r) => fmtDate(r.neededBy) }, { key: 'sewingStart', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.sewingStart) }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], []);
  const add = (f: (r: Row) => number) => sum(list, f), late = holding.filter((h) => isLate(h, data.today));
  return <>
    <Kpis items={[{ label: 'To send', value: add((r) => r.toSend), unit: 'pcs', tone: 'amber' }, { label: 'With suppliers', value: add((r) => r.out), unit: 'pcs', tone: 'blue' }, { label: 'Late', value: sum(late, (h) => h.out), unit: 'pcs', tone: 'red' }, { label: 'Back', value: add((r) => r.back), unit: 'good pcs', tone: 'green' }, { label: 'Not marked in the order', value: data.undecided, unit: 'jobs', tone: 'amber' }]} />
    <DataGrid storageKey={`outside-jobs-${data.kind}`} exportName={`${KIND[data.kind].name.toLowerCase()}-jobs`} rows={list} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.styleId)} emptyText="No job found" />
  </>;
}

function Entries({ rows, onOpen }: { rows: EntryRow[] | null; onOpen: (r: EntryRow) => void }) {
  const columns = useMemo<GridColumn<EntryRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'way', header: 'Way', width: 75, value: (r) => (r.process.endsWith('SEND') ? 'Out' : 'In'), render: (r) => (r.process.endsWith('SEND') ? <Badge tone="mid">Out</Badge> : <Badge tone="done">In</Badge>) }, { key: 'challanNo', header: 'Challan', width: 115, value: (r) => r.challanNo || '' }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'party', header: 'Supplier', width: 150, value: (r) => r.party || '' }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'color', header: 'Colour', width: 120, value: (r) => r.color },
    { key: 'sent', header: 'Sent', width: 85, numeric: true, total: true, value: (r) => (r.process.endsWith('SEND') ? r.qty : '') }, { key: 'back', header: 'Back', width: 85, numeric: true, total: true, value: (r) => (r.process.endsWith('SEND') ? '' : r.qty) }, { key: 'reject', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.rejectQty || '' }, { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
    { key: 'state', header: 'Status', width: 110, value: (r) => (r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'), render: (r) => <Badge tone={r.reversalOfId ? 'mid' : r.reversed ? 'quiet' : 'done'}>{r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'}</Badge> },
  ], []);
  return <DataGrid storageKey="outside-challans" exportName="challans" rows={rows || []} columns={columns} rowKey={(r) => r.id} loading={!rows} emptyText="No challan in this period" onRowClick={onOpen} />;
}

/** The period by day, and every supplier with its rejects and its load. */
function Report({ data, holding, flow }: { data: OutsideData; holding: (Placed & Holding)[]; flow: (Placed & OutFlow)[] }) {
  const t = { sent: sum(flow, (f) => f.sent), back: sum(flow, (f) => f.back), reject: sum(flow, (f) => f.reject) }, days = [...group(flow, (f) => f.date)].map(([date, l]) => ({ date, sent: sum(l, (f) => f.sent), back: sum(l, (f) => f.back), reject: sum(l, (f) => f.reject) })).sort((a, b) => a.date.localeCompare(b.date));
  const now = new Map(bySupplier(holding, data.pace, data.today).map((s) => [s.key, s])), moved = group(flow, (f) => f.partyKey);
  const rows = [...now.values()].map((s) => { const l = moved.get(s.key) || [], x = { back: sum(l, (f) => f.back), reject: sum(l, (f) => f.reject) }; return { ...s, periodSent: sum(l, (f) => f.sent), periodBack: x.back, periodReject: x.reject, periodPct: rejectPct(x), oldest: holding.filter((h) => h.partyKey === s.key && h.out > 0 && h.since).map((h) => h.since!).sort()[0] || null }; });
  type Row = (typeof rows)[number];
  const columns: GridColumn<Row>[] = [
    { key: 'party', header: 'Supplier', width: 170, value: (r) => r.party }, { key: 'ps', header: 'Sent', width: 90, numeric: true, total: true, value: (r) => r.periodSent || '' }, { key: 'pb', header: 'Back', width: 90, numeric: true, total: true, value: (r) => r.periodBack || '' }, { key: 'pr', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.periodReject || '' },
    { key: 'pct', header: 'Reject %', width: 95, align: 'right', value: (r) => (r.periodPct === null ? '' : showPct(r.periodPct)), render: (r) => (r.periodPct === null ? '' : <b style={{ color: `var(--nos-${r.periodPct > LIMIT.outReject ? 'balance' : 'done'})` }}>{showPct(r.periodPct)}</b>) },
    { key: 'out', header: 'Holds now', width: 105, numeric: true, total: true, value: (r) => r.out }, { key: 'late', header: 'Late now', width: 95, numeric: true, total: true, value: (r) => r.late, render: (r) => <Bold v={r.late} tone="balance" /> }, { key: 'old', header: 'Oldest, days', width: 110, numeric: true, value: (r) => daysSince(r.oldest, data.today) ?? '' }, { key: 'pace', header: 'Back per day', width: 115, numeric: true, value: (r) => data.pace[r.key] ?? '' }, { key: 'days', header: 'Days of work', width: 115, numeric: true, value: (r) => r.days ?? '' },
  ];
  const chart = (title: string, list: object[], x: string, tick: (v: string) => string, bars: [string, string, string][]) => <Card title={title}><ResponsiveContainer width="100%" height={210}><BarChart data={list} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey={x} tickFormatter={tick} tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickFormatter={(v) => fmtNum(Number(v))} tickLine={false} axisLine={false} /><Tooltip labelFormatter={(v) => tick(String(v))} formatter={(v) => fmtNum(Number(v))} /><Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />{bars.map(([d, name, fill]) => <Bar {...FX_BAR} key={d} dataKey={d} name={name} fill={fill} maxBarSize={24} />)}</BarChart></ResponsiveContainer></Card>;
  return <>
    <Kpis items={[{ label: 'Sent', value: t.sent, unit: 'pcs', tone: 'blue' }, { label: 'Back', value: t.back, unit: 'good pcs', tone: 'green' }, { label: 'Reject', value: showPct(rejectPct(t)), unit: `${fmtNum(t.reject)} pcs`, tone: (rejectPct(t) || 0) > LIMIT.outReject ? 'red' : 'green' }, { label: 'With suppliers now', value: sum(rows, (r) => r.out), unit: 'pcs', tone: 'amber' }, { label: 'Late now', value: sum(rows, (r) => r.late), unit: 'pcs', tone: 'red' }]} />
    {(flow.length > 0 || rows.length > 0) && <div className="ct-charts">{chart('By day (pcs)', days, 'date', (d) => fmtDay(d), [['sent', 'Sent', '#2563eb'], ['back', 'Back', '#16a34a'], ['reject', 'Reject', '#dc2626']])}{chart('With suppliers now (pcs)', rows.filter((r) => r.out).slice(0, 10), 'party', (v) => v, [['out', 'Holds', '#d97706'], ['late', 'Late', '#dc2626']])}</div>}
    <DataGrid storageKey="outside-report" exportName={`${KIND[data.kind].name.toLowerCase()}-suppliers`} rows={rows} columns={columns} rowKey={(r) => r.key} emptyText="No supplier has goods" />
  </>;
}
