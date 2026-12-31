'use client';
import { useScreenState } from '../../lib/screens';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { displayJobNo, jobSearch } from '../../lib/display';
import { fmtDate } from '../../lib/format';
import { Quick, statusQuick } from '../../lib/quick';
import { LibraryRow } from '../../lib/bulletin';
import { Bulletin } from '../../lib/ie';
import { choices, filterQuality, isFiltered, NO_FILTER, QualityFilter, startFilter, inFactory } from '../../lib/quality';
import { Kpis, LoadError, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Button, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, useCross, ToastProvider, useToast, FilterRow } from '../ui';
import BulletinEditor, { LibraryDoc } from './BulletinEditor';
import { useFilters } from './Registers';
import '../quality/quality.css';
import './ie.css';

type Tab = 'open' | 'released' | 'all' | 'library';
const STATUS: StatusMap = { MISSING: ['No SMV', 'red'], DRAFT: ['Not confirmed', 'amber'], RELEASED: ['Released', 'green'] }, STEP: StatusMap = { DONE: ['Done', 'green'], SENT: ['Sent', 'blue'], READY: ['To do', 'amber'], REVIEW: ['Again', 'amber'], WAIT: ['Waiting', null] };
const STEPS: [string, string][] = [['CAD', 'CAD'], ['THREAD', 'Thread'], ['FILE_HANDOVER', 'File'], ['SIZE_SET', 'Size set'], ['PP_MEETING', 'PP meeting']];
/** The open form is in the address, so that Back closes it and a link opens it. */
type Open = { job?: string; doc?: string; fresh?: boolean };
const openOf = (): Open | null => { const q = new URLSearchParams(window.location.search), job = q.get('sheet') || undefined, doc = q.get('library') || undefined, fresh = q.has('new'); return job || doc || fresh ? { job, doc, fresh } : null; };

export default function BulletinWorkspace() { return <Shell title="IE Bulletin"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const router = useRouter();
  const { show: toast } = useToast();
  const [rows, setRows] = useState<Bulletin[] | null>(null), [error, setError] = useState(''), [tab, setTab] = useScreenState<Tab>('BulletinWorkspace.tab', 'open'), [filter, setFilter] = useScreenState<QualityFilter>('BulletinWorkspace.filter', startFilter), [open, setOpen] = useState<Open | null>(null), [doc, setDoc] = useState<LibraryDoc | null>(null), [library, setLibrary] = useState<LibraryRow[]>([]), [excel, setExcel] = useState(false), [me, setMe] = useState<{ name: string; ie: boolean } | null>(null), ie = !!me?.ie;
  const load = useCallback(async () => { try { const [r, l] = await Promise.all([api('/ie-bulletins'), api('/ie-bulletins/library')]); if (!Array.isArray(r)) throw new Error('The ERP server is not connected'); setLibrary(Array.isArray(l) ? l : []); setRows(r); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); api('/auth/me').then((u) => setMe({ name: u?.user?.name || '', ie: (u?.user?.roles || []).some((r: string) => ['ADMIN', 'IE'].includes(r)) })).catch(() => setMe({ name: '', ie: false })); }, [load]);
  useEffect(() => { const at = new URLSearchParams(window.location.search), q = at.get('job') || at.get('q'); if (q) { setFilter((f) => ({ ...f, q })); setTab('all'); } const move = () => setOpen(openOf()); move(); window.addEventListener('popstate', move); return () => window.removeEventListener('popstate', move); }, []);
  useEffect(() => { setDoc(null); if (open?.doc) api(`/ie-bulletins/library/${open.doc}`).then(setDoc).catch((e) => setError(e.message)); }, [open?.doc]);
  const go = (o: Open | null) => { const q = o?.job ? `?sheet=${o.job}` : o?.doc ? `?library=${o.doc}` : o ? '?new=1' : ''; window.history.pushState(null, '', window.location.pathname + q); setOpen(o); window.scrollTo(0, 0); };
  const all = useMemo(() => (rows || []).map((r) => ({ ...r, lineId: r.line, lineName: r.line })), [rows]), found = useMemo(() => filterQuality(all, filter), [all, filter]);
  const shown = tab === 'open' ? found.filter((r) => r.status !== 'RELEASED') : tab === 'released' ? found.filter((r) => r.status === 'RELEASED') : found;
  const soon = new Date(Date.parse(todayDhaka()) + 14 * 86400_000).toISOString().slice(0, 10), isUrgent = (r: Bulletin) => r.status !== 'RELEASED' && !!r.start && r.start <= soon && r.start >= todayDhaka(-30);
  const status = (...keys: Bulletin['status'][]) => statusQuick<Bulletin>(STATUS, (r) => r.status, keys), threadDue: Quick<Bulletin> = { key: 'thread', label: 'Thread pending', tone: 'amber', test: (r) => r.steps?.THREAD === 'READY' }, quick: Quick<Bulletin>[] = tab === 'released' ? [threadDue] : [{ key: 'urgent', label: 'Sewing within 14 days, not released', tone: 'red', test: isUrgent }, ...status('MISSING', 'DRAFT'), ...(tab === 'all' ? [...status('RELEASED'), threadDue] : [])];
  // the cards count every job of the filter, also when only the open ones are listed
  const x = useCross<Bulletin>(quick), seen = x.rows(found, 'cards'), count = (s: Bulletin['status']) => seen.filter((r) => r.status === s).length, urgent = seen.filter(isUrgent).length, onCard = (key: string) => { if (key === 'RELEASED') setTab(tab === 'released' ? 'open' : 'released'); else { if (tab === 'released') setTab('open'); x.cards.onPick(key); } };
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'line', label: string, none: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{none}</option>{choices(all, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const done = (text: string) => { toast(text); if (open) go(null); setExcel(false); load(); };
  const columns: GridColumn<Bulletin>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo) }, { key: 'status', header: 'Bulletin', width: 135, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 150, value: (r) => r.item || '' },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line || '' }, { key: 'start', header: 'Sewing from', width: 105, value: (r) => (r.start ? fmtDate(r.start) : '') }, { key: 'wait', header: 'Waiting days', width: 110, numeric: true, value: (r) => r.wait ?? '' },
    { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => r.smv ?? '' }, { key: 'manpower', header: 'People', width: 85, numeric: true, value: (r) => r.manpower ?? '' }, { key: 'machineQty', header: 'Machines', width: 95, numeric: true, value: (r) => r.machineQty ?? '' }, { key: 'eff', header: 'Eff %', width: 75, numeric: true, value: (r) => r.efficiency ?? '' }, { key: 'dailyTarget', header: 'Day target', width: 105, numeric: true, value: (r) => r.dailyTarget ?? '' },
    ...STEPS.map(([k, header]): GridColumn<Bulletin> => ({ key: k, header, width: 100, value: (r) => statusText(STEP, r.steps?.[k]), render: (r) => (k === 'THREAD' && ie && r.steps?.[k] === 'READY' ? <Link className="nos-btn nos-btn-secondary nos-btn-sm" href={`/order-workflow?q=${encodeURIComponent(r.jobNo)}`} onClick={(e) => e.stopPropagation()}>Enter</Link> : <Status map={STEP} value={r.steps?.[k]} />) })),
    { key: 'revision', header: 'Revision', width: 90, numeric: true, value: (r) => r.revision ?? '' }, { key: 'released', header: 'Released', width: 95, value: (r) => (r.releasedAt ? fmtDate(r.releasedAt) : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'by', header: 'By', width: 120, hiddenByDefault: true, value: (r) => r.by || '' }, { key: 'file', header: 'File', width: 160, hiddenByDefault: true, value: (r) => r.file || '' },
  ];
  const job = open?.job ? rows?.find((r) => r.styleId === open.job) : undefined;
  if (open && rows && me && (open.job ? job : open.doc ? doc : true)) return <BulletinEditor key={open.job || open.doc || 'new'} job={job} doc={open.doc ? doc! : undefined} library={library} me={me.name} canWrite={ie} onClose={() => go(null)} onDone={done} />;
  return (
    <div className="fl-page">
      <Tools>{ie && <><Button variant="primary" onClick={() => go({ fresh: true })}>+ Bulletin</Button><Button onClick={() => setExcel(true)}>Excel</Button></>}<span className="spacer" /><Tabs<Tab> value={tab} onChange={setTab} items={[['open', 'To release', rows ? count('MISSING') + count('DRAFT') : 0], ['released', 'Released'], ['all', 'All'], ['library', 'Library', library.length]]} /></Tools>
      {tab === 'library' ? <Library rows={library} canWrite={ie} onOpen={(r) => { const own = !r.variant && rows?.find((x) => x.jobNo === r.jobNo && x.styleNo === r.styleNo); go(own ? { job: own.styleId } : { doc: r.id }); }} onDone={done} /> : <>
        <FilterRow>
          <Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />
          <FactorySelect keep={false} value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step="sewing" pool={all} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('line', 'Line', 'All lines')}
          {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
        </FilterRow>
        <LoadError error={error} retry={load} />
        {!rows ? !error && <SkeletonTable rows={8} /> : <>
          <Kpis picked={tab === 'released' ? 'RELEASED' : x.cards.picked} onPick={onCard} items={[{ label: 'No SMV', value: count('MISSING'), unit: 'jobs', tone: 'red', pick: 'MISSING' }, { label: 'SMV not confirmed', value: count('DRAFT'), unit: 'jobs', tone: 'amber', pick: 'DRAFT' }, { label: 'Sewing within 14 days, not released', value: urgent, unit: 'jobs', tone: urgent ? 'red' : 'green', pick: 'urgent' }, { label: 'Released', value: count('RELEASED'), unit: 'jobs', tone: 'green', pick: 'RELEASED' }]} />
          <DataGrid storageKey="ie-bulletins" exportName="ie-bulletins" {...x.table(shown)} columns={columns} rowKey={(r) => r.styleId} emptyText="No job found" onRowClick={(r) => (ie && !r.operations.length ? router.push(`/modules/ie-bulletin-prep?sheet=${r.styleId}`) : go({ job: r.styleId }))} />
        </>}
      </>}
      {excel && <ExcelPanel onClose={() => setExcel(false)} onDone={done} />}
    </div>
  );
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

/** Every bulletin made or brought in so far, also of jobs that are not in the ERP. */
function Library({ rows, canWrite, onOpen, onDone }: { rows: LibraryRow[]; canWrite: boolean; onOpen: (r: LibraryRow) => void; onDone: (text: string) => void }) {
  const { shown, bar } = useFilters(rows, [['buyer', 'Buyer', (r) => r.buyer], ['item', 'Item', (r) => r.itemGroup], ['sub', 'Sub item', (r) => r.subItem]], (r) => `${jobSearch(r.jobNo, r.buyer)} ${r.styleNo} ${r.variant} ${r.garment} ${r.title}`), [error, setError] = useState(''), [sure, setSure] = useState('');
  const columns: GridColumn<LibraryRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo) }, { key: 'styleNo', header: 'Style', width: 150, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 130, value: (r) => r.itemGroup }, { key: 'sub', header: 'Sub item', width: 190, value: (r) => r.subItem }, { key: 'garment', header: 'Garment', width: 230, value: (r) => r.garment }, { key: 'variant', header: 'Sheet', width: 150, value: (r) => r.variant },
    { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => r.smv }, { key: 'processes', header: 'Processes', width: 95, numeric: true, value: (r) => r.processes }, { key: 'manpower', header: 'People', width: 85, numeric: true, value: (r) => r.manpower }, { key: 'updated', header: 'Changed', width: 95, value: (r) => fmtDate(r.updatedAt) }, { key: 'by', header: 'By', width: 120, value: (r) => r.updatedByName || '' },
    ...(canWrite ? [{ key: 'remove', header: '', width: 105, value: () => '', render: (r: LibraryRow) => <Button size="sm" variant="quiet" aria-label={`Remove bulletin of job ${r.jobNo}`} onClick={(e: React.MouseEvent) => { e.stopPropagation(); if (sure !== r.id) return setSure(r.id); post(`/ie-bulletins/library/${r.id}/remove`).then(() => onDone('Bulletin removed from the library')).catch((x) => setError(x.message)); }}>{sure === r.id ? 'Remove it?' : 'Remove'}</Button> } as GridColumn<LibraryRow>] : []),
  ];
  return <>{bar}<LoadError error={error} retry={() => setError('')} /><DataGrid storageKey="ie-bulletin-library" exportName="bulletin-library" rows={shown} columns={columns} rowKey={(r) => r.id} emptyText="No bulletin found" onRowClick={onOpen} /></>;
}
