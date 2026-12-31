'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Printer, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { buyerName } from '../../lib/buyer';
import { demoMode } from '../../lib/demo-mode';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { filterGoods, floorOf, floorsOf, GOODS, GoodsData, GoodsFilter, goodsChoices, GoodsJob, GoodsMove, GoodsPo, inMonth, jobsOf, KIND, NO_GOODS_FILTER, numbersText, onBoard, poName, STATES, sum, wip } from '../../lib/goods';
import { statusQuick } from '../../lib/quick';
import { Facts, Field, LoadError, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, DataGrid, FilterRow, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useFresh, useToast } from '../ui';
import GoodsBoard, { binLines, Floors } from './GoodsBoard';
import GoodsPrints, { GoodsPrint } from './GoodsPrints';
import GoodsSheet, { EMPTY_GOODS, GoodsTyped } from './GoodsSheet';
import '../packing/packing.css';
import './goods.css';

/** The page always opens on this floor (the factory, 30 December 2026). */
const FIRST_FLOOR = 'NFL Sewing 2';
type Tab = 'board' | 'orders' | 'entry' | 'moves';
const MOVES: StatusMap = { IN: ['Put away', 'green'], MOVE: ['Move', 'blue'], OUT: ['Load', 'amber'], VOID: ['Cancelled', 'red'] };

export default function GoodsWorkspace() { return <Shell title="Finished Goods Warehouse"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show: toast } = useToast(), [every, setData] = useState<GoodsData | null>(null), [floor, setFloor] = useScreenState('GoodsWorkspace.floor', FIRST_FLOOR), [error, setError] = useState(''), [tab, setTab] = useScreenState<Tab>('GoodsWorkspace.tab', 'board'), [filter, setFilter] = useScreenState<GoodsFilter>('GoodsWorkspace.filter', NO_GOODS_FILTER);
  const [sheet, setSheet] = useState<GoodsTyped>(EMPTY_GOODS), [print, setPrint] = useState<GoodsPrint | null>(null), [job, setJob] = useState(''), [reading, setReading] = useState(false), [version, setVersion] = useState(0);
  const load = useCallback(async () => { try { const d = await api('/production/cartons'); if (!Array.isArray(d?.pos)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load]); useFresh(load);
  // One floor is open at a time, or all of them; every figure of the page belongs to it.
  const floors = useMemo(() => floorsOf(every?.pos || []), [every]), on = floors.includes(floor) ? floor : '', data = useMemo(() => every && (on ? { ...every, pos: every.pos.filter((p) => floorOf(p) === on) } : every), [every, on]);
  const pick = { floors, floor: on, onPick: setFloor };
  const typing = Object.values(sheet.typed).some((t) => t.to || t.from);
  useEffect(() => { if (!typing) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, [typing]);
  const saved = useCallback((text: string) => { toast(text); load(); setVersion((v) => v + 1); }, [toast, load]);
  const mine = useMemo(() => (data ? data.pos.filter((p) => onBoard(data, p) || inMonth(data, p) || p.toPut > 0) : []), [data]), rows = useMemo(() => filterGoods(mine, filter), [mine, filter]), found = job && data ? jobsOf(data.pos.filter((p) => p.styleId === job), data.pos)[0] : null;
  const select = (key: 'buyer' | 'mr' | 'factory', label: string, any: string) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{goodsChoices(mine, filter, key).map((v) => <option key={v} value={v}>{v}</option>)}</FilterSelect>;
  return (
    <div className="fl-page">
      <Tools>{data?.schedules?.length ? <span className="gd-from">Shipment schedule: {data.schedules.map((s) => `${s.floor}, ${fmtDate(s.date)}`).join(' · ')}</span> : null}<span className="spacer" />{every?.canEdit && <Button size="sm" onClick={() => setReading(true)}><Upload size={15} />Shipment schedule</Button>}<Tabs<Tab> value={tab} onChange={setTab} items={([['board', 'Warehouse'], ['orders', 'PO list'], ['entry', 'Entry'], ['moves', 'History']] as [Tab, string][]).filter(([id]) => id !== 'entry' || data?.canEdit)} /></Tools>
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'board' && <GoodsBoard data={data} floors={pick} filter={filter} setFilter={setFilter} onPrint={setPrint} />}
        {(tab === 'orders' || tab === 'entry') && <FilterRow><Text aria-label="Search job, style or PO" placeholder="Job, style or PO" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{select('buyer', 'Buyer', 'All buyers')}{select('mr', 'Merchandiser', 'All merchandisers')}{select('factory', 'Factory', 'All factories')}<Floors {...pick} />{Object.values(filter).some(Boolean) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_GOODS_FILTER)}>Clear</Button>}</FilterRow>}
        {tab === 'orders' && <Orders rows={rows} onOpen={setJob} />}
        {tab === 'entry' && data.canEdit && <GoodsSheet rows={rows} all={every!.pos} blocks={data.blocks} today={data.today} sheet={sheet} setSheet={setSheet} onSaved={saved} />}
        {tab === 'moves' && <Moves key={version} can={data.canEdit} onSaved={saved} />}
      </>}
      {reading && <Schedules onRead={load} onClose={() => setReading(false)} />}
      {found && <JobPanel key={found.styleId} job={found} onPrint={setPrint} onClose={() => setJob('')} />}
      {print && <GoodsPrints print={print} onClose={() => setPrint(null)} />}
    </div>
  );
}

type Sheet = { file: string; state: 'WAIT' | 'READ' | 'BAD'; text: string; missing?: string[] };
const SHEET: StatusMap = { WAIT: ['Reading', 'blue'], READ: ['Read', 'green'], BAD: ['Failed', 'red'] };
/** The weekly shipment schedules of the sewing floors, as Excel: one file for each floor, all at once or one by one. */
function Schedules({ onRead, onClose }: { onRead: () => Promise<void>; onClose: () => void }) {
  const [sheets, setSheets] = useState<Sheet[]>([]), [busy, setBusy] = useState(false), input = useRef<HTMLInputElement>(null);
  const take = async (list: FileList | null) => {
    const files = [...(list || [])].filter((f) => /\.xls[xmb]?$/i.test(f.name) && !f.name.startsWith('~$')); if (input.current) input.current.value = ''; if (!files.length || busy) return;
    setBusy(true); setSheets(files.map((f) => ({ file: f.name, state: 'WAIT', text: '' })));
    for (const [i, file] of files.entries()) {
      const body = new FormData(); body.append('file', file); let r: Omit<Sheet, 'file'>;
      try { const x = await api('/production/cartons/schedule', { method: 'POST', body }); r = { state: 'READ', text: `${x.floor}, ${fmtDate(x.date)}: ${fmtNum(x.jobs)} jobs, ${fmtNum(x.orders)} POs, ${fmtNum(x.pcs)} pcs`, missing: x.missing }; } catch (e: any) { r = { state: 'BAD', text: e.message }; }
      setSheets((l) => l.map((s, k) => (k === i ? { ...s, ...r } : s)));
    }
    await onRead(); setBusy(false);
  };
  return (
    <SidePanel title="Shipment schedule" onClose={onClose}>
      <div className="fl-wide gd-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files); }}><FileSpreadsheet size={28} aria-hidden /><b>Drop the Excel files of the floors here</b><Button type="button" variant="primary" autoFocus disabled={busy} onClick={() => input.current?.click()}>Choose files</Button><input ref={input} type="file" hidden multiple accept=".xlsx,.xlsm,.xls,.xlsb" aria-label="Shipment schedule files" onChange={(e) => void take(e.target.files)} /></div>
      {sheets.map((s) => <div key={s.file} className="fl-wide gd-read" role="status"><Status map={SHEET} value={s.state} /><span title={s.file}>{s.file}</span>{s.text && <b>{s.text}</b>}{!!s.missing?.length && <small>Not in the ERP: {s.missing.join(', ')}</small>}</div>)}
    </SidePanel>
  );
}

/** Every purchase order with its pieces and its places. */
function Orders({ rows, onOpen }: { rows: GoodsPo[]; onOpen: (styleId: string) => void }) {
  const x = useCross<GoodsPo>([...statusQuick<GoodsPo>(GOODS as any, (p) => p.state, STATES), { key: 'put', label: 'To put away', tone: 'amber', test: (p) => p.toPut > 0 }, { key: 'gaps', label: 'Carton number missing', tone: 'red', test: (p) => p.missing.length > 0 }]), sorted = useMemo(() => [...rows].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo) || a.no.localeCompare(b.no)), [rows]);
  const columns = useMemo<GridColumn<GoodsPo>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 110, value: (p) => buyerName(p.buyer) }, { key: 'jobNo', header: 'Job', width: 90, value: (p) => displayJobNo(p.jobNo) }, { key: 'no', header: 'PO', width: 115, value: (p) => p.no }, { key: 'state', header: 'Status', width: 160, value: (p) => statusText(GOODS, p.state), render: (p) => <Status map={GOODS} value={p.state} /> },
    { key: 'styleNo', header: 'Style', width: 125, value: (p) => p.styleNo }, { key: 'item', header: 'Item', width: 170, value: (p) => p.item || '' }, { key: 'ccd', header: 'Ship date', width: 95, value: (p) => fmtDate(p.ccd) }, { key: 'destination', header: 'Destination', width: 115, value: (p) => p.destination || '' },
    ...([['qty', 'PO qty', (p) => p.qty], ['sewn', 'Sewing output', (p) => p.sewn], ['packed', 'Packed', (p) => p.packed], ['wip', 'Packing WIP', wip], ['shipped', 'Shipped', (p) => p.shipped], ['cartons', 'Cartons', (p) => p.cartons], ['pcs', 'Pcs in blocks', (p) => p.pcs], ['toPut', 'To put away', (p) => p.toPut]] as [string, string, (p: GoodsPo) => number][]).map(([key, header, value]) => ({ key, header, width: 100, numeric: true, total: true, value })),
    { key: 'floor', header: 'Sewing floor', width: 130, value: floorOf }, { key: 'places', header: 'Block and carton no.', width: 220, value: (p) => p.places.map((l) => `${l.block} ${numbersText([l])}`).join(', ') }, { key: 'missing', header: 'Missing carton no.', width: 140, value: (p) => numbersText(p.missing.map(([from, to]) => ({ from, to }))) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (p) => p.merchandiser || '' },
  ], []);
  return <DataGrid storageKey="finished-goods" exportName={demoMode() === 'on' ? 'demo-finished-goods' : 'finished-goods'} {...x.table(sorted)} columns={columns} rowKey={(p) => p.id} frozenColumns={3} onRowClick={(p) => onOpen(p.styleId)} emptyText="No order here" />;
}

/** All orders of a job; the ticked ones are printed. */
function JobPanel({ job, onPrint, onClose }: { job: GoodsJob; onPrint: (p: GoodsPrint) => void; onClose: () => void }) {
  const { head, pos } = job, [off, setOff] = useState<string[]>([]), hits = pos.filter((p) => !off.includes(p.id)), bins = binLines(hits), flip = (id: string) => setOff(off.includes(id) ? off.filter((x) => x !== id) : [...off, id]);
  return (
    <SidePanel title={jobWithBuyer(head.jobNo, head.buyer)} onClose={onClose} extra={bins.length > 0 && <><Button type="button" onClick={() => onPrint({ kind: 'location', jobs: [{ ...job, hits }] })}><Printer size={15} />Location sheet</Button><Button type="button" onClick={() => onPrint({ kind: 'bin', lines: bins })}><Printer size={15} />Bin cards</Button></>}>
      <div className="fl-wide gd-job"><Facts rows={[['Style', head.styleNo], ['Item', head.item], ['Merchandiser', head.merchandiser], ['Pcs', fmtNum(sum(pos, (p) => p.qty))], ['Sewing output', fmtNum(sum(pos, (p) => p.sewn))], ['Packed', fmtNum(sum(pos, (p) => p.packed))], ['Packing WIP', fmtNum(sum(pos, wip))], ['Shipped', fmtNum(sum(pos, (p) => p.shipped))], ['Cartons', fmtNum(sum(pos, (p) => p.cartons))]]} /></div>
      <div className="fl-wide gd-pos"><table data-no-export="true"><thead><tr><th><input type="checkbox" aria-label="All POs" checked={!off.length} onChange={() => setOff(off.length ? [] : pos.map((p) => p.id))} /></th><th>PO</th><th>Status</th><th>Ship date</th><th>Qty</th><th>Packed</th><th>WIP</th><th>Shipped</th><th>Block and carton no.</th></tr></thead>
        <tbody>{pos.map((p) => <tr key={p.id}><td><input type="checkbox" aria-label={poName(p)} checked={!off.includes(p.id)} onChange={() => flip(p.id)} /></td><td><b>{poName(p)}</b></td><td><Status map={GOODS} value={p.state} /></td><td>{fmtDate(p.ccd)}</td><td>{fmtNum(p.qty)}</td><td>{fmtNum(p.packed)}</td><td>{fmtNum(wip(p))}</td><td>{fmtNum(p.shipped)}</td><td>{p.places.map((l) => <span key={`${l.block}${l.from}`}><b>{l.block}</b> {numbersText([l])}</span>)}</td></tr>)}</tbody></table></div>
    </SidePanel>
  );
}

/** What was put away, moved and loaded; a wrong row is cancelled with its reason. */
function Moves({ can, onSaved }: { can: boolean; onSaved: (text: string) => void }) {
  const [dates, setDates] = useScreenState('GoodsWorkspace.Moves.dates', { from: todayDhaka(-13), to: todayDhaka() }), [rows, setRows] = useState<GoodsMove[] | null>(null), [error, setError] = useState(''), [open, setOpen] = useState<GoodsMove | null>(null), [reason, setReason] = useState('');
  const load = useCallback(async () => { try { const r = await api(`/production/cartons/moves?from=${dates.from}&to=${dates.to}`); if (!Array.isArray(r)) throw new Error('The ERP server is not connected'); setRows(r); setError(''); } catch (e: any) { setError(e.message); } }, [dates]);
  useEffect(() => { load(); }, [load]);
  const kindOf = (r: GoodsMove) => (r.voidedAt ? 'VOID' : r.kind), x = useCross<GoodsMove>(statusQuick<GoodsMove>(MOVES as any, kindOf, ['IN', 'MOVE', 'OUT', 'VOID']));
  const columns = useMemo<GridColumn<GoodsMove>[]>(() => [
    { key: 'date', header: 'Date', width: 95, value: (r) => fmtDate(r.date) }, { key: 'buyer', header: 'Buyer', width: 110, value: (r) => buyerName(r.buyer) }, { key: 'jobNo', header: 'Job', width: 90, value: (r) => displayJobNo(r.jobNo) }, { key: 'po', header: 'PO', width: 115, value: (r) => r.po }, { key: 'kind', header: 'Entry', width: 110, value: (r) => statusText(MOVES, kindOf(r)), render: (r) => <Status map={MOVES} value={kindOf(r)} /> },
    { key: 'numbers', header: 'Carton no.', width: 110, value: (r) => numbersText([{ from: r.fromNo, to: r.toNo }]) }, { key: 'cartons', header: 'Cartons', width: 90, numeric: true, value: (r) => r.toNo - r.fromNo + 1 }, { key: 'qty', header: 'Pcs', width: 90, numeric: true, value: (r) => r.qty }, { key: 'block', header: 'Block', width: 80, value: (r) => r.block || '' }, { key: 'challanNo', header: 'Challan no.', width: 120, value: (r) => r.challanNo || '' },
    { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'by', header: 'Entered by', width: 120, value: (r) => r.createdByName || '' }, { key: 'voidReason', header: 'Reason', width: 160, value: (r) => r.voidReason || '' },
  ], []);
  return <>
    <FilterRow><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></FilterRow>
    <LoadError error={error} retry={load} />
    {!rows ? !error && <SkeletonTable rows={8} /> : <DataGrid storageKey="finished-goods-moves" exportName={demoMode() === 'on' ? 'demo-finished-goods-history' : 'finished-goods-history'} {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={0} onRowClick={(r) => { if (can && !r.voidedAt) { setReason(''); setOpen(r); } }} emptyText="No entry in these days" />}
    {open && <SidePanel title={`${KIND[open.kind]} · ${jobWithBuyer(open.jobNo, open.buyer)}`} tone="danger" saveLabel="Cancel entry" disabled={!reason.trim()} onClose={() => setOpen(null)} onSave={async () => { await post(`/production/cartons/${open.id}/void`, { reason }); setOpen(null); onSaved('Entry cancelled'); }}>
      <Facts rows={[['PO', open.po], ['Carton no.', numbersText([{ from: open.fromNo, to: open.toNo }])], ['Pcs', fmtNum(open.qty)], ['Block', open.block], ['Challan no.', open.challanNo], ['Date', fmtDate(open.date)]]} />
      <Field label="Reason" wide><Text required maxLength={300} value={reason} onText={setReason} /></Field>
    </SidePanel>}
  </>;
}
