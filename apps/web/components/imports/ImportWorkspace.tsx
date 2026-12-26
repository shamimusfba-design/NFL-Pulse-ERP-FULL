'use client';
import { ClipboardList, FileSpreadsheet, Upload } from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Batch, BatchList, fieldName, ImportRow, problemOf, restOf, rowState, RowState, shipOf, Summary } from '../../lib/imports';
import { Facts, Field, Kpis, LoadError, Num, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Alert, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import './imports.css';

const BATCH: StatusMap = { STAGED: ['Not saved', 'amber'], COMMITTED: ['Saved', 'green'], ROLLED_BACK: ['Taken back', null], FAILED: ['Failed', 'red'] };
const ROW: StatusMap = { NEW: ['New job', 'green'], CHANGE: ['Update', 'blue'], PROBLEM: ['Left out', 'red'] };
const plural = (n: number, one: string) => `${fmtNum(n)} ${one}${n === 1 ? '' : 's'}`;

export default function ImportWorkspace() { return <Shell title="Excel Import"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const [batch, setBatch] = useState<string | null>(null);
  return batch ? <Review key={batch} id={batch} onClose={() => setBatch(null)} /> : <Start onOpen={setBatch} />;
}

function Start({ onOpen }: { onOpen: (id: string) => void }) {
  const { show } = useToast(), { data, ready, error, load } = useLists({ d: '/imports/batches' }), input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [over, setOver] = useState(false), [problem, setProblem] = useState(''), [open, setOpen] = useState<Batch | null>(null);
  const d: BatchList | undefined = data.d;
  const columns = useMemo<GridColumn<Batch>[]>(() => [
    { key: 'date', header: 'Date', width: 95, value: (r) => fmtDate(r.createdAt) }, { key: 'label', header: 'Report', width: 190, value: (r) => r.label }, { key: 'file', header: 'File', width: 320, value: (r) => r.file }, { key: 'status', header: 'Status', width: 110, value: (r) => statusText(BATCH, r.status), render: (r) => <Status map={BATCH} value={r.status} /> },
    { key: 'valid', header: 'Rows', width: 90, numeric: true, value: (r) => r.valid }, { key: 'errors', header: 'Left out', width: 90, numeric: true, value: (r) => r.errors, render: (r) => <span style={{ color: r.errors ? 'var(--nos-balance)' : undefined }}>{fmtNum(r.errors)}</span> }, { key: 'by', header: 'By', width: 150, value: (r) => r.by || '' },
  ], []);
  const read = async (file?: File) => { if (!file || busy) return; setBusy(true); setProblem(''); try { const body = new FormData(); body.append('file', file); onOpen((await api('/imports/preview', { method: 'POST', body })).batchId); } catch (e: any) { setProblem(e.message); setBusy(false); } finally { if (input.current) input.current.value = ''; } };
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={6} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      {d.types.length > 0 && <div className={`im-drop ${over ? 'is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
        <FileSpreadsheet size={30} aria-hidden /><div><b>{busy ? 'Reading the file' : 'Drop the Excel here'}</b><small>{d.types.join(' · ')}</small></div>
        <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} aria-hidden /> Choose file</Button><input ref={input} type="file" hidden accept=".xlsx,.xls,.xlsm" aria-label="Excel file" onChange={(e) => void read(e.target.files?.[0])} />
      </div>}
      <Tools><Link className="nos-btn" href="/modules/trims?tab=JOBS&import=1"><ClipboardList size={16} aria-hidden /> Merchandising checklist (BOM)</Link></Tools>
      {problem && <Alert tone="danger">{problem}</Alert>}
      <DataGrid storageKey="imports" exportName="excel-imports" rows={d.rows} columns={columns} rowKey={(r) => r.id} onRowClick={(r) => (r.status === 'STAGED' ? onOpen(r.id) : setOpen(r))} emptyText="No imports yet" />
      {open && <BatchPanel batch={open} onClose={() => setOpen(null)} onRows={() => onOpen(open.id)} onDone={(t) => { show(t); setOpen(null); load(); }} />}
    </div>
  );
}

function BatchPanel({ batch: b, onClose, onRows, onDone }: { batch: Batch; onClose: () => void; onRows: () => void; onDone: (t: string) => void }) {
  const [sure, setSure] = useState(false), can = b.status === 'COMMITTED' && b.mine;
  return (
    <SidePanel title={b.label} onClose={onClose} tone="danger" saveLabel="Take back" disabled={!sure} onSave={can ? async () => { const r = await post(`/imports/${b.id}/rollback`); onDone(`${plural(r.back, 'job')} put back${r.kept.length ? `, ${r.kept.length} kept` : ''}`); } : undefined} extra={<Button type="button" onClick={onRows}>Rows</Button>}>
      <div className="fl-job fl-wide"><span><b>{b.file}</b><br />{plural(b.valid, 'row')}{b.errors ? `, ${fmtNum(b.errors)} left out` : ''}</span><Status map={BATCH} value={b.status} /></div>
      <Facts rows={[['Saved', [fmtDate(b.savedAt), b.by].filter(Boolean).join(', ')], ['Taken back', [fmtDate(b.backAt), b.backBy].filter(Boolean).join(', ')]]} />
      {b.kept.length > 0 && <div className="fl-wide"><Alert tone="info">{`Kept, because work was done on them: ${b.kept.slice(0, 30).join(', ')}${b.kept.length > 30 ? ` and ${b.kept.length - 30} more` : ''}`}</Alert></div>}
      {can && <><div className="fl-wide"><Alert tone="info">Jobs that were changed or worked on after this import stay as they are</Alert></div><label className="fl-wide im-check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />Take this import back</label></>}
    </SidePanel>
  );
}

/** What is in the file and what it will do. Nothing is in the orders until it is saved. */
function Review({ id, onClose }: { id: string; onClose: () => void }) {
  const { show } = useToast(), [s, setS] = useState<Summary | null>(null), [rows, setRows] = useState<ImportRow[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [tab, setTab] = useState<'ALL' | RowState>('ALL'), [open, setOpen] = useState<ImportRow | null>(null);
  const load = useCallback(async () => {
    try { const first = await Promise.all([api(`/imports/${id}/summary`), api(`/imports/${id}/rows?take=5000`)]), list: ImportRow[] = first[1].rows; while (list.length < first[1].total) { const next = (await api(`/imports/${id}/rows?take=5000&skip=${list.length}`)).rows; if (!next.length) break; list.push(...next); } setS(first[0]); setRows(list); setError(''); } catch (e: any) { setError(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const there = useMemo(() => new Set(s?.there || []), [s]), staged = s?.status === 'STAGED';
  const shown = useMemo(() => (rows || []).filter((r) => tab === 'ALL' || rowState(r, there) === tab), [rows, tab, there]);
  const columns = useMemo<GridColumn<ImportRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r: ImportRow) => r.buyer || '' }, { key: 'job', header: 'Job', width: 110, value: (r: ImportRow) => r.jobNo || '' }, { key: 'style', header: 'Style', width: 140, value: (r: ImportRow) => r.styleNo || '' }, { key: 'item', header: 'Item', width: 200, value: (r: ImportRow) => r.itemDescription || r.item || '' }, { key: 'qty', header: 'Order', width: 100, numeric: true, value: (r: ImportRow) => r.orderQty },
    { key: 'state', header: 'Will be', width: 110, value: (r: ImportRow) => statusText(ROW, rowState(r, there)), render: (r: ImportRow) => <span title={problemOf(r)}><Status map={ROW} value={rowState(r, there)} /></span> }, { key: 'ship', header: 'Ship date', width: 95, value: (r: ImportRow) => fmtDate(shipOf(r)) }, { key: 'sew', header: 'Sewing start', width: 110, value: (r: ImportRow) => fmtDate(r.sewingStartDate) }, { key: 'line', header: 'Line', width: 90, value: (r: ImportRow) => r.line || '' },
    { key: 'smv', header: 'SMV', width: 75, numeric: true, value: (r: ImportRow) => r.smv }, { key: 'mc', header: 'Machines', width: 95, numeric: true, value: (r: ImportRow) => r.machineQty }, { key: 'mr', header: 'Merchandiser', width: 140, value: (r: ImportRow) => r.merchandiser || '' }, { key: 'row', header: 'Excel row', width: 95, numeric: true, value: (r: ImportRow) => r.rowNumber },
  ].filter((c) => staged || c.key !== 'state'), [there, staged]);
  const run = async (work: () => Promise<string>) => { setBusy(true); setError(''); try { show(await work()); onClose(); } catch (e: any) { setError(e.message); setBusy(false); } };
  if (!s || !rows) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const count = (t: RowState) => rows.filter((r) => rowState(r, there) === t).length;
  return (
    <div className="fl-page">
      <Tools>
        <Button onClick={onClose}>Back</Button><b className="im-file">{s.label} · {s.file}</b><span className="spacer" />
        {staged && s.mine && <><Button disabled={busy} onClick={() => run(async () => { await post(`/imports/${id}/discard`); return 'File thrown away'; })}>Throw away</Button><Button variant="primary" disabled={busy || !s.valid} onClick={() => run(async () => `${plural((await post(`/imports/${id}/commit`)).jobs, 'style')} saved`)}>{busy ? 'Saving' : 'Save to ERP'}</Button></>}
      </Tools>
      {error && <Alert tone="danger">{error}</Alert>}
      {staged && <Kpis items={[{ label: 'Jobs in the file', value: s.jobs, tone: 'blue' }, { label: 'New jobs', value: s.newJobs || 0, tone: 'green' }, { label: 'Jobs to update', value: s.changedJobs || 0, tone: 'amber' }, { label: 'Rows left out', value: s.errors, tone: s.errors ? 'red' : 'green' }]} />}
      {staged && <Tools><Tabs value={tab} onChange={setTab} items={[['ALL', 'All rows', rows.length], ['NEW', 'New', count('NEW')], ['CHANGE', 'Updates', count('CHANGE')], ['PROBLEM', 'Left out', count('PROBLEM')]]} /></Tools>}
      <DataGrid storageKey="import-rows" exportName="import-rows" rows={shown} columns={columns} rowKey={(r) => r.id} onRowClick={setOpen} emptyText="No rows" />
      {open && <RowPanel batch={id} row={open} edit={staged && s.mine} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); load(); }} />}
    </div>
  );
}

function RowPanel({ batch, row, edit, onClose, onDone }: { batch: string; row: ImportRow; edit: boolean; onClose: () => void; onDone: (t: string) => void }) {
  const start = { buyer: row.buyer || '', jobNo: row.jobNo || '', styleNo: row.styleNo || '', orderQty: String(row.orderQty ?? ''), itemDescription: row.itemDescription || row.item || '', line: row.line || '' };
  const [f, setF] = useState(start), [all, setAll] = useState<Record<string, unknown> | null>(null), [error, setError] = useState(''), path = `/imports/${batch}/rows/${row.id}`, set = (k: keyof typeof start) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { api(path).then((r) => setAll(r.normalizedData || {})).catch((e) => setError(e.message)); }, [path]);
  const changed = (Object.keys(start) as (keyof typeof start)[]).filter((k) => f[k] !== start[k]), out = row.status === 'ERROR';
  const send = async (skip: boolean) => { await post(path, { skip, patch: Object.fromEntries(changed.map((k) => [k, k === 'orderQty' ? Number(f[k]) || 0 : f[k].trim()])) }, 'PATCH'); onDone(skip ? 'Row left out' : 'Row saved'); };
  const field = (k: keyof typeof start, label: string, wide?: boolean) => <Field label={label} wide={wide}>{k === 'orderQty' ? <Num step={1} disabled={!edit} value={f[k]} onText={set(k)} /> : <Text maxLength={200} disabled={!edit} value={f[k]} onText={set(k)} />}</Field>;
  return (
    <SidePanel title={`Excel row ${row.rowNumber}`} onClose={onClose} saveLabel={out ? 'Save and use' : 'Save'} disabled={(!changed.length && !out) || !f.jobNo.trim()} onSave={edit ? () => send(false) : undefined} extra={edit && !out && <Button type="button" onClick={() => send(true).catch((e) => setError(e.message))}>Leave out</Button>}>
      {out && <div className="fl-wide"><Alert tone="danger">{problemOf(row)}</Alert></div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {field('buyer', 'Buyer')}{field('jobNo', 'Job')}{field('styleNo', 'Style')}{field('orderQty', 'Order pcs')}{field('itemDescription', 'Item', true)}{field('line', 'Line')}
      {all && <Facts rows={restOf(all).map(([k, v]) => [fieldName(k), /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? fmtDate(String(v)) : typeof v === 'number' ? v.toLocaleString('en-US') : String(v)])} />}
    </SidePanel>
  );
}
