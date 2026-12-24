'use client';
import React, { useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import '../management/management.css';
import { AMBER, BLUE, Chart, GREEN, RED, sumBy } from '../reports/charts';
import Shell from '../Shell';
import { Alert, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { CATEGORY, DELIVERY, PLACES, ScheduleRow, sheetName, sheetRows, STAGES } from './schedule';

const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], monthName = (m: string) => `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export default function ScheduleWorkspace() { return <Shell title="Sample Schedule"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ d: '/merch/sample-schedule' });
  const [other, setOther] = useState<any>(null), [cat, setCat] = useState(''), [state, setState] = useState(''), [open, setOpen] = useState<ScheduleRow | null>(null), [importing, setImporting] = useState(false), [fail, setFail] = useState('');
  const d = other || data.d;
  const pick = async (month: string) => { try { setOther(await api(`/merch/sample-schedule?month=${month}`)); setFail(''); } catch (e: any) { setFail(e.message); } };
  const refresh = async (month?: string) => { if (month || other) await pick(month || other.month); else await load(); };
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const all: ScheduleRow[] = d.rows, scope = cat ? all.filter((r) => r.category === cat) : all, rows = state ? scope.filter((r) => r.delivery === state) : scope, sum = (f: (r: ScheduleRow) => number, l = scope) => l.reduce((a, r) => a + f(r), 0), of = (s: string) => scope.filter((r) => r.delivery === s), left = (r: ScheduleRow) => r.qty - r.deliveredQty, live = scope.filter((r) => r.delivery !== 'CANCELLED');
  const date = (key: keyof ScheduleRow, header: string, width = 95): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => fmtDate(r[key] as string) }), text = (key: keyof ScheduleRow, header: string, width: number): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => (r[key] as string) || '' });
  const columns: GridColumn<ScheduleRow>[] = [
    text('styleNo', 'Style', 130), text('buyer', 'Buyer', 125), { key: 'types', header: 'Type', width: 110, value: (r) => r.types.join(' + ') }, text('color', 'Colour', 160), text('merchandiser', 'Merchandiser', 120), { key: 'qty', header: 'Qty', width: 75, numeric: true, total: true, value: (r) => r.qty },
    text('stage', 'Status', 130), { key: 'delivery', header: 'Delivery', width: 125, value: (r) => statusText(DELIVERY, r.delivery), render: (r) => <Status map={DELIVERY} value={r.delivery} /> }, date('dueOn', 'Due'), { key: 'sewnQty', header: 'Sewn', width: 75, numeric: true, total: true, value: (r) => r.sewnQty }, { key: 'deliveredQty', header: 'Delivered', width: 100, numeric: true, total: true, value: (r) => r.deliveredQty }, date('deliveredOn', 'Delivered on', 115),
    text('delayReason', 'Reason', 130), text('finish', 'Print / emb', 100), text('place', 'Place', 110), text('coll', 'Coll', 70), date('receivedOn', 'Order sheet', 105), date('dyeClose', 'Dyeing end', 105), date('sewStart', 'Sewing start', 110), date('sewClose', 'Sewing end', 105),
  ];
  return (
    <div className="fl-page">
      <LoadError error={error || fail} retry={() => refresh()} />
      <Tools>{d.months.length > 0 && <Pick aria-label="Month" value={d.month} onText={pick} options={d.months.map((m: any) => [m.month, monthName(m.month)])} style={{ width: 130 }} />}<Tabs value={cat} onChange={setCat} items={[['', 'All', all.length], ...Object.entries(CATEGORY).map(([k, v]) => [k, v, all.filter((r) => r.category === k).length] as [string, string, number])]} /><span className="spacer" />{d.can && <Button onClick={() => setImporting(true)}>Import Excel</Button>}</Tools>
      <Kpis items={[{ label: 'Samples', value: sum((r) => r.qty, live), unit: `pcs · ${fmtNum(live.length)} lines`, tone: 'blue' }, { label: 'Delivered', value: sum((r) => r.deliveredQty), unit: 'pcs', tone: 'green' }, { label: 'Late', value: sum(left, of('LATE')), unit: `pcs · ${fmtNum(of('LATE').length)} lines`, tone: 'red' }, { label: 'Pending', value: sum(left, [...of('PENDING'), ...of('PARTLY')]), unit: 'pcs', tone: 'amber' }, { label: 'Fabric due', value: scope.filter((r) => r.stage === 'Fabric due' && r.delivery !== 'DELIVERED').length, unit: 'lines', tone: 'red' }]} />
      {live.length > 0 && <div className="mg-two"><Chart title="By buyer (pcs)" stack data={sumBy(live, (r) => r.buyer, { qty: (r) => r.qty, done: (r) => r.deliveredQty, left }, 9)} series={[['done', 'Delivered', GREEN], ['left', 'Left', RED]]} /><Chart title="Not delivered, by status (lines)" data={sumBy(live.filter((r) => left(r) > 0), (r) => r.stage, { lines: () => 1 }, 9)} series={[['lines', 'Lines', AMBER]]} /></div>}
      <DataGrid storageKey="sample-schedule" exportName={`sample-schedule-${d.month || ''}`} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={1} emptyText="No schedule for this month" onRowClick={setOpen} toolbarLeft={<Tabs value={state} onChange={setState} items={[['', 'All'], ...Object.entries(DELIVERY).map(([k, v]) => [k, v[0], of(k).length] as [string, string, number])]} />} />
      {open && <LinePanel key={open.id} row={open} can={d.can} onClose={() => setOpen(null)} onSaved={() => { show('Sample saved'); setOpen(null); refresh(); }} />}
      {importing && <ImportSchedule onClose={() => setImporting(false)} onSaved={(t, month) => { show(t); setImporting(false); refresh(month); }} />}
    </div>
  );
}

function LinePanel({ row, can, onClose, onSaved }: { row: ScheduleRow; can: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ stage: row.stage, dueOn: row.dueOn || '', sewnQty: String(row.sewnQty), sewnOn: row.sewnOn || '', deliveredQty: String(row.deliveredQty), deliveredOn: row.deliveredOn || '', delayReason: row.delayReason || '', place: row.place || PLACES[0], note: row.note || '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v }), props = { disabled: !can };
  return (
    <SidePanel title={`${row.styleNo} · ${row.types.join(' + ')}`} onClose={onClose} onSave={can ? async () => { await post(`/merch/sample-schedule/${row.id}`, { ...f, sewnQty: N(f.sewnQty), deliveredQty: N(f.deliveredQty) }, 'PATCH'); onSaved(); } : undefined}>
      <Facts rows={[['Buyer', row.buyer], ['Merchandiser', row.merchandiser], ['Colour', row.color], ['Quantity', `${fmtNum(row.qty)} pcs`], ['Order sheet', fmtDate(row.receivedOn)], ['Dyeing end', fmtDate(row.dyeClose)], ['Sewing', [fmtDate(row.sewStart), fmtDate(row.sewClose)].filter(Boolean).join(' to ')], ['Changed by', row.editedAt ? row.updatedByName : '']]} />
      <Field label="Status"><Pick value={f.stage} {...props} onText={set('stage')} options={STAGES} /></Field><Field label="Due"><Text type="date" value={f.dueOn} {...props} onText={set('dueOn')} /></Field>
      <Field label="Sewn, pcs"><Num step={1} max={row.qty} value={f.sewnQty} {...props} onText={set('sewnQty')} /></Field><Field label="Sewn on"><Text type="date" value={f.sewnOn} {...props} onText={set('sewnOn')} /></Field>
      <Field label="Delivered, pcs"><Num step={1} max={row.qty} value={f.deliveredQty} {...props} onText={set('deliveredQty')} /></Field><Field label="Delivered on"><Text type="date" value={f.deliveredOn} {...props} onText={set('deliveredOn')} /></Field>
      <Field label="Place"><Pick value={f.place} {...props} onText={set('place')} options={PLACES} /></Field><Field label="Delay reason"><Text maxLength={80} value={f.delayReason} {...props} onText={set('delayReason')} /></Field>
      <Field label="Note" wide><Text maxLength={300} value={f.note} {...props} onText={set('note')} /></Field>
    </SidePanel>
  );
}

/** Reads the month sheets of the schedule workbook; one month is saved at a time. */
function ImportSchedule({ onClose, onSaved }: { onClose: () => void; onSaved: (t: string, month: string) => void }) {
  const [months, setMonths] = useState<Record<string, any[]>>({}), [month, setMonth] = useState(''), [check, setCheck] = useState<any>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const test = async (m: string, all: Record<string, any[]>) => { setMonth(m); setCheck(null); setCheck(await post('/merch/sample-schedule/import', { month: m, rows: all[m], dryRun: true })); };
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); } };
  const read = (file?: File) => file && run(async () => {
    setCheck(null); setMonths({});
    const XLSX = await import('xlsx'), book = XLSX.read(await file.arrayBuffer(), { cellDates: true }), found: Record<string, any[]> = {};
    for (const name of book.SheetNames) { const s = sheetName(name); if (!s) continue; const rows = sheetRows(XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true }) as unknown[][], s.category, s.month); if (rows.length) found[s.month] = [...(found[s.month] || []), ...rows]; }
    const list = Object.keys(found).sort(); if (!list.length) throw new Error('No month sheet found. The sheets are named like "SMS October-26", "PPS October-26" and "Others October-26"');
    setMonths(found); await test(list[list.length - 1], found);
  });
  return (
    <SidePanel title="Import sample schedule" onClose={onClose} saveLabel="Import" disabled={busy || !check || check.errors.length > 0} onSave={async () => { const r = await post('/merch/sample-schedule/import', { month, rows: months[month] }); onSaved(`${fmtNum(r.added)} added, ${fmtNum(r.updated)} updated`, month); }}>
      <Field label="Schedule workbook" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => read(e.target.files?.[0])} /></Field>
      {Object.keys(months).length > 0 && <Field label="Month" wide><Pick value={month} onText={(m) => run(() => test(m, months))} options={Object.keys(months).sort().map((m) => [m, `${monthName(m)}, ${fmtNum(months[m].length)} lines`])} /></Field>}
      {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {check && <Facts rows={[['New lines', fmtNum(check.added)], ['Updated', fmtNum(check.updated)], ['Changed in the ERP, kept', fmtNum(check.kept)], ['Errors', check.errors.length]]} />}
      {check?.errors.slice(0, 40).map((x: string) => <div key={x} className="fl-wide" style={{ fontSize: 13, color: 'var(--nos-balance)' }}>{x}</div>)}
    </SidePanel>
  );
}
