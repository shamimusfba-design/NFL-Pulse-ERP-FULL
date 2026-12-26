'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { OrderRow, SupplierLoad, supplierLoads } from '../../lib/outside';
import { filterQuality, isFiltered, QualityFilter, startFilter } from '../../lib/quality';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { EntryPanel } from '../production/EntryPanel';
import { type EntryRow, type Process, type StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Badge, Button, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { Board, FilterBar, Found, Selects, SideLine, SideList, tone } from '../yarnknit/shared';

type Row = OrderRow;
const STATUS: StatusMap = { NOT_SENT: ['Not sent', null], SENT_TO_VENDOR: ['With supplier', 'amber'], IN_PROGRESS: ['Partly back', 'blue'], DELAYED: ['Late', 'red'], COMPLETED: ['Completed', 'green'], NO_WORK_ORDER: ['No work order', 'amber'] };
const PROCESS: [string, string][] = [['PRINTING', 'Printing'], ['EMBROIDERY', 'Embroidery'], ['WASH', 'Garment wash'], ['SEWING', 'Sewing'], ['OTHER', 'Other']];
/** Send and receive of these are floor entries. */
const MOVES: Record<string, [Process, Process]> = { PRINTING: ['PRINT_SEND', 'PRINT_RECEIVE'], EMBROIDERY: ['EMB_SEND', 'EMB_RECEIVE'] };
const label = (p: string) => PROCESS.find(([k]) => k === p)?.[1] || p;
const same = (a: string | null, b: string) => String(a || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === b.toUpperCase().replace(/[^A-Z0-9]/g, '');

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
  const [tab, setTab] = useState('ALL'), [filter, setFilter] = useState<QualityFilter>(startFilter), [party, setParty] = useState('');
  const all = useMemo<Row[]>(() => data.list?.rows || [], [data.list]);
  const found = useMemo(() => filterQuality(all, filter).filter((r) => !party || same(r.vendorName, party)), [all, filter, party]);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const kind = (t: string, rows: Row[]) => (t === 'ALL' || t === 'BOARD' ? rows : t === 'OTHER' ? rows.filter((r) => !MOVES[r.processType]) : rows.filter((r) => r.processType === t)), rows = kind(tab, found);
  const parties = [...new Map(kind(tab, all).map((r) => [r.vendorName.toUpperCase().replace(/[^A-Z0-9]/g, ''), r.vendorName])).values()].sort();
  const lists = <><Selects pool={all} filter={filter} setFilter={setFilter} extra={[]} /><FilterSelect aria-label="Supplier" value={party} onChange={(e) => setParty(e.target.value)}><option value="">All suppliers</option>{parties.map((p) => <option key={p} value={p}>{p}</option>)}</FilterSelect></>;
  const change = (f: QualityFilter) => { setFilter(f); if (!isFiltered(f)) setParty(''); };
  const tabs = <Tabs value={tab} onChange={setTab} items={[['ALL', 'All', found.length], ['PRINTING', 'Printing', kind('PRINTING', found).length], ['EMBROIDERY', 'Embroidery', kind('EMBROIDERY', found).length], ['OTHER', 'Other', kind('OTHER', found).length], ['BOARD', 'Board']]} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      {tab === 'BOARD' ? <><Tools>{tabs}</Tools><SupplierBoard rows={found} filter={filter} setFilter={change} lists={lists} party={party} setParty={setParty} /></> : <>
        <FilterBar filter={filter} setFilter={change} hint="Job or style" after={party && !isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setParty('')}>Clear</Button>}>{lists}</FilterBar>
        <WorkOrders rows={rows} can={!!data.list?.can} onSaved={(t) => { toast(t); load(); }} tabs={tabs} />
      </>}
    </div>
  );
}

/** Suppliers on the left with the pieces they hold, late and next goods on the right. */
function SupplierBoard({ rows, filter, setFilter, lists, party, setParty }: { rows: Row[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; lists: React.ReactNode; party: string; setParty: (v: string) => void }) {
  const today = todayDhaka(), loads = supplierLoads(rows, today), add = (k: 'out' | 'late' | 'back') => loads.reduce((a, x) => a + x[k], 0), out = rows.filter((r) => r.balanceQty > 0).sort((a, b) => (a.expectedReturnDate || '9').localeCompare(b.expectedReturnDate || '9'));
  const late = out.filter((r) => r.status === 'DELAYED'), next = out.filter((r) => r.status !== 'DELAYED'), bad = rows.reduce((a, r) => a + r.rejectQty, 0), pct = add('back') + bad ? Math.round((bad / (add('back') + bad)) * 1000) / 10 : null;
  const due = (r: Row) => (r.expectedReturnDate ? fmtDate(r.expectedReturnDate) : 'No date'), line = (r: Row) => <SideLine key={r.id} name={displayJobNo(r.jobNo, r.buyer)} sub={`${r.buyer} · ${label(r.processType)}`} mid={due(r)} right={fmtNum(r.balanceQty)} color={r.status === 'DELAYED' ? 'due' : ''} onClick={() => setFilter({ ...filter, q: r.jobNo })} />;
  const tile = (x: SupplierLoad) => <button type="button" key={x.party} className={`qc-line ${tone(x.tone)}`} aria-pressed={same(x.party, party)} onClick={() => setParty(same(x.party, party) ? '' : x.party)}><span><strong className="ct-name">{x.party}</strong><em>{fmtNum(x.out)}</em></span><i className="ct-meter" title={`${fmtNum(x.back)} of ${fmtNum(x.ordered)} back`}><i style={{ width: `${x.ordered ? Math.min(100, (x.back / x.ordered) * 100) : 0}%` }} /></i><dl><span>Back <b>{fmtNum(x.back)}</b>{x.rejectPct ? ` · reject ${x.rejectPct}%` : ''}</span><span className={x.late ? 'is-bad' : ''}><b>{x.late ? `${fmtNum(x.late)} late` : x.out && x.next ? fmtDate(x.next) : ''}</b></span></dl></button>;
  return (
    <Board name="Sub-contract" section="Sub-contract" period={fmtDate(today)} hint="Job or style" filter={filter} setFilter={setFilter} filters={lists} legend={[['due', 'Late'], ['mid', 'Due by tomorrow'], ['done', 'In time'], ['', 'Nothing out']]}
      cards={[['With suppliers', fmtNum(add('out')), 'pcs', ''], ['Late', fmtNum(add('late')), `pcs, ${late.length} orders`, late.length ? 'due' : 'done'], ['Back', fmtNum(add('back')), 'good pcs', 'done'], ['Reject', pct === null ? '-' : `${pct}%`, `${fmtNum(bad)} pcs`, bad ? 'mid' : ''], ['No work order', fmtNum(rows.filter((r) => r.status === 'NO_WORK_ORDER').length), 'sent without', rows.some((r) => r.status === 'NO_WORK_ORDER') ? 'mid' : '']]}
      side={isFiltered(filter) || party ? <Found list={rows} one="order" many="orders">{(r) => <article key={r.id} className="tv-result"><button type="button" onClick={() => setFilter({ ...filter, q: r.jobNo })}><strong>{displayJobNo(r.jobNo, r.buyer)}</strong><span>{r.buyer}</span><b className={tone(r.status === 'DELAYED' ? 'due' : r.balanceQty ? 'mid' : 'done')}>{r.balanceQty ? `${fmtNum(r.balanceQty)} out` : statusText(STATUS, r.status)}</b></button><p>{[label(r.processType), r.vendorName, `sent ${fmtNum(r.sentQty)}`, `back ${fmtNum(r.receivedQty)}`, r.balanceQty > 0 && `due ${due(r)}`].filter(Boolean).join(' · ')}</p></article>}</Found> : <><SideList title="Late" items={late.map(line)} /><SideList title="Next to come back" items={next.map(line)} /></>}>
      <div><h3>Suppliers, pcs they hold</h3>{!loads.length && <p className="tv-none">Nothing sent out</p>}<div className="qc-lines">{loads.slice(0, 36).map(tile)}</div></div>
    </Board>
  );
}

/** Work orders and the goods sent against them. The print and embroidery desks show their own part of this list. */
export function WorkOrders({ rows: shown, can, onSaved, tabs, process, canMove = true }: { rows: Row[]; can: boolean; onSaved: (text: string) => void; tabs?: React.ReactNode; process?: 'PRINTING' | 'EMBROIDERY'; canMove?: boolean }) {
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const [entry, setEntry] = useState<{ process: Process; row: Row; style: StyleHit | null } | null>(null);
  const columns = useMemo<GridColumn<Row>[]>(() => COLUMNS.filter((c) => !process || c.key !== 'processType'), [process]);
  const closeEntry = useCallback(() => setEntry(null), []);
  const sum = (k: 'balanceQty' | 'receivedQty' | 'rejectQty', list = shown) => list.reduce((a, r) => a + r[k], 0), back = sum('receivedQty') + sum('rejectQty'), late = shown.filter((r) => r.status === 'DELAYED');
  const move = async (row: Row, process: Process) => {
    const hits = await api(`/production/styles?q=${encodeURIComponent(row.jobNo)}&process=${process}`).catch(() => []);
    setOpen(null); setEntry({ process, row, style: (Array.isArray(hits) && hits.find((h: StyleHit) => h.styleId === row.styleId)) || null });
  };
  return (
    <>
      <Kpis items={[
        { label: 'With suppliers', value: sum('balanceQty'), unit: 'pcs', tone: 'amber' }, { label: 'Late', value: sum('balanceQty', late), unit: `pcs · ${late.length} orders`, tone: late.length ? 'red' : 'green' },
        { label: 'Received', value: sum('receivedQty'), unit: 'pcs', tone: 'green' }, { label: 'Reject', value: back ? `${((sum('rejectQty') / back) * 100).toFixed(1)}%` : '—', tone: sum('rejectQty') ? 'red' : 'green' },
        { label: 'Sent without work order', value: shown.filter((r) => r.status === 'NO_WORK_ORDER').length, tone: 'blue' },
      ]} />
      <Tools>{tabs}<span className="spacer" />{can && <><a className="nos-btn nos-btn-secondary" href={`/modules/work-orders?kind=${process || 'PRINTING'}`}>Work order sheets</a><Button variant="primary" onClick={() => setOpen('new')}>+ Work order</Button></>}</Tools>
      <DataGrid storageKey="subcontract" exportName="subcontract" rows={shown} columns={columns} rowKey={(r) => r.id} onRowClick={setOpen} emptyText="No work orders or challans" />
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
  const [challans, setChallans] = useState<EntryRow[]>([]); const [names, setNames] = useState<string[]>([]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const moves = MOVES[f.processType], isNew = !row?.workOrderNo;
  useEffect(() => { if (row && MOVES[row.processType]) api(`/production/entries?styleId=${row.styleId}&process=${MOVES[row.processType].join(',')}`).then((r) => Array.isArray(r) && setChallans(r.filter((e: EntryRow) => same(e.party, row.vendorName)))).catch(() => {}); }, [row]);
  useEffect(() => { if (moves) api(`/production/parties?process=${moves[0]}`).then((r) => Array.isArray(r) && setNames(r)).catch(() => {}); }, [moves]);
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
      <Field label="Supplier" wide><Text required maxLength={120} list="sc-names" value={f.vendorName} disabled={!can || (!!row && !!moves && row.sentQty > 0)} onText={set('vendorName')} /><datalist id="sc-names">{names.map((n) => <option key={n} value={n} />)}</datalist></Field>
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
