'use client';
import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useState } from 'react';
import { useBackLayer } from '../../lib/back-layers';
import { buyerName } from '../../lib/buyer';
import { isTv } from '../../lib/tv';
import { fmtDate } from '../../lib/format';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { BarItem, Button, Card, Columns, DataGrid, FilterRow, GridColumn, NameTable, Share, SkeletonTable, ToastProvider, useCross, useFresh, useToast } from '../ui';
import { useFxScope } from '../fx';
import { FINISHED_LOCATIONS, finishedRows, GREIGE_LOCATIONS, greigeRows, requestLeft, tri } from './desk';
import { startFilter } from '../../lib/quality';
import { FabricFilter, filterRows, isFiltered, LeftOver, leftOvers, NO_FABRIC_FILTER, onShelves, Rack, racksOf, shelfName, StoreKind, withShelves } from './shelves';
import CountPanel from './StockCount';
import StoreLayout from './StoreLayout';
import { EmptyPanel, FabricFilterBar, History, LayoutPanel, lineChanges, lineForm, LineStoreFields, ShelfPanel, ShelfPick, storeRole, useTake } from './StoreParts';
import { Tools, docNo, Facts, Field, kg, Kpis, LinePicker, LoadError, N, newId, Num, Pick, SidePanel, Status, StatusMap, statusText, Tabs, Text, useDesk } from './kit';

type Row = Record<string, any>;
type Desk = ReturnType<typeof useDesk<Record<string, Row[]>>>;
type P = { desk: Desk; racks: Rack[]; onClose: () => void; onDone: (text: string) => void };
const STOCK: StatusMap = { Negative: ['Negative stock', 'red'], 'QC hold': ['QC hold', 'amber'], 'Partly received': ['Partly received', 'blue'], 'In stock': ['In stock', 'green'], 'Knitting balance': ['Knitting balance', 'amber'], 'Not received': ['Not received', null], Issued: ['Issued', null], 'Sent to reuse': ['Sent to reuse', 'blue'] };
const CHALLAN: StatusMap = { Pending: ['To receive', 'amber'], 'QC pending': ['QC pending', 'amber'], Accepted: ['Received', 'green'], Rejected: ['Rejected', 'red'], Cancelled: ['Cancelled', null] };
const REQUEST: StatusMap = { Open: ['Open', 'amber'], Done: ['Delivered', 'green'], Closed: ['Closed', null] };
const lineText = (r: Row) => `${buyerName(r.b)} ${r.j} · ${r.c}`;
const num = (key: string, header: string, f?: (r: Row) => number, width = 100): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f ? f(r) : N(r[key])) });
const text = (key: string, header: string, width = 110, f?: (r: Row) => string): GridColumn<Row> => ({ key, header, width, value: f || ((r) => r[key] || '') });
const date = (key: string, header: string, f?: (r: Row) => string): GridColumn<Row> => ({ key, header, width: 90, value: (r) => { const v = f ? f(r) : r[key]; return v ? fmtDate(v) : ''; } });
const stat = (map: StatusMap, key = 'status', header = 'Status', width = 130): GridColumn<Row> => ({ key, header, width, value: (r) => statusText(map, r[key]), render: (r) => <Status map={map} value={r[key]} /> });
const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
const bar = (r: { name: string; kg: number }, tone: BarItem['parts'][number][1]): BarItem => ({ id: r.name, name: r.name, parts: [[r.kg, tone]], value: `${kg(r.kg)} kg` });
const top = (rows: Row[], f: (r: Row) => number) => { const m = new Map<string, number>(); for (const r of rows) if (f(r) > 0.5) { const b = buyerName(r.b); m.set(b, (m.get(b) || 0) + f(r)); }; return [...m].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([name, v]) => ({ name, kg: Math.round(v) })); };
const buyer = text('b', 'Buyer', 110, (r) => buyerName(r.b));
const SHARED: GridColumn<Row>[] = [text('shelf', 'Shelf', 130), date('ship', 'Shipment'), text('mr', 'Merchandiser', 125)];
/** Filters above the tabs: they change the figures, the charts and every list. */
function Filters({ rows, filter, setFilter }: { rows: Row[]; filter: FabricFilter; setFilter: (f: FabricFilter) => void }) {
  return <FilterRow className="fb-filter"><Text type="search" aria-label="Search job, colour or shelf" placeholder="Job, colour or shelf" value={filter.q} onText={(q) => setFilter({ ...filter, q })} /><FabricFilterBar rows={rows} filter={filter} setFilter={setFilter} />{isFiltered(filter) && <Button size="sm" onClick={() => setFilter(NO_FABRIC_FILTER)}>Clear</Button>}</FilterRow>;
}
type SharedOpen = { kind: 'count' } | { kind: 'shelf'; key: string } | { kind: 'layout' } | { kind: 'empty'; rows: Row[] };
function SharedPanels({ open, kind, places, rows, shown, left, ...p }: P & { open: SharedOpen; kind: StoreKind; places: string[]; rows: Row[]; shown: Row[]; left?: LeftOver[] }) {
  if (open.kind === 'shelf') return <ShelfPanel key={open.key} kind={kind} {...p} rows={rows} left={left} shelf={open.key} />;
  if (open.kind === 'count') return <CountPanel kind={kind} {...p} rows={rows} shown={shown} />;
  if (open.kind === 'layout') return <LayoutPanel kind={kind} {...p} places={places} buyers={[...new Set(rows.map((r) => buyerName(r.b)))].sort()} />;
  return <EmptyPanel kind={kind} {...p} rows={open.rows} />;
}
const usedKg = (kind: StoreKind, desk: Desk) => { const m = new Map<string, number>(); for (const x of onShelves(kind, Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data]))).values()) for (const [k, v] of x) if (v > 0.5) m.set(k, (m.get(k) || 0) + v); return m; };
/** Rows for the right side of the layout while nothing is filtered. */
const boardRows = (rows: Row[], right: (r: Row) => string, tone?: string) => rows.map((r) => ({ id: r.id, line: r.j, sub: `${buyerName(r.b)} · ${r.c}`, right: right(r), tone, row: r }));
const bulk = (desk: Desk, kind: StoreKind, openEmpty: (rows: Row[]) => void) => (desk.can(storeRole(kind)) ? (sel: Row[]) => { const has = sel.filter((r) => r.physical > 0.5); return has.length ? <Button size="sm" onClick={() => openEmpty(has)}>No longer in the store</Button> : null; } : undefined);
/** Taking back a wrong receipt, or cancelling a challan that was never sent. */
function useUndo(row: Row, desk: Desk, store: string, from: string, slice: 'kdel' | 'ddel', onDone: (t: string) => void) {
  const [on, setOn] = useState(false), [why, setWhy] = useState('');
  const back = ['Accepted', 'QC pending'].includes(row.st) && desk.can(store), cancel = row.st === 'Pending' && desk.can(from) && !desk.can(store);
  const save = async () => {
    await desk.save((s) => ({ [slice]: s[slice].map((d: Row) => { if (d.id !== row.id) return d; if (cancel) return { ...d, st: 'Cancelled', rej: why.trim() }; const { acc: _, qc: __, ...rest } = d; return { ...rest, st: 'Pending', undo: { why: why.trim(), d: todayDhaka(), by: store } }; }) }));
    onDone(cancel ? `Challan ${row.ch} cancelled` : `Challan ${row.ch} is waiting to be received again`);
  };
  return { on, can: back || cancel, save, label: cancel ? 'Cancel challan' : 'Correct receipt', button: (back || cancel) && <Button type="button" onClick={() => setOn(!on)}>{on ? 'Back' : cancel ? 'Cancel challan' : 'Correct receipt'}</Button>, field: on && <Field label="Reason" wide><Text required value={why} onText={setWhy} /></Field> };
}

/** The one-click filters of the two stores. A balance under 2% of what is required counts as done. */
const toCome = (r: Row) => r.balance > r.required * 0.02, inStore = (r: Row) => r.stock > 0.5;
const SHARED_QUICK: Quick<Row>[] = [{ key: 'shelf', label: 'No shelf', tone: 'amber', test: (r) => r.noShelf > 0 }, { key: 'in', label: 'In stock', tone: 'green', test: inStore }, { key: 'minus', label: 'Negative stock', tone: 'red', test: (r) => r.stock < -0.5 }];
const GREIGE_QUICK: Quick<Row>[] = [{ key: 'old', label: 'Over 60 days old', tone: 'red', test: (r) => inStore(r) && r.age !== null && r.age > 60 }, { key: 'qc', label: 'QC hold', tone: 'amber', test: (r) => r.qc > 0 }, { key: 'come', label: 'Knitting balance', tone: 'amber', test: toCome }, ...SHARED_QUICK];
const finishedQuick = (today: string): Quick<Row>[] => [{ key: 'soon', label: 'Ships in 30 days, fabric to come', tone: 'red', test: (r) => toCome(r) && isSoon(r.ship, today, 30) }, { key: 'ok', label: 'In stock, cutting OK', tone: 'green', test: (r) => inStore(r) && r.cuttingOk }, { key: 'come', label: 'Fabric to come', tone: 'amber', test: toCome }, ...SHARED_QUICK];
type Table = ReturnType<typeof useCross<Row>>;
/** The cards stand over three lists: a card opens the list that it counts. */
const cardsOf = <T extends string>(tab: T, setTab: (t: T) => void, of: Partial<Record<T, Table>>, at: Record<string, T>) => ({ picked: of[tab]?.cards.picked && at[of[tab]!.cards.picked] === tab ? of[tab]!.cards.picked : '', onPick: (key: string) => { const to = at[key], x = of[to]!.cards; if (tab === to || x.picked !== key) x.onPick(key); setTab(to); } });
const REQUEST_QUICK = statusQuick<Row>(REQUEST, (r) => r.st, ['Open', 'Done', 'Closed']);
const AGES: [string, number, number][] = [['0 to 15 days', 0, 15], ['16 to 30', 16, 30], ['31 to 60', 31, 60], ['61 to 90', 61, 90], ['Over 90', 91, 1e9]], ageOf = (r: Row) => (r.stock > 0.5 && r.age !== null ? AGES.find(([, a, b]) => r.age >= a && r.age <= b)?.[0] || '' : '');
const CHALLAN_QUICK = statusQuick<Row>(CHALLAN, (r) => r.st, ['Pending', 'QC pending', 'Accepted', 'Rejected']);

// ==================== greige store ====================
export function GreigeWorkspace() { return <Shell title="Greige Fabric Store"><ToastProvider><Greige /></ToastProvider></Shell>; }
type GreigeOpen = SharedOpen | { kind: 'challan' | 'request' } | { kind: 'receive' | 'deliver' | 'line'; row: Row };
function Greige() {
  const { show } = useToast();
  const desk: Desk = useDesk('/stores/greige');
  const [tab, setTab] = useScreenState<'stock' | 'layout' | 'in' | 'out'>('StoreWorkspace.Greige.tab', 'stock');
  const [filter, setFilter] = useScreenState('StoreWorkspace.Greige.filter', () => ({ ...NO_FABRIC_FILTER, q: startFilter().q }));
  const [open, setOpen] = useState<GreigeOpen | null>(null);
  useFresh(desk.load, 120_000, !open);
  const s = useMemo(() => Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data])), [desk.state]);
  const all = useMemo(() => (desk.boot ? withShelves('greige', greigeRows(desk.boot.lines.G, s, desk.boot.asOf, todayDhaka()), s, desk.boot.jobs || {}) : []), [desk.boot, s]);
  const rows = useMemo(() => filterRows(all, filter), [all, filter]), shown = useMemo(() => new Set(rows.map((r) => r.i)), [rows]), racks = useMemo(() => racksOf('greige', s), [s]);
  const challans: Row[] = useMemo(() => (s.kdel || []).filter((d: Row) => shown.has(d.i)).map((d: Row) => ({ ...all[d.i], ...d, status: d.st })).reverse(), [s, all, shown]);
  const requests: Row[] = useMemo(() => (s.req || []).filter((q: Row) => shown.has(q.i)).map((q: Row) => ({ ...all[q.i], ...q, status: q.st, open: q.st === 'Open' ? Math.max(0, requestLeft(q, s)) : 0 })).reverse(), [s, all, shown]);
  const pending = challans.filter((d) => d.st === 'Pending' || d.st === 'QC pending'), openReq = requests.filter((q) => q.st === 'Open');
  const loading = !desk.boot && !desk.error;
  const x = useCross<Row>(GREIGE_QUICK, { age: { of: ageOf } }), xIn = useCross<Row>(CHALLAN_QUICK), xOut = useCross<Row>(REQUEST_QUICK), cards = cardsOf(tab, setTab, { stock: x, in: xIn, out: xOut }, { in: 'stock', come: 'stock', Pending: 'in', Open: 'out' });
  const fx = useFxScope(), seen = x.rows(rows, 'cards'), aged = x.rows(rows, 'age'), wide = useMemo(() => filterRows(all, filter, 'buyer'), [all, filter]), onBuyer = (id: string) => setFilter({ ...filter, buyer: filter.buyer === id ? '' : id }), age = AGES.map(([name]) => ({ name, kg: Math.round(sum(aged.filter((r) => ageOf(r) === name), (r) => r.stock)) }));
  const done = (t: string) => { show(t); setOpen(null); };
  const stock: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('sl', 'Lot', 60), text('c', 'Colour', 170), text('ft', 'Fabric', 150), text('gsm', 'GSM', 65), text('dia', 'Dia', 65), text('kc', 'Knitted by', 110), num('required', 'Required'), num('received', 'Received'), num('balance', 'Knitting balance', undefined, 125), num('issued', 'Issued'), num('stock', 'Stock'), num('qc', 'QC hold', undefined, 90), { key: 'age', header: 'Age (days)', width: 95, numeric: true, value: (r) => r.age }, ...SHARED, date('de', 'Dyeing end'), text('sdf', 'Dyeing at', 100), stat(STOCK)];
  const inCols: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('ch', 'Challan', 110), date('d', 'Date'), text('src', 'Knitted by', 120), text('c', 'Colour', 170), text('ft', 'Fabric', 150), num('kg', 'Challan qty', undefined, 110), num('got', 'Weighed', (r) => N(r.acc?.kg)), num('diff', 'Difference', (r) => (r.acc ? N(r.acc.kg) - N(r.kg) : 0)), text('loc', 'Location', 140, placeOf), text('rej', 'Remarks', 170, (r) => r.rej || r.acc?.n || ''), stat(CHALLAN)];
  const outCols: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('no', 'Request', 100), date('d', 'Date'), text('type', 'For', 130), text('ref', 'Batch / work order', 150), text('fac', 'Factory', 100), text('c', 'Colour', 170), num('kg', 'Requested'), num('del', 'Delivered', (r) => sum((s.giss || []).filter((x: Row) => x.req === r.id), (x) => N(x.kg))), num('open', 'Balance'), stat(REQUEST)];
  return (
    <div className="fl-page">
      <Tools>
        {desk.can('Knitting') && <Button variant="primary" onClick={() => setOpen({ kind: 'challan' })}>+ Knitting challan</Button>}
        {desk.can('Dyeing Planner') && <Button onClick={() => setOpen({ kind: 'request' })}>+ Dyeing request</Button>}
        {tab === 'stock' && desk.can('Greige Store') && <Button onClick={() => setOpen({ kind: 'count' })}>Stock count</Button>}
        {tab === 'layout' && desk.can('Greige Store') && <Button onClick={() => setOpen({ kind: 'layout' })}>Racks</Button>}
        <span className="spacer" />
        <Tabs value={tab} onChange={setTab} items={[['stock', 'Stock'], ['layout', 'Layout'], ['in', 'Receive', pending.length], ['out', 'Deliver', openReq.length]]} />
      </Tools>
      <LoadError error={desk.error} retry={desk.load} />
      {tab === 'layout' && <StoreLayout title="Greige Fabric Store" all={all} filter={filter} setFilter={setFilter} racks={racks} onShelf={(key) => setOpen({ kind: 'shelf', key })} onLine={(row) => setOpen({ kind: 'line', row })}
        cards={(x) => [{ label: 'In store', value: sum(x, (r) => r.physical), tone: 'is-done' }, { label: 'Jobs in store', value: new Set(x.filter((r) => r.physical > 0.5).map((r) => `${r.b}|${r.j}`)).size, unit: 'jobs' }, { label: 'No shelf', value: sum(x, (r) => r.noShelf), tone: 'is-mid' }, { label: 'To receive', value: sum(challans.filter((d) => d.st === 'Pending'), (d) => N(d.kg)), tone: 'is-mid' }, { label: 'QC hold', value: sum(x, (r) => r.qc), tone: 'is-mid' }, { label: 'To deliver', value: sum(openReq, (q) => q.open) }, { label: 'Received today', value: sum(challans.filter((d) => d.acc?.d === todayDhaka()), (d) => N(d.acc.kg)) }, { label: 'Delivered today', value: sum((s.giss || []).filter((g: Row) => g.d === todayDhaka() && shown.has(g.i)), (g) => N(g.kg)) }, { label: 'Over 90 days', value: sum(x.filter((r) => r.age > 90), (r) => r.stock), tone: 'is-due' }]}
        lists={[{ title: 'Waiting for delivery', rows: boardRows(openReq.map((q) => ({ ...all[q.i], open: q.open })), (r) => `${kg(r.open)} kg`, 'is-mid') }, { title: 'Oldest greige', rows: boardRows([...all].filter((r) => r.age !== null && r.stock > 0.5).sort((a, b) => b.age - a.age), (r) => `${r.age} days`, 'is-due') }]} />}
      {tab !== 'layout' && <Filters rows={all} filter={filter} setFilter={setFilter} />}
      {tab !== 'layout' && <Kpis {...cards} items={[{ label: 'Stock', value: sum(seen, (r) => Math.max(0, r.stock)), unit: `kg · ${kg(sum(seen, (r) => r.qc))} on QC hold`, tone: 'green', pick: 'in' }, { label: 'Challans to receive', value: sum(xIn.rows(challans, 'cards').filter((d) => d.st === 'Pending'), (d) => N(d.kg)), unit: 'kg', tone: 'amber', pick: 'Pending' }, { label: 'To deliver', value: sum(xOut.rows(requests, 'cards').filter((q) => q.st === 'Open'), (q) => q.open), unit: 'kg', tone: 'blue', pick: 'Open' }, { label: 'Knitting balance', value: sum(seen, (r) => r.balance), unit: 'kg', tone: 'red', pick: 'come' }]} />}
      {tab === 'stock' && rows.length > 0 && <div className="sh-band" {...fx}><Card title="Stock by buyer, kg" className="is-wide"><Columns items={top(x.rows(wide), (r) => r.stock).map((r) => bar(r, 'green'))} picked={filter.buyer} onPick={onBuyer} /></Card><Card title={`Stock age on ${fmtDate(desk.boot!.asOf)}`}><Share items={age.map((r, i) => ({ ...bar(r, i < 2 ? 'green' : i < 4 ? 'amber' : 'red'), id: r.name }))} {...x.chart('age')} /></Card></div>}
      {tab === 'stock' && <DataGrid storageKey="greige-stock" exportName="greige-stock" {...x.table(rows)} columns={stock} rowKey={(r) => r.id} loading={loading} emptyText="No greige lines" selectable={desk.can('Greige Store')} bulkActions={bulk(desk, 'greige', (list) => setOpen({ kind: 'empty', rows: list }))} onRowClick={(row) => setOpen({ kind: 'line', row })} />}
      {tab === 'in' && <DataGrid storageKey="greige-in" exportName="greige-challans" {...xIn.table(challans)} columns={inCols} rowKey={(r) => r.id} loading={loading} emptyText="No challans yet" onRowClick={(row) => setOpen({ kind: 'receive', row })} />}
      {tab === 'out' && <DataGrid storageKey="greige-out" exportName="greige-requests" {...xOut.table(requests)} columns={outCols} rowKey={(r) => r.id} loading={loading} emptyText="No requests yet" onRowClick={(row) => setOpen({ kind: 'deliver', row })} />}
      {open?.kind === 'challan' && <GreigeChallan desk={desk} racks={racks} rows={all} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'request' && <GreigeRequest desk={desk} racks={racks} rows={all} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'receive' && <GreigeReceive desk={desk} racks={racks} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'deliver' && <GreigeDeliver desk={desk} racks={racks} row={open.row} line={all[open.row.i]} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'line' && <GreigeLine desk={desk} racks={racks} s={s} row={all[open.row.i]} onClose={() => setOpen(null)} onDone={done} />}
      {(open?.kind === 'count' || open?.kind === 'shelf' || open?.kind === 'layout' || open?.kind === 'empty') && <SharedPanels open={open} kind="greige" desk={desk} racks={racks} rows={all} shown={rows} places={GREIGE_LOCATIONS} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}
const placeOf = (r: Row) => (r.acc ? [r.acc.shelf ? shelfName(r.acc.shelf) : r.acc.rack, r.acc.loc].filter((x, k, l) => x && l.indexOf(x) === k).join(' · ') : '');
const rackPlace = (racks: Rack[], shelf: string, other: string) => racks.find((r) => shelf.startsWith(`${r.id}-S`))?.place || other;
function GreigeChallan({ desk, rows, onClose, onDone }: P & { rows: Row[] }) {
  const [l, setL] = useState<Row | null>(null); const [f, setF] = useState({ ch: '', src: 'NFL', kg: '', rolls: '' });
  return (
    <SidePanel title="Knitting delivery challan" onClose={onClose} disabled={!l} onSave={async () => { await desk.save((s) => ({ kseq: N(s.kseq) + 1, kdel: [...s.kdel, { id: `k${newId()}`, i: l!.i, ch: f.ch.trim(), src: f.src.trim() || 'NFL', kg: N(f.kg), rolls: N(f.rolls), d: todayDhaka(), by: 'Knitting', st: 'Pending' }] })); onDone(`Challan ${f.ch} saved`); }}>
      <LinePicker rows={rows} value={l} onPick={(r) => { setL(r); if (r) setF((x) => ({ ...x, src: r.kc || 'NFL' })); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.ft || ''} · ${kg(r.balance)} kg to receive`} />
      {l && <><Field label="Challan no."><Text required value={f.ch} onText={(ch) => setF({ ...f, ch })} /></Field><Field label="Knitted by"><Text required value={f.src} onText={(src) => setF({ ...f, src })} /></Field><Field label="Quantity (kg)"><Num required value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field></>}
    </SidePanel>
  );
}
function GreigeRequest({ desk, rows, onClose, onDone }: P & { rows: Row[] }) {
  const [l, setL] = useState<Row | null>(null); const [f, setF] = useState({ type: 'In-house batch', ref: '', fac: '', kg: '' });
  const own = f.type === 'In-house batch';
  return (
    <SidePanel title="Greige request for dyeing" onClose={onClose} disabled={!l} onSave={async () => { let no = ''; await desk.save((s) => { const q = N(s.rseq) + 1; no = docNo('GR', q); return { rseq: q, req: [...s.req, { id: `q${newId()}`, no, type: f.type, ref: f.ref.trim(), i: l!.i, kg: N(f.kg), fac: own ? 'NFL' : f.fac.trim(), d: todayDhaka(), by: 'Dyeing Planner', st: 'Open' }] }; }); onDone(`Request ${no} saved`); }}>
      <LinePicker rows={rows.filter((r) => r.available > 0.5)} value={l} onPick={(r) => { setL(r); if (r) setF((x) => ({ ...x, kg: String(Math.round(r.available)), fac: r.sdf && r.sdf !== 'NFL' ? r.sdf : '', type: r.sdf && r.sdf !== 'NFL' ? 'Subcontract WO' : 'In-house batch' })); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.ft || ''} · ${kg(r.available)} kg in stock`} />
      {l && <><Field label="For"><Pick value={f.type} onText={(type) => setF({ ...f, type })} options={['In-house batch', 'Subcontract WO']} /></Field><Field label={own ? 'Batch card no.' : 'Work order no.'}><Text required value={f.ref} onText={(ref) => setF({ ...f, ref })} /></Field>{!own && <Field label="Factory"><Text required value={f.fac} onText={(fac) => setF({ ...f, fac })} /></Field>}<Field label="Quantity (kg)"><Num required max={Math.ceil(l.available)} value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field></>}
    </SidePanel>
  );
}
function GreigeReceive({ desk, racks, row, onClose, onDone }: P & { row: Row }) {
  const [f, setF] = useState({ kg: String(row.kg), rolls: String(row.rolls || ''), shelf: '', n: '' });
  const undo = useUndo(row, desk, 'Greige Store', 'Knitting', 'kdel', onDone), used = useMemo(() => usedKg('greige', desk), [desk]);
  const [qc, setQc] = useState({ res: 'Pass', p: '', y: '', f: '' }); const [reject, setReject] = useState(false);
  const toReceive = row.st === 'Pending' && desk.can('Greige Store'), toCheck = row.st === 'QC pending' && desk.can('Knit Quality'), own = row.src === 'NFL';
  const put = (patch: Row) => desk.save((s) => ({ kdel: s.kdel.map((d: Row) => (d.id === row.id ? { ...d, ...patch } : d)) }));
  const p100 = N(qc.y) > 0 ? Math.round((N(qc.p) / N(qc.y)) * 1000) / 10 : null;
  const save = async () => {
    if (undo.on) return undo.save();
    if (toCheck) { await put({ qc: { res: qc.res, p: N(qc.p), y: N(qc.y), p100, f: qc.f, d: todayDhaka(), by: 'Knit Quality' }, st: qc.res === 'Pass' ? 'Accepted' : 'Rejected', ...(qc.res === 'Fail' ? { rej: `QC fail: ${qc.f}` } : {}) }); return onDone(`Challan ${row.ch}: QC ${qc.res.toLowerCase()}`); }
    if (reject) { await put({ st: 'Rejected', rej: f.n }); return onDone(`Challan ${row.ch} rejected`); }
    await put({ acc: { kg: N(f.kg), rolls: N(f.rolls), loc: rackPlace(racks, f.shelf, GREIGE_LOCATIONS[0]), ...(f.shelf ? { shelf: f.shelf } : {}), n: f.n, d: todayDhaka(), by: 'Greige Store' }, st: own ? 'Accepted' : 'QC pending' }); onDone(own ? `${kg(f.kg)} kg received` : `${kg(f.kg)} kg received, waiting for QC`);
  };
  return (
    <SidePanel title={`Challan ${row.ch}`} onClose={onClose} onSave={toReceive || toCheck || undo.on ? save : undefined} tone={reject || undo.on ? 'danger' : 'primary'} saveLabel={undo.on ? undo.label : reject ? 'Reject' : toReceive ? 'Receive' : 'Save'} extra={<>{toReceive && <Button type="button" onClick={() => setReject(!reject)}>{reject ? 'Back' : 'Reject'}</Button>}{undo.button}</>}>
      <Facts rows={[['Buyer', buyerName(row.b)], ['Job', row.j], ['Colour', row.c], ['Fabric', row.ft], ['Knitted by', row.src], ['Challan', `${kg(row.kg)} kg`], ['Weighed', row.acc && `${kg(row.acc.kg)} kg`], ['Location', placeOf(row)], ['4-point', row.qc?.p100 != null && `${row.qc.p100} per 100 yd²`], ['Status', statusText(CHALLAN, row.st)], ['Remarks', row.rej || row.acc?.n || row.undo?.why]]} />
      {undo.field}
      {toReceive && !reject && <><Field label="Weighed (kg)"><Num required value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field><ShelfPick racks={racks} used={used} value={f.shelf} onChange={(shelf) => setF({ ...f, shelf })} /></>}
      {toReceive && <Field label={reject ? 'Reason' : 'Remarks'} wide><Text required={reject} value={f.n} onText={(v) => setF({ ...f, n: v })} /></Field>}
      {toCheck && !undo.on && <><Field label="Points"><Num value={qc.p} onText={(p) => setQc({ ...qc, p })} /></Field><Field label="Inspected (yd²)"><Num value={qc.y} onText={(y) => setQc({ ...qc, y })} /></Field><Field label="Result"><Pick value={qc.res} onText={(res) => setQc({ ...qc, res })} options={['Pass', 'Fail']} /></Field><div className="fl-f">Points per 100 yd²<b style={{ fontSize: 15, padding: '8px 0' }}>{p100 ?? '—'}</b></div><Field label="Defects" wide><Text required={qc.res === 'Fail'} value={qc.f} onText={(v) => setQc({ ...qc, f: v })} /></Field></>}
    </SidePanel>
  );
}
function GreigeDeliver({ desk, row, line, onClose, onDone }: P & { row: Row; line: Row }) {
  const available = line.available;
  const can = row.st === 'Open' && desk.can('Greige Store');
  const [f, setF] = useState({ kg: String(Math.round(Math.max(0, Math.min(row.open, available)))), rolls: '' }); const [close, setClose] = useState(false); const take = useTake(line, N(f.kg));
  const save = async () => {
    const set = (s: Row, st: string) => s.req.map((q: Row) => (q.id === row.id ? { ...q, st, ...(st === 'Closed' ? { closed: todayDhaka() } : {}) } : q));
    if (close) { await desk.save((s) => ({ req: set(s, 'Closed') })); return onDone(`${row.no}: balance closed`); }
    take.check();
    await desk.save((s) => { const g = N(s.gseq) + 1; const giss = [...s.giss, { no: docNo('GD', g), req: row.id, i: row.i, ref: row.ref, kg: N(f.kg), ...(take.from.length ? { from: take.from } : {}), rolls: N(f.rolls), d: todayDhaka(), by: 'Greige Store' }]; return { gseq: g, giss, ...(requestLeft(row, { giss }) <= 0.5 ? { req: set(s, 'Done') } : {}) }; });
    onDone(`${kg(f.kg)} kg delivered for ${row.ref}`);
  };
  return (
    <SidePanel title={row.no} onClose={onClose} onSave={can ? save : undefined} saveLabel={close ? 'Close balance' : 'Deliver'} tone={close ? 'danger' : 'primary'} extra={can && <Button type="button" onClick={() => setClose(!close)}>{close ? 'Back' : 'Close balance'}</Button>}>
      <Facts rows={[['Buyer', buyerName(row.b)], ['Job', row.j], ['Colour', row.c], [row.type === 'In-house batch' ? 'Batch card' : 'Work order', row.ref], ['Factory', row.fac], ['Requested', `${kg(row.kg)} kg`], ['Balance', `${kg(row.open)} kg`], ['In stock', `${kg(available)} kg`]]} />
      {can && !close && <><Field label="Deliver (kg)"><Num required value={f.kg} onText={(v) => { setF({ ...f, kg: v }); take.reset(); }} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field>{take.field}</>}
    </SidePanel>
  );
}
function GreigeLine({ desk, racks, s, row, onClose, onDone }: P & { row: Row; s: Record<string, any> }) {
  const store = desk.can('Greige Store'), can = store && !row.left && row.available > 0.5;
  const [f, setF] = useState({ st: '', kg: String(Math.round(row.available)), loc: GREIGE_LOCATIONS[0], why: '' }), [form, setForm] = useState(() => lineForm(row));
  const save = async () => {
    const said: string[] = [];
    await desk.save((x) => { const out = lineChanges('greige', row, form, x, said); if (f.st) { out.reuse = { ...x.reuse, [row.i]: { st: f.st, kg: N(f.kg), loc: f.loc, why: f.why, d: todayDhaka(), by: 'Greige Store' } }; said.push(`${kg(f.kg)} kg: ${f.st.toLowerCase()}`); } if (!Object.keys(out).length) throw new Error('Nothing changed'); return out; });
    onDone(`${buyerName(row.b)} ${row.j}: ${said.join(', ')}`);
  };
  const cancel = async (no: string, why: string) => {
    await desk.save((x) => { const was = x.giss.find((g: Row) => g.no === no), q = N(x.gseq) + 1, req = x.req.find((r: Row) => r.id === was.req); return { gseq: q, giss: [...x.giss, { ...was, no: docNo('GD', q), kg: -was.kg, ...(was.from ? { from: was.from.map((t: Row) => ({ k: t.k, kg: -t.kg })) } : {}), rev: no, why, d: todayDhaka(), by: 'Greige Store' }], ...(req?.st === 'Done' ? { req: x.req.map((r: Row) => (r.id === req.id ? { ...r, st: 'Open' } : r)) } : {}) }; });
    onDone(`${no} cancelled`);
  };
  const items = history([...(s.kdel || []).filter((d: Row) => d.i === row.i && d.acc).map((d: Row) => ({ id: d.id, d: d.acc.d, text: `Received, challan ${d.ch}`, kg: N(d.acc.kg), note: d.acc.shelf && shelfName(d.acc.shelf) })), ...issuesOf(s.giss, row.i, (x) => `Delivered for ${x.ref}`, (x) => N(x.kg))], s, row.i);
  return (
    <SidePanel title={lineText(row)} onClose={onClose} onSave={store && (row.noShelf > 0 || row.received > 0) ? save : undefined}>
      <Facts rows={[['Fabric', row.ft], ['GSM / dia', [row.gsm, row.dia].filter(Boolean).join(' / ')], ['Yarn', [row.yb, row.yl].filter(Boolean).join(' · ')], ['Knitted by', row.kc], ['Required', `${kg(row.required)} kg`], ['Received', `${kg(row.received)} kg`], ['Issued', `${kg(row.issued)} kg`], ['Stock', `${kg(row.stock)} kg`], ['Shelf', row.at.map((x: Row) => `${shelfName(x.k)} (${kg(x.kg)} kg)`).join(', ')], ['No shelf', row.noShelf > 0 && `${kg(row.noShelf)} kg`], ['Shipment', row.ship && fmtDate(row.ship)], ['Merchandiser', row.mr], ['Dyeing end', row.de && fmtDate(row.de)], ['Left over', row.left]]} />
      <LineStoreFields kind="greige" desk={desk} row={row} racks={racks} form={form} set={(p) => setForm({ ...form, ...p })} />
      {can && <><h3 className="fb-h fl-wide">Left over after dyeing</h3><Field label="Decision"><Pick value={f.st} empty="Select" onText={(st) => setF({ ...f, st })} options={[['In reuse', 'Use in another job'], ['Not reusable', 'Not reusable']]} /></Field>{f.st && <Field label="Quantity (kg)"><Num max={row.available + 0.5} value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field>}{f.st === 'Not reusable' && <Field label="Reason" wide><Text required value={f.why} onText={(why) => setF({ ...f, why })} /></Field>}{f.st === 'In reuse' && <Field label="Location" wide><Pick value={f.loc} onText={(loc) => setF({ ...f, loc })} options={GREIGE_LOCATIONS} /></Field>}</>}
      <History items={items} onCancel={store ? cancel : undefined} />
    </SidePanel>
  );
}
type Item = React.ComponentProps<typeof History>['items'][number];
/** Issues of a line; one that was cancelled, and the entry that cancels it, cannot be cancelled again. */
const issuesOf = (list: Row[] | undefined, i: number, label: (x: Row) => string, qty: (x: Row) => number): Item[] => { const gone = new Set((list || []).map((x) => x.rev).filter(Boolean)); return (list || []).filter((x) => x.i === i).map((x) => ({ id: x.no, d: x.d, text: x.rev ? `${x.no}: ${x.rev} cancelled` : `${x.no}: ${label(x)}`, kg: -qty(x), note: x.why || x.from?.map((t: Row) => shelfName(t.k)).join(', '), cancel: !x.rev && !gone.has(x.no) })); };
const history = (items: Item[], s: Record<string, any>, i: number): Item[] => [...items, ...(s.mv || []).filter((m: Row) => m.i === i).map((m: Row) => ({ id: m.id, d: m.d, text: `${kg(m.kg)} kg from ${m.from ? shelfName(m.from) : 'no shelf'} to ${m.to ? shelfName(m.to) : 'no shelf'}`, kg: 0 })), ...(s.adj || []).filter((a: Row) => a.i === i).map((a: Row) => ({ id: a.id, d: a.d, text: 'Stock count', kg: N(a.kg), note: a.why }))].map((x, k) => ({ x, k })).sort((a, b) => String(b.x.d).localeCompare(a.x.d) || b.k - a.k).map(({ x }) => x);

// ==================== finished fabric store ====================
export function FinishedWorkspace() { return <Shell title="Finished Fabric Store"><ToastProvider><Finished /></ToastProvider></Shell>; }
type FinishedOpen = SharedOpen | { kind: 'issue' } | { kind: 'receive' | 'line'; row: Row };
type Parts = { body: string; lrib: string; sj: string };
const PARTS: [keyof Parts, string][] = [['body', 'Body (kg)'], ['lrib', 'Lycra rib (kg)'], ['sj', 'Single jersey (kg)']];
const NONE: Parts = { body: '', lrib: '', sj: '' };
const partKg = (p: Parts) => ({ body: N(p.body), lrib: N(p.lrib), sj: N(p.sj) });
const PartFields = ({ value, onChange }: { value: Parts; onChange: (p: Parts) => void }) => <>{PARTS.map(([k, label]) => <Field key={k} label={label}><Num value={value[k]} onText={(v) => onChange({ ...value, [k]: v })} /></Field>)}</>;
type FinishedTab = 'stock' | 'layout' | 'in' | 'cut';
const TAB_NAMES: [FinishedTab, string][] = [['stock', 'stock'], ['layout', 'TV'], ['in', 'receive'], ['cut', 'issues']];
/** The open tab stands in the address. A TV that opens the store without one gets the board in full screen; Back leaves it. */
function useFinishedTab() {
  const [tab, setTab] = useState<FinishedTab>('stock');
  useEffect(() => {
    const read = () => { const name = new URLSearchParams(window.location.search).get('tab'); return TAB_NAMES.find(([, n]) => n === name)?.[0]; };
    if (!read() && isTv()) window.history.replaceState(window.history.state, '', tabAddress('layout'));
    const show = () => setTab(read() || 'stock');
    show(); window.addEventListener('popstate', show); return () => window.removeEventListener('popstate', show);
  }, []);
  const go = (next: FinishedTab) => { if (next === tab) return; setTab(next); window.history.pushState({}, '', tabAddress(next)); };
  return [tab, go] as const;
}
function tabAddress(tab: FinishedTab) {
  const url = new URL(window.location.href); url.searchParams.set('tab', TAB_NAMES.find(([t]) => t === tab)![1]);
  if (tab === 'layout' && isTv()) url.searchParams.set('full', '1'); else url.searchParams.delete('full');
  return url.toString();
}
function Finished() {
  const { show } = useToast();
  const desk: Desk = useDesk('/stores/finished');
  const [tab, setTab] = useFinishedTab();
  const [filter, setFilter] = useScreenState('StoreWorkspace.Finished.filter', () => ({ ...NO_FABRIC_FILTER, q: startFilter().q }));
  const [open, setOpen] = useState<FinishedOpen | null>(null);
  // The board stays open all day: new figures by themselves, but not while somebody works in a panel.
  useFresh(desk.load, 120_000, !open);
  useBackLayer(tab === 'layout' && Boolean(open), () => setOpen(null));
  const s = useMemo(() => Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data])), [desk.state]);
  const all = useMemo(() => (desk.boot ? withShelves('finished', finishedRows(desk.boot.lines.F, s), s, desk.boot.jobs || {}) : []), [desk.boot, s]);
  const rows = useMemo(() => filterRows(all, filter), [all, filter]), shown = useMemo(() => new Set(rows.map((r) => r.i)), [rows]), racks = useMemo(() => racksOf('finished', s), [s]), left = useMemo(() => leftOvers(desk.boot?.lines.R || [], racks), [desk.boot, racks]);
  const challans: Row[] = useMemo(() => (s.ddel || []).filter((d: Row) => shown.has(d.i)).map((d: Row) => ({ ...all[d.i], ...d, status: d.st })).reverse(), [s, all, shown]);
  const issues: Row[] = useMemo(() => [...(s.cut || []).map((x: Row) => ({ ...all[x.i], ...x, id: x.no, kind: x.rev ? 'Cancelled' : 'Issue', qty: tri(x) })), ...(s.ret || []).map((x: Row, k: number) => ({ ...all[x.i], ...x, id: `ret${k}`, no: `RT-${k + 1}`, kind: x.rev ? 'Cancelled' : 'Return', lot: x.why || x.n || '', qty: -N(x.kg) }))].filter((x) => shown.has(x.i)).sort((a, b) => String(b.d).localeCompare(a.d)), [s, all, shown]);
  const today = todayDhaka(), quick = useMemo(() => finishedQuick(today), [today]), cutQuick = useMemo((): Quick<Row>[] => [{ key: 'today', label: 'Issued today', tone: 'blue', test: (r) => r.kind !== 'Return' && r.d === today }, { key: 'back', label: 'Returned', tone: 'amber', test: (r) => r.kind === 'Return' }], [today]);
  const x = useCross<Row>(quick), xIn = useCross<Row>(CHALLAN_QUICK), xCut = useCross<Row>(cutQuick), cards = cardsOf(tab, setTab, { stock: x, in: xIn, cut: xCut }, { in: 'stock', come: 'stock', Pending: 'in', today: 'cut' });
  const fx = useFxScope(), seen = x.rows(rows, 'cards'), wide = useMemo(() => filterRows(all, filter, 'buyer'), [all, filter]), onBuyer = (id: string) => setFilter({ ...filter, buyer: filter.buyer === id ? '' : id });
  // the same buyers for what lies here and what is still to come, the largest first
  const buyers = useMemo(() => { const m = new Map<string, [number, number]>(); for (const r of x.rows(wide)) { const b = buyerName(r.b), v = m.get(b) || [0, 0]; m.set(b, [v[0] + Math.max(0, r.stock), v[1] + Math.max(0, r.balance)]); } return [...m].filter(([, [a, b]]) => a + b > 0.5).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 9).map(([name, [a, b]]): BarItem => ({ id: name, name, parts: [[a, 'green'], [b, 'red']], value: '' })); }, [wide, x]);
  const pending = challans.filter((d) => d.st === 'Pending'), loading = !desk.boot && !desk.error;
  const done = (t: string) => { show(t); setOpen(null); };
  const stock: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('sl', 'Lot', 60), text('st', 'Style', 110), text('c', 'Colour', 180), text('f', 'Fabric', 160), text('gsm', 'GSM', 65), text('dia', 'Dia', 65), num('required', 'Required'), num('received', 'Received'), num('balance', 'Balance'), num('issued', 'To cutting'), num('returned', 'Returned', undefined, 95), num('stock', 'Stock'), ...SHARED, date('tpe', 'T&A end'), text('cuttingOk', 'Cutting OK', 100, (r) => (r.cuttingOk ? 'OK' : '')), stat(STOCK)];
  const inCols: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('ch', 'Challan', 110), date('d', 'Date'), text('c', 'Colour', 180), text('f', 'Fabric', 160), num('body', 'Body'), num('lrib', 'Lycra rib'), num('sj', 'S. jersey'), num('total', 'Challan qty', tri, 110), num('got', 'Weighed', (r) => tri(r.acc)), text('loc', 'Location', 130, placeOf), text('rej', 'Remarks', 160, (r) => r.rej || r.acc?.n || ''), stat(CHALLAN)];
  const cutCols: GridColumn<Row>[] = [buyer, text('j', 'Job', 100), text('kind', 'Type', 80), text('no', 'No.', 100), date('d', 'Date'), text('c', 'Colour', 180), text('f', 'Fabric', 160), text('lot', 'Cutting lot / remarks', 170), num('body', 'Body'), num('lrib', 'Lycra rib'), num('sj', 'S. jersey'), num('qty', 'Net issue')];
  return (
    <div className="fl-page">
      <Tools>
        {desk.can('Finished Fabric Store') && <Button variant="primary" onClick={() => setOpen({ kind: 'issue' })}>+ Issue to cutting</Button>}
        {tab === 'stock' && desk.can('Finished Fabric Store') && <Button onClick={() => setOpen({ kind: 'count' })}>Stock count</Button>}
        {tab === 'layout' && desk.can('Finished Fabric Store') && <Button onClick={() => setOpen({ kind: 'layout' })}>Racks</Button>}
        <span className="spacer" />
        <Tabs value={tab} onChange={setTab} items={[['stock', 'Stock'], ['layout', 'TV'], ['in', 'Receive', pending.length], ['cut', 'Cutting issues']]} />
      </Tools>
      <LoadError error={desk.error} retry={desk.load} />
      {tab === 'layout' && loading && <SkeletonTable rows={10} />}
      {tab === 'layout' && desk.boot && <StoreLayout title="Finished Fabric Store" staleSince={desk.error ? desk.loadedAt : null} left={left} all={all} filter={filter} setFilter={setFilter} racks={racks} onShelf={(key) => setOpen({ kind: 'shelf', key })} onLine={(row) => setOpen({ kind: 'line', row })}
        cards={(x) => [{ label: 'In store', value: sum(x, (r) => r.physical), tone: 'is-done' }, { label: 'Jobs in store', value: new Set(x.filter((r) => r.physical > 0.5).map((r) => `${r.b}|${r.j}`)).size, unit: 'jobs' }, { label: 'No shelf', value: sum(x, (r) => r.noShelf), tone: 'is-mid' }, { label: 'To receive', value: sum(pending, tri), tone: 'is-mid' }, { label: 'Received today', value: sum(challans.filter((d) => d.acc?.d === today), (d) => tri(d.acc)) }, { label: 'Issued today', value: sum(issues.filter((i) => i.kind !== 'Return' && i.d === today), (i) => i.qty) }, { label: 'To come', value: sum(x, (r) => r.balance), tone: 'is-due' }, { label: 'T&A late', value: new Set(x.filter((r) => r.balance > r.required * 0.02 && r.tpe && r.tpe < today).map((r) => `${r.b}|${r.j}`)).size, unit: 'jobs', tone: 'is-due' }]}
        lists={[{ title: 'Waiting to receive', rows: boardRows(pending.map((d) => ({ ...all[d.i], open: tri(d) })), (r) => `${kg(r.open)} kg`, 'is-mid') }, { title: 'Shipment next, fabric to come', rows: boardRows(all.filter((r) => r.ship >= today && r.balance > r.required * 0.02).sort((a, b) => a.ship.localeCompare(b.ship)), (r) => `${kg(r.balance)} kg · ${fmtDate(r.ship)}`, 'is-due') }]} />}
      {tab !== 'layout' && <Filters rows={all} filter={filter} setFilter={setFilter} />}
      {tab !== 'layout' && <Kpis {...cards} items={[{ label: 'Stock', value: sum(seen, (r) => Math.max(0, r.stock)), unit: 'kg', tone: 'green', pick: 'in' }, { label: 'Challans to receive', value: sum(xIn.rows(challans, 'cards').filter((d) => d.st === 'Pending'), tri), unit: 'kg', tone: 'amber', pick: 'Pending' }, { label: 'Issued today', value: sum(xCut.rows(issues, 'cards').filter((r) => r.kind !== 'Return' && r.d === today), (r) => r.qty), unit: 'kg', tone: 'blue', pick: 'today' }, { label: 'To come from dyeing', value: sum(seen, (r) => r.balance), unit: 'kg', tone: 'red', pick: 'come' }]} />}
      {tab === 'stock' && rows.length > 0 && <div className="sh-band" {...fx}><NameTable title="Fabric by buyer, kg" items={buyers} picked={filter.buyer} onPick={onBuyer} rows={[['In stock', (r) => kg(r.parts[0][0]), 'green'], ['To come from dyeing', (r) => kg(r.parts[1][0]), 'red']]} /></div>}
      {tab === 'stock' && <DataGrid storageKey="finished-stock" exportName="finished-fabric-stock" {...x.table(rows)} columns={stock} rowKey={(r) => r.id} loading={loading} emptyText="No fabric lines" selectable={desk.can('Finished Fabric Store')} bulkActions={bulk(desk, 'finished', (list) => setOpen({ kind: 'empty', rows: list }))} onRowClick={(row) => setOpen({ kind: 'line', row })} />}
      {tab === 'in' && <DataGrid storageKey="finished-in" exportName="finished-fabric-challans" {...xIn.table(challans)} columns={inCols} rowKey={(r) => r.id} loading={loading} emptyText="No challans yet" onRowClick={(row) => setOpen({ kind: 'receive', row })} />}
      {tab === 'cut' && <DataGrid storageKey="finished-cut" exportName="cutting-issues" {...xCut.table(issues)} columns={cutCols} rowKey={(r) => r.id} loading={loading} emptyText="No issues yet" />}
      {open?.kind === 'issue' && <FinishedForm desk={desk} racks={racks} rows={all.filter((r) => r.stock > 0.5)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'receive' && <FinishedReceive desk={desk} racks={racks} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'line' && <FinishedLine desk={desk} racks={racks} s={s} row={all[open.row.i]} onClose={() => setOpen(null)} onDone={done} />}
      {(open?.kind === 'count' || open?.kind === 'shelf' || open?.kind === 'layout' || open?.kind === 'empty') && <SharedPanels open={open} kind="finished" desk={desk} racks={racks} rows={all} shown={rows} left={left} places={FINISHED_LOCATIONS} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}
function FinishedForm({ desk, rows, onClose, onDone }: P & { rows: Row[] }) {
  const [l, setL] = useState<Row | null>(null); const [ref, setRef] = useState(''); const [parts, setParts] = useState<Parts>(NONE); const take = useTake(l, tri(partKg(parts)));
  const save = async () => {
    const p = partKg(parts), q = tri(p); if (!(q > 0)) throw new Error('Enter the kg');
    if (q > l!.stock + 0.5) throw new Error(`Only ${kg(l!.stock)} kg in stock`);
    take.check();
    await desk.save((s) => { const k = N(s.cseq) + 1; return { cseq: k, cut: [...s.cut, { no: docNo('FI', k), i: l!.i, lot: ref.trim(), ...p, ...(take.from.length ? { from: take.from } : {}), d: todayDhaka(), by: 'Finished Fabric Store' }] }; });
    onDone(`${kg(q)} kg issued to lot ${ref}`);
  };
  return (
    <SidePanel title="Issue to cutting" onClose={onClose} disabled={!l} onSave={save}>
      <LinePicker rows={rows} value={l} onPick={setL} id={(r) => r.id} text={lineText} sub={(r) => `${r.f || ''} · ${kg(r.stock)} kg in stock${r.shelf ? ` · ${r.shelf}` : ''}`} />
      {l && <><Field label="Cutting lot no."><Text required value={ref} onText={setRef} /></Field><div className="fl-f">In stock<b style={{ fontSize: 15, padding: '8px 0' }}>{kg(l.stock)} kg</b></div><PartFields value={parts} onChange={(p) => { setParts(p); take.reset(); }} />{take.field}</>}
    </SidePanel>
  );
}
function FinishedReceive({ desk, racks, row, onClose, onDone }: P & { row: Row }) {
  const can = row.st === 'Pending' && desk.can('Finished Fabric Store');
  const [parts, setParts] = useState<Parts>({ body: String(row.body || ''), lrib: String(row.lrib || ''), sj: String(row.sj || '') });
  const [f, setF] = useState({ rolls: String(row.rolls || ''), shelf: '', n: '' }); const [reject, setReject] = useState(false);
  const undo = useUndo(row, desk, 'Finished Fabric Store', 'Dyeing Production', 'ddel', onDone), used = useMemo(() => usedKg('finished', desk), [desk]);
  const save = async () => {
    if (undo.on) return undo.save();
    const patch = reject ? { st: 'Rejected', rej: f.n } : { st: 'Accepted', acc: { ...partKg(parts), rolls: N(f.rolls), loc: rackPlace(racks, f.shelf, FINISHED_LOCATIONS[0]), ...(f.shelf ? { shelf: f.shelf } : {}), n: f.n, d: todayDhaka(), by: 'Finished Fabric Store' } };
    await desk.save((s) => ({ ddel: s.ddel.map((d: Row) => (d.id === row.id ? { ...d, ...patch } : d)) })); onDone(reject ? `Challan ${row.ch} rejected` : `${kg(tri(partKg(parts)))} kg received`);
  };
  return (
    <SidePanel title={`Challan ${row.ch}`} onClose={onClose} onSave={can || undo.on ? save : undefined} saveLabel={undo.on ? undo.label : reject ? 'Reject' : 'Receive'} tone={reject || undo.on ? 'danger' : 'primary'} extra={<>{can && <Button type="button" onClick={() => setReject(!reject)}>{reject ? 'Back' : 'Reject'}</Button>}{undo.button}</>}>
      <Facts rows={[['Buyer', buyerName(row.b)], ['Job', row.j], ['Colour', row.c], ['Fabric', row.f], ['Challan', `${kg(tri(row))} kg`], ['Weighed', row.acc && `${kg(tri(row.acc))} kg`], ['Location', placeOf(row)], ['Status', statusText(CHALLAN, row.st)], ['Remarks', row.rej || row.acc?.n || row.undo?.why]]} />
      {undo.field}
      {can && !reject && <><PartFields value={parts} onChange={setParts} /><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field><ShelfPick racks={racks} used={used} value={f.shelf} onChange={(shelf) => setF({ ...f, shelf })} /></>}
      {can && <Field label={reject ? 'Reason' : 'Remarks'} wide><Text required={reject} value={f.n} onText={(v) => setF({ ...f, n: v })} /></Field>}
    </SidePanel>
  );
}
function FinishedLine({ desk, racks, s: now, row, onClose, onDone }: P & { row: Row; s: Record<string, any> }) {
  const store = desk.can('Finished Fabric Store'), [form, setForm] = useState(() => lineForm(row)), [back, setBack] = useState('');
  const cutting = desk.can('Cutting') && row.received > 0, reuse = desk.can('Finished Fabric Store') && row.cuttingOk && row.stock >= 2 && row.status !== 'Sent to reuse';
  const [ret, setRet] = useState({ kg: '', n: '' }); const [ok, setOk] = useState<boolean>(row.cuttingOk); const [ship, setShip] = useState(''); const [loc, setLoc] = useState(FINISHED_LOCATIONS[0]);
  const save = async () => {
    const said: string[] = [], key = `${row.b}|${row.j}`;
    await desk.save((s) => {
      const out: Row = store ? lineChanges('finished', row, form, s, said) : {};
      if (N(ret.kg) > 0) { if (N(ret.kg) > row.issued - row.returned + 0.5) throw new Error(`Only ${kg(row.issued - row.returned)} kg was issued and not returned`); out.ret = [...s.ret, { i: row.i, kg: N(ret.kg), n: ret.n, ...(back ? { to: back } : {}), d: todayDhaka(), by: 'Cutting' }]; said.push(`${kg(ret.kg)} kg returned`); }
      if (ok !== row.cuttingOk) { const { [key]: _, ...rest } = s.cutok; out.cutok = ok ? { ...rest, [key]: { d: todayDhaka(), by: 'Cutting' } } : rest; said.push(ok ? 'cutting OK' : 'cutting OK removed'); }
      if (ship) { out.fre = { ...s.fre, [row.i]: { kg: Math.round(row.stock), ship, loc, d: todayDhaka(), by: 'Finished Fabric Store' } }; said.push(`${kg(row.stock)} kg sent to reuse`); }
      if (!Object.keys(out).length) throw new Error('Nothing changed');
      return out;
    });
    onDone(`${buyerName(row.b)} ${row.j}: ${said.join(', ')}`);
  };
  const cancel = async (no: string, why: string) => {
    if (no.startsWith('RT-')) await desk.save((s) => { const { n: _, ...was } = s.ret[+no.slice(3) - 1]; return { ret: [...s.ret, { ...was, kg: -N(was.kg), rev: no, why, d: todayDhaka(), by: store ? 'Finished Fabric Store' : 'Cutting' }] }; });
    else await desk.save((s) => { const was = s.cut.find((x: Row) => x.no === no), k = N(s.cseq) + 1; return { cseq: k, cut: [...s.cut, { ...was, no: docNo('FI', k), body: -N(was.body), lrib: -N(was.lrib), sj: -N(was.sj), ...(was.from ? { from: was.from.map((t: Row) => ({ k: t.k, kg: -t.kg })) } : {}), rev: no, why, d: todayDhaka(), by: 'Finished Fabric Store' }] }; });
    onDone(`${no} cancelled`);
  };
  const items = history([...(now.ddel || []).filter((d: Row) => d.i === row.i && d.acc).map((d: Row) => ({ id: d.id, d: d.acc.d, text: `Received, challan ${d.ch}`, kg: tri(d.acc), note: d.acc.shelf && shelfName(d.acc.shelf) })), ...issuesOf(now.cut, row.i, (x) => `Cutting lot ${x.lot}`, tri), ...issuesOf((now.ret || []).map((x: Row, k: number) => ({ ...x, no: `RT-${k + 1}` })), row.i, () => 'Returned from cutting', (x) => -N(x.kg)).map((x) => ({ ...x, note: x.note || now.ret[+x.id.slice(3) - 1].n }))], now, row.i);
  return (
    <SidePanel title={lineText(row)} onClose={onClose} onSave={cutting || reuse || (store && row.received > 0) ? save : undefined}>
      <Facts rows={[['Fabric', row.f], ['GSM / dia', [row.gsm, row.dia].filter(Boolean).join(' / ')], ['Style', row.st], ['Dyed at', row.df], ['Required', `${kg(row.required)} kg`], ['Received', `${kg(row.received)} kg`], ['Issued', `${kg(row.issued)} kg`], ['Stock', `${kg(row.stock)} kg`], ['Shelf', row.at.map((x: Row) => `${shelfName(x.k)} (${kg(x.kg)} kg)`).join(', ')], ['No shelf', row.noShelf > 0 && `${kg(row.noShelf)} kg`], ['Shipment', row.ship && fmtDate(row.ship)], ['Merchandiser', row.mr], ['Challans', row.ch], ['T&A end', row.tpe && fmtDate(row.tpe)]]} />
      <LineStoreFields kind="finished" desk={desk} row={row} racks={racks} form={form} set={(p) => setForm({ ...form, ...p })} />
      {cutting && <><h3 className="fb-h fl-wide">Cutting</h3><Field label="Return (kg)"><Num value={ret.kg} onText={(v) => setRet({ ...ret, kg: v })} /></Field><Field label="Reason"><Text required={N(ret.kg) > 0} value={ret.n} onText={(v) => setRet({ ...ret, n: v })} /></Field>{N(ret.kg) > 0 && <ShelfPick racks={racks} value={back} onChange={setBack} />}<label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />Cutting of job {row.j} is complete</label></>}
      {reuse && <><h3 className="fb-h fl-wide">Send {kg(row.stock)} kg to reuse</h3><Field label="Shipped on"><Text type="date" max={todayDhaka()} value={ship} onText={setShip} /></Field><Field label="Location"><Pick value={loc} onText={setLoc} options={FINISHED_LOCATIONS} /></Field></>}
      <History items={store ? items : items.map((x) => ({ ...x, cancel: x.cancel && x.id.startsWith('RT-') }))} onCancel={store || cutting ? cancel : undefined} />
    </SidePanel>
  );
}
