'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { balance, BankOperation, Bulletin, findOperations, isMachine, Operation, showPct } from '../../lib/ie';
import { choices, filterQuality, isFiltered, isWeek, NO_FILTER, QualityFilter, weekEnd, startFilter } from '../../lib/quality';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Button, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import '../quality/quality.css';
import './ie.css';

type Tab = 'open' | 'released' | 'all' | 'machines';
const STATUS: StatusMap = { MISSING: ['No SMV', 'red'], DRAFT: ['Not confirmed', 'amber'], RELEASED: ['Released', 'green'] }, STEP: StatusMap = { DONE: ['Done', 'green'], SENT: ['Sent', 'blue'], READY: ['To do', 'amber'], REVIEW: ['Again', 'amber'], WAIT: ['Waiting', null] };
const STEPS: [string, string][] = [['CAD', 'CAD'], ['FILE_HANDOVER', 'File'], ['SIZE_SET', 'Size set'], ['PP_MEETING', 'PP meeting']];
const int = (v: string) => Math.max(0, Math.round(N(v)));

export default function BulletinWorkspace() { return <Shell title="IE Bulletin"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast();
  const [rows, setRows] = useState<Bulletin[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('open'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<Bulletin | null>(null), [excel, setExcel] = useState(false), [ie, setIe] = useState(false);
  const load = useCallback(async () => { try { const r = await api('/ie-bulletins'); if (!Array.isArray(r)) throw new Error('The ERP server is not connected'); setRows(r); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); api('/auth/me').then((u) => setIe((u?.user?.roles || []).some((r: string) => ['ADMIN', 'IE'].includes(r)))).catch(() => {}); }, [load]);
  useEffect(() => { const q = new URLSearchParams(window.location.search).get('job'); if (q) { setFilter((f) => ({ ...f, q })); setTab('all'); } }, []);
  const all = useMemo(() => (rows || []).map((r) => ({ ...r, lineId: r.line, lineName: r.line })), [rows]), found = useMemo(() => filterQuality(all, filter), [all, filter]), count = (s: Bulletin['status']) => found.filter((r) => r.status === s).length;
  const shown = tab === 'open' ? found.filter((r) => r.status !== 'RELEASED') : tab === 'released' ? found.filter((r) => r.status === 'RELEASED') : found;
  const soon = new Date(Date.parse(todayDhaka()) + 14 * 86400_000).toISOString().slice(0, 10), urgent = found.filter((r) => r.status !== 'RELEASED' && r.start && r.start <= soon && r.start >= todayDhaka(-30)).length;
  const select = (key: 'week' | 'mr' | 'buyer' | 'line', label: string, none: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{none}</option>{choices(all, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const done = (text: string) => { toast(text); setOpen(null); setExcel(false); load(); };
  const columns: GridColumn<Bulletin>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'status', header: 'Bulletin', width: 135, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 150, value: (r) => r.item || '' },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line || '' }, { key: 'start', header: 'Sewing from', width: 105, value: (r) => (r.start ? fmtDate(r.start) : '') }, { key: 'wait', header: 'Waiting days', width: 110, numeric: true, value: (r) => r.wait ?? '' },
    { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => r.smv ?? '' }, { key: 'manpower', header: 'People', width: 85, numeric: true, value: (r) => r.manpower ?? '' }, { key: 'machineQty', header: 'Machines', width: 95, numeric: true, value: (r) => r.machineQty ?? '' }, { key: 'eff', header: 'Eff %', width: 75, numeric: true, value: (r) => r.efficiency ?? '' }, { key: 'dailyTarget', header: 'Day target', width: 105, numeric: true, value: (r) => r.dailyTarget ?? '' },
    ...STEPS.map(([k, header]): GridColumn<Bulletin> => ({ key: k, header, width: 100, value: (r) => statusText(STEP, r.steps?.[k]), render: (r) => <Status map={STEP} value={r.steps?.[k]} /> })),
    { key: 'revision', header: 'Revision', width: 90, numeric: true, value: (r) => r.revision ?? '' }, { key: 'released', header: 'Released', width: 95, value: (r) => (r.releasedAt ? fmtDate(r.releasedAt) : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'by', header: 'By', width: 120, hiddenByDefault: true, value: (r) => r.by || '' }, { key: 'file', header: 'File', width: 160, hiddenByDefault: true, value: (r) => r.file || '' },
  ];
  return (
    <div className="fl-page">
      <Tools>{ie && <Button onClick={() => setExcel(true)}>Excel</Button>}<span className="spacer" /><Tabs<Tab> value={tab} onChange={setTab} items={[['open', 'To release', rows ? count('MISSING') + count('DRAFT') : 0], ['released', 'Released'], ['all', 'All'], ['machines', 'Machines needed']]} /></Tools>
      {tab === 'machines' ? <Machines /> : <>
        <div className="qc-filter">
          <Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />
          {select('week', 'Shipment week', 'All shipment weeks', (w) => (isWeek(w) ? `${fmtDate(w)} to ${fmtDate(weekEnd(w))}` : 'No shipment date'))}{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('line', 'Line', 'All lines')}
          {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
        </div>
        <LoadError error={error} retry={load} />
        {!rows ? !error && <SkeletonTable rows={8} /> : <>
          <Kpis items={[{ label: 'No SMV', value: count('MISSING'), unit: 'jobs', tone: 'red' }, { label: 'SMV not confirmed', value: count('DRAFT'), unit: 'jobs', tone: 'amber' }, { label: 'Sewing within 14 days, not released', value: urgent, unit: 'jobs', tone: urgent ? 'red' : 'green' }, { label: 'Released', value: count('RELEASED'), unit: 'jobs', tone: 'green' }]} />
          <DataGrid storageKey="ie-bulletins" exportName="ie-bulletins" rows={shown} columns={columns} rowKey={(r) => r.styleId} emptyText="No job found" onRowClick={setOpen} />
        </>}
      </>}
      {open && <BulletinPanel key={open.styleId} row={open} canWrite={ie} onClose={() => setOpen(null)} onDone={done} />}
      {excel && <ExcelPanel onClose={() => setExcel(false)} onDone={done} />}
    </div>
  );
}

type OpDraft = { code: string; operation: string; machineType: string; smv: string; manpower: string; note: string };
const EMPTY: OpDraft = { code: '', operation: '', machineType: '', smv: '', manpower: '', note: '' };
/** SMV, people, machines and operations of one job. The operations fill the SMV and the machines; both can still be typed. */
function BulletinPanel({ row, canWrite, onClose, onDone }: { row: Bulletin; canWrite: boolean; onClose: () => void; onDone: (text: string) => void }) {
  const s = (v: number | null) => (v ? String(v) : '');
  const [f, setF] = useState({ smv: s(row.smv), operator: s(row.operator || row.manpower), helper: s(row.helper), finishing: s(row.finishing), efficiency: s(row.efficiency) || '60', hours: s(row.hours) || '8', machineQty: s(row.machineQty), dailyTarget: '', remarks: row.remarks || '' }), [sample, setSample] = useState(row.sampleCollected), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [ops, setOps] = useState<OpDraft[]>([...row.operations.map((o) => ({ code: o.code || '', note: o.note || '', operation: o.operation, machineType: o.machineType || '', smv: String(o.smv || ''), manpower: String(o.manpower || '') })), EMPTY]), [machines, setMachines] = useState([...row.machines.map((m) => ({ machineType: m.machineType, qty: String(m.qty) })), { machineType: '', qty: '' }]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const list: Operation[] = ops.filter((o) => o.operation.trim()).map((o) => ({ operation: o.operation, machineType: o.machineType, smv: N(o.smv), manpower: N(o.manpower), code: o.code || undefined, note: o.note || undefined })), b = balance(list), people = int(f.operator) + int(f.helper) + int(f.finishing);
  const perHour = N(f.smv) && people && N(f.efficiency) ? Math.floor((people * 60 * N(f.efficiency)) / 100 / N(f.smv) + 1e-9) : 0, target = Math.floor(perHour * N(f.hours));
  const [bank, setBank] = useState<BankOperation[]>([]); useEffect(() => { if (canWrite) api('/ie-smv-bank').then((r) => Array.isArray(r) && setBank(r)).catch(() => {}); }, [canWrite]);
  const total = (l: OpDraft[]) => set('smv')(String(Math.round(l.reduce((a, o) => a + N(o.smv), 0) * 1000) / 1000));
  const known = (o: BankOperation) => ({ code: o.code, operation: o.operation, machineType: o.part === 'HAND' ? 'Manual' : o.machineType, smv: String(o.smv), note: o.estimated ? 'Estimated' : '' });
  const addOp = (o: BankOperation) => { const next = [...ops.slice(0, -1), { ...EMPTY, ...known(o) }, EMPTY]; setOps(next); total(next); };
  const typeCode = (i: number) => (v: string) => { const o = ops[i], hit = !o.operation.trim() && bank.find((x) => x.code === v.trim().toUpperCase()); const next = ops.map((x, n) => (n === i ? { ...x, code: v, ...(hit ? known(hit) : {}) } : x)); if (next[next.length - 1].operation) next.push(EMPTY); setOps(next); if (hit) total(next); };
  const changeOp = (i: number, k: keyof OpDraft) => (v: string) => {
    const next = ops.map((o, n) => (n === i ? { ...o, [k]: v } : o)); if (next[next.length - 1].operation) next.push(EMPTY); setOps(next);
    if (k === 'smv') total(next);
  };
  const fromOps = () => {
    const m = new Map<string, number>(); for (const o of list) { const t = o.machineType.trim(); if (isMachine(t)) m.set(t, (m.get(t) || 0) + Math.max(1, Math.ceil(o.manpower))); }
    setMachines([...[...m].map(([machineType, qty]) => ({ machineType, qty: String(qty) })), { machineType: '', qty: '' }]); set('machineQty')(String([...m.values()].reduce((a, q) => a + q, 0)));
  };
  const changeMachine = (i: number, k: 'machineType' | 'qty') => (v: string) => { const next = machines.map((m, n) => (n === i ? { ...m, [k]: v } : m)); if (next[next.length - 1].machineType) next.push({ machineType: '', qty: '' }); setMachines(next); if (k === 'qty') set('machineQty')(String(next.reduce((a, m) => a + int(m.qty), 0))); };
  async function send(release: boolean) {
    const r = await post(`/ie-bulletins/${row.styleId}`, { smv: N(f.smv), operator: int(f.operator), helper: int(f.helper), finishingManpower: int(f.finishing), efficiency: N(f.efficiency), hours: N(f.hours), machineQty: int(f.machineQty), machines: machines.filter((m) => m.machineType.trim() && int(m.qty)).map((m) => ({ machineType: m.machineType.trim(), qty: int(m.qty) })), operations: list, dailyTarget: int(f.dailyTarget) || undefined, sampleCollected: sample, remarks: f.remarks || undefined, release }, 'PUT');
    onDone(release ? `Bulletin released, revision ${r.revision}` : 'Draft saved');
  }
  const draft = async () => { setBusy(true); setError(''); try { await send(false); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }, ready = N(f.smv) > 0 && int(f.operator) > 0 && int(f.machineQty) > 0;
  return (
    <SidePanel title={`Bulletin · ${displayJobNo(row.jobNo, row.buyer)}`} onClose={onClose} saveLabel={row.status === 'RELEASED' ? `Release revision ${(row.revision || 1) + 1}` : 'Release'} disabled={!ready} onSave={canWrite ? () => send(true) : undefined} extra={canWrite && row.status !== 'RELEASED' && <Button type="button" disabled={!ready || busy} onClick={draft}>Save draft</Button>}>
      <Facts rows={[['Style', row.styleNo], ['Item', row.item], ['Buyer', row.buyer], ['Order', `${fmtNum(row.orderQty)} pcs`], ['Ship date', row.ccd && fmtDate(row.ccd)], ['Line', row.line && `${row.line}${row.start ? ` from ${fmtDate(row.start)}` : ''}`], ['Released', row.releasedAt && `${fmtDate(row.releasedAt)}, revision ${row.revision}${row.by ? `, ${row.by}` : ''}`]]} />
      {row.image && <img className="fl-wide ie-photo" src={row.image} alt={`Item of job ${row.jobNo}`} />}
      <fieldset disabled={!canWrite} style={{ display: 'contents' }}>
        <div className="fl-f fl-wide">Operations<div className="ie-rows is-ops"><div className="is-head"><span>Code</span><span>Operation</span><span>Machine</span><span>SMV</span><span>People</span><span>Pcs/hour</span><span>Remarks</span></div>{ops.map((o, i) => <div key={i}><Text aria-label={`Code of operation ${i + 1}`} maxLength={20} placeholder={i === ops.length - 1 ? 'Code' : ''} value={o.code} onText={typeCode(i)} /><Text aria-label={`Operation ${i + 1}`} maxLength={120} placeholder={i === ops.length - 1 ? 'Add operation' : ''} value={o.operation} onText={changeOp(i, 'operation')} /><Text aria-label={`Machine of operation ${i + 1}`} maxLength={60} value={o.machineType} onText={changeOp(i, 'machineType')} /><Num aria-label={`SMV of operation ${i + 1}`} required={Boolean(o.operation)} min={0.001} value={o.smv} onText={changeOp(i, 'smv')} /><Num aria-label={`People of operation ${i + 1}`} value={o.manpower} onText={changeOp(i, 'manpower')} /><span className="ie-hour">{N(o.smv) ? Math.floor(60 / N(o.smv) + 1e-9) : ''}</span><Text aria-label={`Remarks of operation ${i + 1}`} maxLength={120} value={o.note} onText={changeOp(i, 'note')} /><Button type="button" size="sm" variant="quiet" aria-label={`Remove operation ${i + 1}`} disabled={i === ops.length - 1} onClick={() => { const next = ops.filter((_, n) => n !== i); setOps(next); if (next.length > 1) total(next); }}>✕</Button></div>)}</div>{canWrite && bank.length > 0 && <BankSearch bank={bank} onPick={addOp} />}</div>
        {b.slow && <div className="fl-job fl-wide"><span>Slowest: <b>{b.slow.operation}</b>, {b.perHour} pcs/hour</span><b>{b.balance === null ? '' : `Balance ${showPct(b.balance)}`}</b></div>}
        <Field label="SMV"><Num required min={0.01} value={f.smv} onText={set('smv')} /></Field><Field label="Efficiency %"><Num required min={1} max={150} value={f.efficiency} onText={set('efficiency')} /></Field>
        <Field label="Operators"><Num required step={1} min={1} value={f.operator} onText={set('operator')} /></Field><Field label="Helpers"><Num step={1} value={f.helper} onText={set('helper')} /></Field>
        <Field label="Finishing"><Num step={1} value={f.finishing} onText={set('finishing')} /></Field><Field label="Hours a day"><Num required min={1} max={16} step={0.5} value={f.hours} onText={set('hours')} /></Field>
        <div className="fl-job fl-wide"><span>{people} people · {fmtNum(perHour)} pcs/hour</span><b>{fmtNum(int(f.dailyTarget) || target)} pcs/day</b></div>
        <Field label="Machines"><Num required step={1} min={1} value={f.machineQty} onText={set('machineQty')} /></Field><Field label="Other day target"><Num step={1} placeholder={String(target)} value={f.dailyTarget} onText={set('dailyTarget')} /></Field>
        <div className="fl-f fl-wide">Machine types<div className="ie-rows is-machines">{machines.map((m, i) => <div key={i}><Text aria-label={`Machine type ${i + 1}`} maxLength={60} placeholder={i === machines.length - 1 ? 'Add machine' : ''} value={m.machineType} onText={changeMachine(i, 'machineType')} /><Num aria-label={`Quantity of machine ${i + 1}`} step={1} value={m.qty} onText={changeMachine(i, 'qty')} /><Button type="button" size="sm" variant="quiet" aria-label={`Remove machine ${i + 1}`} disabled={i === machines.length - 1} onClick={() => setMachines((l) => l.filter((_, n) => n !== i))}>✕</Button></div>)}{list.some((o) => isMachine(o.machineType)) && <Button type="button" size="sm" onClick={fromOps}>Take from operations</Button>}</div></div>
        <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} />Physical sample collected</label>
        <Field label="Remarks" wide><Text maxLength={500} value={f.remarks} onText={set('remarks')} /></Field>
      </fieldset>
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    </SidePanel>
  );
}

/** Finds an operation of the SMV data bank by code or by words and adds it to the bulletin. */
function BankSearch({ bank, onPick }: { bank: BankOperation[]; onPick: (o: BankOperation) => void }) {
  const [q, setQ] = useState(''), found = findOperations(bank, q);
  return <div className="ie-bank"><Text aria-label="Add from SMV data bank" placeholder="Add from SMV data bank: code or name" value={q} onText={setQ} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) { onPick(found[0]); setQ(''); } } }} />
    {q.trim() && (found.length ? found.map((o) => <button key={o.id} type="button" onClick={() => { onPick(o); setQ(''); }}><b>{o.code}</b><span>{o.operation}<small>{[o.machineType, o.fabric, o.item, o.stitchLength].filter(Boolean).join(' · ')}</small></span><b>{o.smv}</b></button>) : <span className="ie-none">No operation found</span>)}</div>;
}

/** The factory's bulletin workbooks, one or many. Each file is read and checked before it is saved. */
type Read = { name: string; batchId?: string; rows: number; saved?: boolean; error?: string; jobs: { job: string; style: string; text: string; notes: string[] }[] };
const readOf = (p: any): Read['jobs'] => (p.preview || []).filter((r: any) => !r.errors?.length).map(({ normalizedData: d }: any) => ({ job: d.jobNo, style: d.styleNo, notes: d.notes || [], text: [d.smv && `SMV ${d.smv}`, d.manpower && `${d.manpower} people`, d.machineQty && `${d.machineQty} machines`, d.operations?.length ? `${d.operations.length} operations` : ''].filter(Boolean).join(' · ') }));
function ExcelPanel({ onClose, onDone }: { onClose: () => void; onDone: (text: string) => void }) {
  const [files, setFiles] = useState<Read[]>([]), [busy, setBusy] = useState(false), good = files.filter((f) => f.batchId && !f.saved), count = (l: Read[]) => l.reduce((a, f) => a + f.rows, 0);
  async function read(list: File[]) {
    setBusy(true); const out: Read[] = [];
    for (const file of list) { const body = new FormData(); body.append('file', file); body.append('reportType', 'IE_BULLETIN'); try { const p = await api('/imports/preview', { method: 'POST', body }); if (p.reportType !== 'IE_BULLETIN' || !p.validRows) throw new Error(p.preview?.[0]?.errors?.[0] || 'No bulletin found in this file'); out.push({ name: file.name, batchId: p.batchId, rows: p.validRows, jobs: readOf(p) }); } catch (e: any) { out.push({ name: file.name, rows: 0, jobs: [], error: e.message }); } setFiles([...out]); }
    setBusy(false);
  }
  // A file that cannot be saved says why; the others are saved.
  async function save() {
    let now = files; const put = (name: string, more: Partial<Read>) => { now = now.map((f) => (f.name === name ? { ...f, ...more } : f)); setFiles(now); };
    for (const f of good) try { await post(`/imports/${f.batchId}/commit`); put(f.name, { saved: true, error: undefined }); } catch (e: any) { put(f.name, { error: e.message }); }
    const left = now.filter((f) => f.batchId && !f.saved).length; if (left) throw new Error(`${left} of ${now.length} files not saved`);
    onDone(`${count(now.filter((f) => f.saved))} bulletins released`);
  }
  return (
    <SidePanel title="Bulletins from Excel" onClose={onClose} disabled={busy || !good.length} saveLabel={good.length ? `Save ${count(good)} bulletins` : 'Save'} onSave={save}>
      <label className="fl-f fl-wide">Files<input className="fl-input" type="file" multiple accept=".xls,.xlsx,.xlsm" onChange={(e) => read(Array.from(e.target.files || []))} /></label>
      {busy && <div className="fl-wide">Checking…</div>}
      {files.map((f) => <div key={f.name} className="fl-job fl-wide ie-file"><span>{f.name}{f.jobs.slice(0, 5).map((j) => <small key={`${j.job}|${j.style}`}>{`${j.job} · ${j.style} · ${j.text}`}{j.notes.map((n) => <em key={n}>{n}</em>)}</small>)}{f.error && <small className="is-wrong">{f.error}</small>}</span><b>{f.saved ? 'Saved' : f.rows || ''}</b></div>)}
    </SidePanel>
  );
}

const MACHINE: StatusMap = { SHORTAGE: ['Short', 'red'], AVAILABLE: ['Enough', 'green'], BALANCED: ['Just enough', 'amber'] };
/** Machines that the line plan needs in the next seven days, against what Maintenance has. */
function Machines() {
  const [start, setStart] = useState(todayDhaka()), [factory, setFactory] = useState('NFL'), [short, setShort] = useState(false), [data, setData] = useState<any>(null), [error, setError] = useState('');
  const load = useCallback(() => { api(`/maintenance/weekly-requirement?startDate=${start}&factory=${factory}`).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)); }, [start, factory]);
  useEffect(load, [load]);
  const rows: any[] = (data?.days || []).flatMap((d: any) => (d.rows || []).map((r: any) => ({ ...r, date: d.date }))).filter((r: any) => !short || r.shortageQty > 0);
  const columns: GridColumn<any>[] = [
    { key: 'status', header: 'Status', width: 110, value: (r) => statusText(MACHINE, r.status), render: (r) => <Status map={MACHINE} value={r.status} /> }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'machineType', header: 'Machine', width: 180, value: (r) => (r.machineType === 'Unclassified IE total' ? 'Type not given' : r.machineType) }, { key: 'requiredQty', header: 'Needed', width: 90, numeric: true, value: (r) => r.requiredQty },
    { key: 'totalQty', header: 'Factory', width: 90, numeric: true, value: (r) => r.totalQty }, { key: 'breakdownQty', header: 'Broken', width: 90, numeric: true, value: (r) => r.breakdownQty }, { key: 'rentQty', header: 'Rent', width: 80, numeric: true, value: (r) => r.rentQty }, { key: 'netAvailableQty', header: 'Available', width: 95, numeric: true, value: (r) => r.netAvailableQty }, { key: 'shortageQty', header: 'Short', width: 80, numeric: true, value: (r) => r.shortageQty || '' },
    { key: 'jobs', header: 'Line and job', width: 320, value: (r) => [...new Set((r.jobs || []).map((j: any) => `${j.line} · ${j.jobNo}`))].join(', ') }, { key: 'source', header: 'Machine list of', width: 125, value: (r) => (r.maintenanceSourceDate ? fmtDate(r.maintenanceSourceDate) : '') },
  ];
  return <>
    <div className="qc-filter"><Text type="date" aria-label="From" value={start} onText={(v) => v && setStart(v)} /><Pick aria-label="Factory" value={factory} onText={setFactory} options={['NFL', 'NCL']} /><Tabs value={short ? 'short' : 'all'} onChange={(v) => setShort(v === 'short')} items={[['all', 'All types'], ['short', 'Short only']]} /></div>
    <LoadError error={error} retry={load} />
    {!data ? !error && <SkeletonTable rows={6} /> : <><Kpis items={[{ label: 'Machine types short', value: N(data.summary?.shortageTypes), tone: data.summary?.shortageTypes ? 'red' : 'green' }, { label: 'Most short on one day', value: N(data.summary?.peakShortageQty), tone: 'amber' }, { label: 'Lines affected', value: N(data.summary?.affectedLines), tone: 'blue' }, { label: 'Jobs affected', value: N(data.summary?.affectedJobs), tone: 'blue' }]} />
      <DataGrid storageKey="ie-machines-needed" exportName="machines-needed" rows={rows} columns={columns} rowKey={(r) => `${r.date}|${r.normalizedKey}`} emptyText="The line plan has no job in these seven days" /></>}
  </>;
}
