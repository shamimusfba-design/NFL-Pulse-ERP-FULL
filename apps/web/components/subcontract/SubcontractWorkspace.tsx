'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { barsBy } from '../../lib/bars';
import { Quick, statusQuick } from '../../lib/quick';
import { OrderRow } from '../../lib/outside';
import { filterQuality, isFiltered, QualityFilter, startFilter } from '../../lib/quality';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { SUPPLIERS_OF } from '../../lib/lists';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { EntryPanel } from '../production/EntryPanel';
import { useFxScope } from '../fx';
import '../merch/merch.css';
import { type EntryRow, type Process, type StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Badge, BarKey, BarList, Button, Card, Choice, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast, useFresh } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';

type Row = OrderRow;
const STATUS: StatusMap = { NOT_SENT: ['Not sent', null], SENT_TO_VENDOR: ['With supplier', 'amber'], IN_PROGRESS: ['Partly back', 'blue'], DELAYED: ['Late', 'red'], COMPLETED: ['Completed', 'green'], NO_WORK_ORDER: ['No work order', 'amber'] };
const PROCESS: [string, string][] = [['PRINTING', 'Printing'], ['EMBROIDERY', 'Embroidery'], ['WASH', 'Garment wash'], ['SEWING', 'Sewing'], ['OTHER', 'Other']];
/** Send and receive of these are floor entries. */
const MOVES: Record<string, [Process, Process]> = { PRINTING: ['PRINT_SEND', 'PRINT_RECEIVE'], EMBROIDERY: ['EMB_SEND', 'EMB_RECEIVE'] };
const label = (p: string) => PROCESS.find(([k]) => k === p)?.[1] || p;
const plain = (v: string | null) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), same = (a: string | null, b: string) => plain(a) === plain(b), KEY = <BarKey items={[['blue', 'In time'], ['red', 'Late']]} />;

const COLUMNS: GridColumn<Row>[] = [
  { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) },
  { key: 'workOrderNo', header: 'Work order', width: 120, value: (r) => r.workOrderNo || '' }, { key: 'processType', header: 'Process', width: 115, value: (r) => label(r.processType) },
  { key: 'vendorName', header: 'Supplier', width: 160, value: (r) => r.vendorName }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
  { key: 'orderQty', header: 'Work order qty', width: 125, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'sentQty', header: 'Sent', width: 90, numeric: true, total: true, value: (r) => r.sentQty },
  { key: 'receivedQty', header: 'Received', width: 100, numeric: true, total: true, value: (r) => r.receivedQty }, { key: 'rejectQty', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.rejectQty },
  { key: 'balanceQty', header: 'With supplier', width: 120, numeric: true, total: true, value: (r) => r.balanceQty, render: (r) => <b style={{ color: r.balanceQty ? 'var(--nos-mid)' : undefined }}>{fmtNum(r.balanceQty)}</b> },
  { key: 'sentDate', header: 'First sent', width: 95, value: (r) => fmtDate(r.sentDate) }, { key: 'expectedReturnDate', header: 'Return due', width: 100, value: (r) => fmtDate(r.expectedReturnDate) },
  { key: 'status', header: 'Status', width: 130, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> },
];

export default function SubcontractWorkspace() {
  return <Shell title="Sub-contract"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ list: '/planning/subcontract' });
  useFresh(load);
  const [tab, setTab] = useState('ALL'), [filter, setFilter] = useState<QualityFilter>(startFilter), [party, setParty] = useState(''), fx = useFxScope();
  const all = useMemo<Row[]>(() => data.list?.rows || [], [data.list]);
  const found = useMemo(() => filterQuality(all, filter).filter((r) => !party || same(r.vendorName, party)), [all, filter, party]);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const kind = (t: string, rows: Row[]) => (t === 'ALL' ? rows : t === 'OTHER' ? rows.filter((r) => !MOVES[r.processType]) : rows.filter((r) => r.processType === t)), rows = kind(tab, found);
  const parties = [...new Map(kind(tab, all).map((r) => [r.vendorName.toUpperCase().replace(/[^A-Z0-9]/g, ''), r.vendorName])).values()].sort();
  const lists = <><Selects pool={all} filter={filter} setFilter={setFilter} extra={[]} /><FilterSelect aria-label="Supplier" value={party} onChange={(e) => setParty(e.target.value)}><option value="">All suppliers</option>{parties.map((p) => <option key={p} value={p}>{p}</option>)}</FilterSelect></>;
  const change = (f: QualityFilter) => { setFilter(f); if (!isFiltered(f)) setParty(''); };
  // Each chart is added up without its own choice.
  const late = (r: Row) => (r.status === 'DELAYED' ? r.balanceQty : 0), inTime = (r: Row) => r.balanceQty - late(r), bySupplier = kind(tab, filterQuality(all, filter)), supplier = new Map(bySupplier.map((r) => [plain(r.vendorName), r.vendorName]));
  const charts = (x: Cross) => <div className="mh-two" {...fx}>
    <Card title="With suppliers" action={KEY}><BarList items={barsBy(x.rows(bySupplier), (r) => plain(r.vendorName), [['blue', inTime], ['red', late]], { keep: plain(party), name: (id) => supplier.get(id) || id, none: 'No supplier' })} picked={plain(party)} empty="Nothing sent out" onPick={(id) => setParty(plain(party) === id ? '' : supplier.get(id) || '')} /></Card>
    <Card title="With suppliers, by process" action={KEY}><BarList items={barsBy(x.rows(found), (r) => (MOVES[r.processType] ? r.processType : 'OTHER'), [['blue', inTime], ['red', late]], { name: (id) => label(id) })} picked={tab === 'ALL' ? '' : tab} empty="Nothing sent out" onPick={(id) => setTab(tab === id ? 'ALL' : id)} /></Card>
  </div>;
  const tabs = <Tabs value={tab} onChange={setTab} items={[['ALL', 'All', found.length], ['PRINTING', 'Printing', kind('PRINTING', found).length], ['EMBROIDERY', 'Embroidery', kind('EMBROIDERY', found).length], ['OTHER', 'Other', kind('OTHER', found).length]]} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <FilterBar filter={filter} setFilter={change} hint="Job or style" after={party && !isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setParty('')}>Clear</Button>}>{lists}</FilterBar>
      <WorkOrders rows={rows} can={!!data.list?.can} onSaved={(t) => { toast(t); load(); }} tabs={tabs} charts={charts} />
    </div>
  );
}

const QUICK: Quick<Row>[] = statusQuick<Row>(STATUS, (r) => r.status, ['DELAYED', 'NO_WORK_ORDER', 'SENT_TO_VENDOR', 'IN_PROGRESS', 'NOT_SENT', 'COMPLETED']), CARDS: Quick<Row>[] = [...QUICK, ...([['out', 'With suppliers', (r) => r.balanceQty > 0], ['back', 'Received', (r) => r.receivedQty > 0], ['reject', 'Reject', (r) => r.rejectQty > 0]] as [string, string, (r: Row) => boolean][]).map(([key, label, test]) => ({ key, label, tone: null, card: true, test }))];
type Cross = ReturnType<typeof useCross<Row>>;
/** Work orders and the goods sent against them. The print and embroidery desks show their own part of this list. */
export function WorkOrders({ rows: shown, can, onSaved, tabs, charts, process, canMove = true }: { rows: Row[]; can: boolean; onSaved: (text: string) => void; tabs?: React.ReactNode; /** drawn with the rows that the cards and the table leave */ charts?: (x: Cross) => React.ReactNode; process?: 'PRINTING' | 'EMBROIDERY'; canMove?: boolean }) {
  const x = useCross<Row>(CARDS), seen = x.rows(shown, 'cards');
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const [entry, setEntry] = useState<{ process: Process; row: Row; style: StyleHit | null } | null>(null);
  const columns = useMemo<GridColumn<Row>[]>(() => COLUMNS.filter((c) => !process || c.key !== 'processType'), [process]);
  const closeEntry = useCallback(() => setEntry(null), []);
  const sum = (k: 'balanceQty' | 'receivedQty' | 'rejectQty', list = seen) => list.reduce((a, r) => a + r[k], 0), back = sum('receivedQty') + sum('rejectQty'), late = seen.filter((r) => r.status === 'DELAYED');
  const move = async (row: Row, process: Process) => {
    const hits = await api(`/production/styles?q=${encodeURIComponent(row.jobNo)}&process=${process}`).catch(() => []);
    setOpen(null); setEntry({ process, row, style: (Array.isArray(hits) && hits.find((h: StyleHit) => h.styleId === row.styleId)) || null });
  };
  return (
    <>
      <Tools>{tabs}<span className="spacer" />{can && <><a className="nos-btn nos-btn-secondary" href={`/modules/work-orders?kind=${process || 'PRINTING'}`}>Work order sheets</a><Button variant="primary" onClick={() => setOpen('new')}>+ Work order</Button></>}</Tools>
      <Kpis {...x.cards} items={[
        { label: 'With suppliers', value: sum('balanceQty'), unit: 'pcs', tone: 'amber', pick: 'out' }, { label: 'Late', value: sum('balanceQty', late), unit: `pcs · ${late.length} orders`, tone: late.length ? 'red' : 'green', pick: 'DELAYED' },
        { label: 'Received', value: sum('receivedQty'), unit: 'pcs', tone: 'green', pick: 'back' }, { label: 'Reject', value: back ? `${((sum('rejectQty') / back) * 100).toFixed(1)}%` : '—', tone: sum('rejectQty') ? 'red' : 'green', pick: 'reject' },
      ]} />
      {charts?.(x)}
      <DataGrid storageKey="subcontract" exportName="subcontract" {...x.table(shown)} columns={columns} rowKey={(r) => r.id} onRowClick={setOpen} emptyText="No work orders or challans" />
      {open && <OrderPanel key={open === 'new' ? 'new' : open.id} row={open === 'new' ? null : open} can={can} onMove={move} onClose={() => setOpen(null)} onSaved={(t) => { setOpen(null); onSaved(t); }} process={process} canMove={canMove} />}
      {entry && <EntryPanel process={entry.process} lines={[]} initial={entry.style} party={entry.row.vendorName} onClose={closeEntry} onSaved={onSaved} />}
    </>
  );
}

/** A work order that came from a sheet is changed on the sheet, so `can` is off for it. */
function OrderPanel({ row, can: may, onMove, onClose, onSaved, process, canMove }: { row: Row | null; can: boolean; process?: string; canMove: boolean; onMove: (r: Row, p: Process) => void; onClose: () => void; onSaved: (t: string) => void }) {
  const can = may && !row?.sheetId, [style, setStyle] = useState<StyleHit | null>(null);
  const [f, setF] = useState({
    workOrderNo: row?.workOrderNo || '', vendorName: row?.vendorName || '', processType: row?.processType || process || 'PRINTING', orderQty: String(row?.orderQty ?? (row ? row.sentQty : '')), sentDate: row?.sentDate || '', expectedReturnDate: row?.expectedReturnDate || '', remarks: row?.remarks || '',
    sentQty: String(row?.sentQty || ''), receivedQty: String(row?.receivedQty || ''), rejectQty: String(row?.rejectQty || ''), receivedDate: row?.receivedDate || '', challanNo: row?.challanNo || '',
  });
  const [challans, setChallans] = useState<EntryRow[]>([]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const moves = MOVES[f.processType], isNew = !row?.workOrderNo;
  useEffect(() => { if (row && MOVES[row.processType]) api(`/production/entries?styleId=${row.styleId}&process=${MOVES[row.processType].join(',')}`).then((r) => Array.isArray(r) && setChallans(r.filter((e: EntryRow) => same(e.party, row.vendorName)))).catch(() => {}); }, [row]);
  const save = async () => {
    const styleId = row?.styleId || style?.styleId; if (!styleId) throw new Error('Select the job');
    await post('/planning/subcontract', { ...f, styleId, isNew, orderQty: N(f.orderQty), ...(moves ? { sentDate: undefined, sentQty: undefined, receivedQty: undefined, rejectQty: undefined } : { sentQty: N(f.sentQty), receivedQty: N(f.receivedQty), rejectQty: N(f.rejectQty) }) });
    onSaved('Work order saved');
  };
  return (
    <SidePanel title={row ? row.workOrderNo || 'No work order' : 'New work order'} onClose={onClose} onSave={can ? save : undefined}
      extra={<>{row?.sheetId && <a className="nos-btn nos-btn-secondary" href={`/modules/work-orders?id=${row.sheetId}`}>Work order sheet</a>}{row && moves && canMove && <><Button type="button" onClick={() => onMove(row, moves[0])}>Send</Button><Button type="button" disabled={row.balanceQty <= 0} onClick={() => onMove(row, moves[1])}>Receive</Button></>}</>}>
      {row ? <div className="fl-job fl-wide"><span><b>{displayJobNo(row.jobNo, row.buyer)}</b> · {row.styleNo}<br />{row.buyer}</span><Status map={STATUS} value={row.status} /></div> : <StylePicker value={style} onChange={(s) => { setStyle(s); if (s && !f.orderQty) set('orderQty')(String(s.orderQty)); }} />}
      {row && <Facts rows={[['Sent', `${fmtNum(row.sentQty)} pcs`], ['Received', `${fmtNum(row.receivedQty)} pcs`], ['Reject', `${fmtNum(row.rejectQty)} pcs`], ['With supplier', `${fmtNum(row.balanceQty)} pcs`]]} />}
      <Field label="Work order no."><Text required maxLength={60} value={f.workOrderNo} disabled={!can || !isNew} onText={set('workOrderNo')} /></Field>
      <Field label="Process"><Pick value={f.processType} disabled={!can || !!row || !!process} onText={set('processType')} options={PROCESS} /></Field>
      <Field label="Supplier" wide><Choice required maxLength={120} list={SUPPLIERS_OF[f.processType] || 'SUPPLIER_OTHER'} value={f.vendorName} disabled={!can || (!!row && !!moves && row.sentQty > 0)} onText={set('vendorName')} /></Field>
      <Field label="Work order qty"><Num required min={1} step={1} value={f.orderQty} disabled={!can} onText={set('orderQty')} /></Field>
      <Field label="Return due"><Text type="date" value={f.expectedReturnDate} disabled={!can} onText={set('expectedReturnDate')} /></Field>
      {!moves && <>
        <Field label="Sent"><Num step={1} value={f.sentQty} disabled={!can} onText={set('sentQty')} /></Field><Field label="Sent date"><Text type="date" value={f.sentDate} disabled={!can} onText={set('sentDate')} /></Field>
        <Field label="Received"><Num step={1} value={f.receivedQty} disabled={!can} onText={set('receivedQty')} /></Field><Field label="Received date"><Text type="date" value={f.receivedDate} disabled={!can} onText={set('receivedDate')} /></Field>
        <Field label="Reject"><Num step={1} value={f.rejectQty} disabled={!can} onText={set('rejectQty')} /></Field><Field label="Challan no."><Text maxLength={60} value={f.challanNo} disabled={!can} onText={set('challanNo')} /></Field>
      </>}
      <Field label="Remarks" wide><Text maxLength={300} value={f.remarks} disabled={!can} onText={set('remarks')} /></Field>
      {challans.length > 0 && <div className="fl-wide"><h3 className="fb-h">Challans</h3><table className="fl-hours"><thead><tr><th>Date</th><th>Challan</th><th>Colour</th><th>Pcs</th><th>Reject</th></tr></thead><tbody>{challans.map((c) => <tr key={c.id}><td>{fmtDate(c.date)} {c.process.endsWith('SEND') ? <Badge tone="mid">Out</Badge> : <Badge tone="done">In</Badge>}</td><td>{c.challanNo}</td><td>{c.color}</td><td>{fmtNum(c.qty)}</td><td>{c.rejectQty ? fmtNum(c.rejectQty) : ''}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}
