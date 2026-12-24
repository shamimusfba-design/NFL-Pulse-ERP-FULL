'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { EntryPanel } from '../production/EntryPanel';
import type { EntryRow, Process, StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';

type Row = {
  id: string; styleId: string; jobNo: string; styleNo: string; buyer: string; workOrderNo: string | null; vendorName: string; processType: string; orderQty: number | null; sentQty: number; receivedQty: number; rejectQty: number; balanceQty: number; toSendQty: number | null;
  sentDate: string; receivedDate: string; expectedReturnDate: string; challanNo: string; remarks: string; status: string;
};
const STATUS: StatusMap = { NOT_SENT: ['Not sent', null], SENT_TO_VENDOR: ['With supplier', 'amber'], IN_PROGRESS: ['Partly back', 'blue'], DELAYED: ['Late', 'red'], COMPLETED: ['Completed', 'green'], NO_WORK_ORDER: ['No work order', 'amber'] };
const PROCESS: [string, string][] = [['PRINTING', 'Printing'], ['EMBROIDERY', 'Embroidery'], ['WASH', 'Garment wash'], ['SEWING', 'Sewing'], ['OTHER', 'Other']];
/** Send and receive of these are floor entries. */
const MOVES: Record<string, [Process, Process]> = { PRINTING: ['PRINT_SEND', 'PRINT_RECEIVE'], EMBROIDERY: ['EMB_SEND', 'EMB_RECEIVE'] };
const label = (p: string) => PROCESS.find(([k]) => k === p)?.[1] || p;
const same = (a: string | null, b: string) => String(a || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === b.toUpperCase().replace(/[^A-Z0-9]/g, '');

export default function SubcontractWorkspace() {
  return <Shell title="Sub-contract"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ list: '/planning/subcontract' });
  const [tab, setTab] = useState('ALL');
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const [entry, setEntry] = useState<{ process: Process; row: Row; style: StyleHit | null } | null>(null);
  const rows: Row[] = data.list?.rows || [], can = !!data.list?.can;
  const columns = useMemo<GridColumn<Row>[]>(() => [
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'workOrderNo', header: 'Work order', width: 120, value: (r) => r.workOrderNo || '' },
    { key: 'processType', header: 'Process', width: 115, value: (r) => label(r.processType) }, { key: 'vendorName', header: 'Supplier', width: 160, value: (r) => r.vendorName },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer },
    { key: 'orderQty', header: 'Work order qty', width: 125, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'sentQty', header: 'Sent', width: 90, numeric: true, total: true, value: (r) => r.sentQty },
    { key: 'receivedQty', header: 'Received', width: 100, numeric: true, total: true, value: (r) => r.receivedQty }, { key: 'rejectQty', header: 'Reject', width: 85, numeric: true, total: true, value: (r) => r.rejectQty },
    { key: 'balanceQty', header: 'With supplier', width: 120, numeric: true, total: true, value: (r) => r.balanceQty, render: (r) => <b style={{ color: r.balanceQty ? 'var(--nos-mid)' : undefined }}>{fmtNum(r.balanceQty)}</b> },
    { key: 'sentDate', header: 'First sent', width: 95, value: (r) => fmtDate(r.sentDate) }, { key: 'expectedReturnDate', header: 'Return due', width: 100, value: (r) => fmtDate(r.expectedReturnDate) },
    { key: 'status', header: 'Status', width: 130, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> },
  ], []);
  const closeEntry = useCallback(() => setEntry(null), []);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const shown = tab === 'ALL' ? rows : tab === 'OTHER' ? rows.filter((r) => !MOVES[r.processType]) : rows.filter((r) => r.processType === tab);
  const sum = (k: 'balanceQty' | 'receivedQty' | 'rejectQty', list = shown) => list.reduce((a, r) => a + r[k], 0), back = sum('receivedQty') + sum('rejectQty'), late = shown.filter((r) => r.status === 'DELAYED');
  const move = async (row: Row, process: Process) => {
    const hits = await api(`/production/styles?q=${encodeURIComponent(row.jobNo)}&process=${process}`).catch(() => []);
    setOpen(null); setEntry({ process, row, style: (Array.isArray(hits) && hits.find((h: StyleHit) => h.styleId === row.styleId)) || null });
  };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'With suppliers', value: sum('balanceQty'), unit: 'pcs', tone: 'amber' }, { label: 'Late', value: sum('balanceQty', late), unit: `pcs · ${late.length} orders`, tone: 'red' },
        { label: 'Received', value: sum('receivedQty'), unit: 'pcs', tone: 'green' }, { label: 'Reject', value: back ? `${((sum('rejectQty') / back) * 100).toFixed(1)}%` : '—', tone: 'red' },
        { label: 'Sent without work order', value: shown.filter((r) => r.status === 'NO_WORK_ORDER').length, tone: 'blue' },
      ]} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['ALL', 'All', rows.length], ['PRINTING', 'Printing', rows.filter((r) => r.processType === 'PRINTING').length], ['EMBROIDERY', 'Embroidery', rows.filter((r) => r.processType === 'EMBROIDERY').length], ['OTHER', 'Other', rows.filter((r) => !MOVES[r.processType]).length]]} /><span className="spacer" />{can && <Button variant="primary" onClick={() => setOpen('new')}>+ Work order</Button>}</Tools>
      <DataGrid storageKey="subcontract" exportName="subcontract" rows={shown} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={setOpen} emptyText="No work orders or challans" />
      {open && <OrderPanel key={open === 'new' ? 'new' : open.id} row={open === 'new' ? null : open} can={can} onMove={move} onClose={() => setOpen(null)} onSaved={(t) => { toast(t); setOpen(null); load(); }} />}
      {entry && <EntryPanel process={entry.process} lines={[]} initial={entry.style} party={entry.row.vendorName} onClose={closeEntry} onSaved={(t) => { toast(t); load(); }} />}
    </div>
  );
}

function OrderPanel({ row, can, onMove, onClose, onSaved }: { row: Row | null; can: boolean; onMove: (r: Row, p: Process) => void; onClose: () => void; onSaved: (t: string) => void }) {
  const [style, setStyle] = useState<StyleHit | null>(null);
  const [f, setF] = useState({
    workOrderNo: row?.workOrderNo || '', vendorName: row?.vendorName || '', processType: row?.processType || 'PRINTING', orderQty: String(row?.orderQty ?? (row ? row.sentQty : '')), sentDate: row?.sentDate || '', expectedReturnDate: row?.expectedReturnDate || '', remarks: row?.remarks || '',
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
      extra={row && moves && <><Button type="button" onClick={() => onMove(row, moves[0])}>Send</Button><Button type="button" disabled={row.balanceQty <= 0} onClick={() => onMove(row, moves[1])}>Receive</Button></>}>
      {row ? <div className="fl-job fl-wide"><span><b>{displayJobNo(row.jobNo, row.buyer)}</b> · {row.styleNo}<br />{row.buyer}</span><Status map={STATUS} value={row.status} /></div> : <StylePicker value={style} onChange={(s) => { setStyle(s); if (s && !f.orderQty) set('orderQty')(String(s.orderQty)); }} />}
      {row && <Facts rows={[['Sent', `${fmtNum(row.sentQty)} pcs`], ['Received', `${fmtNum(row.receivedQty)} pcs`], ['Reject', `${fmtNum(row.rejectQty)} pcs`], ['With supplier', `${fmtNum(row.balanceQty)} pcs`]]} />}
      <Field label="Work order no."><Text required maxLength={60} value={f.workOrderNo} disabled={!can || !isNew} onText={set('workOrderNo')} /></Field>
      <Field label="Process"><Pick value={f.processType} disabled={!can || !!row} onText={set('processType')} options={PROCESS} /></Field>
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
