'use client';
import { DateInput } from '../ui/DateInput';
import { FolderOpen, FileSpreadsheet, Upload } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Kpis, LoadError, post, SidePanel, Status, StatusMap, statusText, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Alert, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { readOther } from './other-reports';
import './imports.css';

type Kind = { kind: string; name: string; date: string; from: string; parts: number; rows: number; file: string; uploadedAt: string | null; by: string };
type Differ = { what: string; job: string; buyer: string; style: string; says: number; other: number };
type Result = { at: string; by: string; asOf: string; shippedTo?: string; jobs: number; orders: number; updated: number; planned: number; entries: number; pieces: Record<'order' | 'cut' | 'input' | 'sewn' | 'shipped', number>; notes: Record<string, number>; differ?: Differ[]; failed: string[] };
type Data = { orders: number; result: Result | null; kinds: Kind[] };
type Read = { file: string; state: 'WAIT' | 'READ' | 'OLD' | 'SKIP' | 'BAD'; text: string };
const FILE: StatusMap = { WAIT: ['Reading', 'blue'], READ: ['Read', 'green'], OLD: ['Older', 'amber'], SKIP: ['Not used', null], BAD: ['Failed', 'red'] }, KIND: StatusMap = { IN: ['Available', 'green'], NEW: ['To update', 'amber'], NO: ['Missing', null] };
const NOTES: [string, string][] = [['assumedShipped', 'Jobs counted as shipped'], ['assumedPieces', 'Pcs counted as shipped'], ['assumedNotSewn', 'Of them without any sewing'], ['dueButOnLine', 'Ship date passed, still on a line'], ['exportWithoutJob', 'Export pcs without a job'], ['exportMoreThanOrder', 'Export pcs above the order'], ['misMoreThanOrder', 'MIS pcs above the order'], ['misWithoutJob', 'MIS rows without a job'], ['qualityWithoutJob', 'Quality rows without a job'], ['inputRaised', 'Jobs with input raised to sewing'], ['sewnAboveCut', 'Jobs sewn above the cut pieces'], ['printBackRaised', 'Jobs with print return raised to input'], ['noQuantity', 'Jobs without a quantity']];
const DIFFER: StatusMap = { EXPORT_NO_JOB: ['Exported, no job', 'red'], EXPORT_OVER: ['Exported above order or cut', 'red'], SEWN_OVER_CUT: ['Sewn above cut', 'amber'], CUT_PART: ['Missing in Cutting report', 'red'], SEWN_OVER_INPUT: ['Sewn above input', 'amber'] };
const DIFFER_COLUMNS: GridColumn<Differ>[] = [
  { key: 'what', header: 'What', width: 215, value: (r) => statusText(DIFFER, r.what), render: (r) => <Status map={DIFFER} value={r.what} /> }, { key: 'job', header: 'Job No', width: 120, value: (r) => r.job }, { key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer }, { key: 'style', header: 'Style', width: 230, value: (r) => r.style },
  { key: 'exported', header: 'Exported pcs', width: 120, numeric: true, value: (r) => (r.what.startsWith('EXPORT') ? r.says : '') }, { key: 'cut', header: 'Cut pcs', width: 100, numeric: true, value: (r) => (['SEWN_OVER_CUT', 'CUT_PART'].includes(r.what) ? r.says : '') }, { key: 'input', header: 'Input pcs', width: 100, numeric: true, value: (r) => (r.what === 'SEWN_OVER_INPUT' ? r.says : '') }, { key: 'sewn', header: 'Sewn pcs', width: 100, numeric: true, value: (r) => r.other || '' },
];
const has = (me: any, ...roles: string[]) => (me?.user?.roles || []).some((r: string) => r === 'ADMIN' || roles.includes(r));

export default function FactoryReports() { return <Shell title="Factory Reports"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ d: '/factory-files', me: '/auth/me' }), d: Data | undefined = data.d, files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false), [reads, setReads] = useState<Read[]>([]), [busy, setBusy] = useState<'' | 'READ' | 'APPLY'>(''), [problem, setProblem] = useState(''), [panel, setPanel] = useState<'' | 'RESULT' | 'BACKUP'>('');
  const [until, setUntil] = useState<string | null>(null), shippedTo = until ?? d?.result?.shippedTo ?? '';
  const [differs, setDiffers] = useState(false);
  const canWrite = has(data.me, 'PLANNING'), admin = has(data.me), state = (k: Kind) => (!k.uploadedAt ? 'NO' : d?.result && k.uploadedAt <= d.result.at ? 'IN' : 'NEW');
  const columns = useMemo<GridColumn<Kind>[]>(() => [
    { key: 'name', header: 'Report', width: 290, value: (r) => r.name }, { key: 'state', header: 'Status', width: 105, value: (r) => statusText(KIND, state(r)), render: (r) => <Status map={KIND} value={state(r)} /> }, { key: 'date', header: 'Data of', width: 100, value: (r) => fmtDate(r.date) },
    { key: 'rows', header: 'Rows', width: 85, numeric: true, value: (r) => r.rows || '' }, { key: 'parts', header: 'Days', width: 70, numeric: true, value: (r) => (r.parts > 1 ? r.parts : '') }, { key: 'file', header: 'Last file', width: 330, value: (r) => r.file }, { key: 'at', header: 'Uploaded', width: 100, value: (r) => fmtDate(r.uploadedAt) }, { key: 'by', header: 'By', width: 150, value: (r) => r.by },
  ], [d]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (file: File): Promise<Omit<Read, 'file'>> => {
    const body = new FormData(); body.append('file', file);
    if (/\bCM\b/.test(file.name) && /SMV/i.test(file.name)) { const r = await api('/ie-cm/chart/excel', { method: 'POST', body }); return { state: 'READ', text: `CM chart, ${fmtNum(r.rows)} garments` }; }
    const r = await api('/factory-files/file', { method: 'POST', body });
    if (r.known) { const fresh = r.reports.filter((x: any) => !x.older); return { state: fresh.length ? 'READ' : 'OLD', text: r.reports.map((x: any) => `${x.name}${x.older ? `, newer one of ${fmtDate(x.older)} is here` : `, ${fmtNum(x.rows)} rows${x.to ? `, ${fmtDate(x.to)}` : ''}`}`).join(' · ') }; }
    const other = await readOther(file); if (!other) return { state: 'SKIP', text: '' };
    await post(other.path, other.body); return { state: 'READ', text: `${other.name}, ${fmtNum(other.rows)} rows${other.date ? `, ${fmtDate(other.date)}` : ''}` };
  };
  const take = async (list?: FileList | null) => {
    const all = [...(list || [])].filter((f) => /\.xls[xmb]?$/i.test(f.name) && !f.name.startsWith('~$')).sort((a, b) => a.lastModified - b.lastModified); for (const i of [files, folder]) if (i.current) i.current.value = ''; // the newest file last, so it wins
    if (!all.length || busy) return; setBusy('READ'); setProblem(''); setReads(all.map((f) => ({ file: f.name, state: 'WAIT', text: '' })));
    for (const [i, f] of all.entries()) { let r: Omit<Read, 'file'>; try { r = f.size > 40 * 1024 * 1024 ? { state: 'BAD', text: 'Larger than 40 MB' } : await send(f); } catch (e: any) { r = { state: 'BAD', text: e.message }; } setReads((x) => x.map((y, k) => (k === i ? { ...y, ...r } : y))); }
    setBusy(''); load();
  };
  const apply = async (clear = false) => { setBusy('APPLY'); setProblem(''); try { const r: Result = await post('/factory-files/apply', { clear, shippedTo }); setUntil(null); show(`${fmtNum(r.jobs)} jobs updated`); setReads([]); setPanel('RESULT'); } catch (e: any) { if (clear) throw e; setProblem(e.message); } finally { setBusy(''); load(); } };
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const waiting = d.kinds.filter((k) => state(k) === 'NEW').length, done = reads.filter((r) => r.state !== 'WAIT').length, last = d.result;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      {canWrite && <div className={`im-drop ${over ? 'is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}>
        <FileSpreadsheet size={30} aria-hidden /><div><b>{busy === 'READ' ? `Reading ${fmtNum(done + 1)} of ${fmtNum(reads.length)}` : busy === 'APPLY' ? 'Updating every section' : 'Drop the reports here'}</b></div>
        <Button disabled={!!busy} onClick={() => folder.current?.click()}><FolderOpen size={16} aria-hidden /> Folder</Button><Button variant={waiting ? undefined : 'primary'} disabled={!!busy} onClick={() => files.current?.click()}><Upload size={16} aria-hidden /> Choose files</Button>
        {(waiting > 0 || shippedTo !== (last?.shippedTo || '')) && <Button variant="primary" disabled={!!busy} onClick={() => void apply()}>Update ERP</Button>}
        <input ref={files} type="file" hidden multiple accept=".xlsx,.xls,.xlsm,.xlsb" aria-label="Report files" onChange={(e) => void take(e.target.files)} /><input ref={folder} type="file" hidden multiple {...({ webkitdirectory: '' } as object)} aria-label="Report folder" onChange={(e) => void take(e.target.files)} />
      </div>}
      {problem && <Alert tone="danger">{problem}</Alert>}
      {reads.length > 0 && <DataGrid storageKey="factory-reads" exportName="files-read" rows={reads} rowKey={(r) => r.file} emptyText="" columns={[{ key: 'file', header: 'File', width: 380, value: (r) => r.file }, { key: 'state', header: 'Status', width: 110, value: (r) => statusText(FILE, r.state), render: (r) => <Status map={FILE} value={r.state} /> }, { key: 'text', header: 'Found', width: 430, value: (r) => r.text }]} />}
      {last && <Kpis items={[{ label: 'Jobs', value: d.orders, tone: 'blue' }, { label: 'Data of', value: fmtDate(last.asOf), tone: 'blue' }, { label: 'With a line plan', value: last.planned, tone: 'green' }, { label: 'Reports to update', value: waiting, tone: waiting ? 'amber' : 'green' }]} />}
      <Tools>{last && <Button onClick={() => setPanel('RESULT')}>Last update</Button>}{!!last?.differ?.length && <Button aria-pressed={differs} onClick={() => setDiffers(!differs)}>{differs ? 'All reports' : `Reports that differ (${fmtNum(last.differ.length)})`}</Button>}<span className="spacer" />{canWrite && <label className="im-until">Counted as shipped up to<DateInput className="fl-input" value={shippedTo} disabled={!!busy} onChange={(e) => setUntil(e.target.value)} /></label>}{admin && <Button onClick={() => setPanel('BACKUP')}>Backup & clear</Button>}</Tools>
      {differs && last?.differ?.length ? <DataGrid storageKey="factory-differ" exportName="reports-that-differ" rows={last.differ} columns={DIFFER_COLUMNS} rowKey={(r) => `${r.what}|${r.job}|${r.buyer}|${r.style}`} emptyText="" />
        : <DataGrid storageKey="factory-reports" exportName="factory-reports" rows={d.kinds} columns={columns} rowKey={(r) => r.kind} emptyText="No reports" />}
      {panel === 'RESULT' && last && <SidePanel title="Last update" onClose={() => setPanel('')}><Facts rows={[['Updated', `${fmtDate(last.at)}, ${last.by}`], ['Data of', fmtDate(last.asOf)], ['Counted as shipped up to', last.shippedTo ? fmtDate(last.shippedTo) : ''], ['Jobs', fmtNum(last.jobs)], ['New', last.orders ? fmtNum(last.orders) : ''], ['Ordered', fmtNum(last.pieces.order)], ['Cut', fmtNum(last.pieces.cut)], ['Input', fmtNum(last.pieces.input)], ['Sewn', fmtNum(last.pieces.sewn)], ['Shipped', fmtNum(last.pieces.shipped)], ...NOTES.filter(([k]) => last.notes[k]).map(([k, t]): [string, string] => [t, fmtNum(last.notes[k])])]} />{last.failed.length > 0 && <div className="fl-wide"><Alert tone="danger">{last.failed.join('. ')}</Alert></div>}</SidePanel>}
      {panel === 'BACKUP' && <Backup jobs={d.orders} onClose={() => setPanel('')} onClear={() => apply(true)} onRestored={() => { show('Backup restored'); setPanel(''); load(); }} />}
    </div>
  );
}

/** Clearing needs a backup first: the button stays closed until the file is saved on this device. */
function Backup({ jobs, onClose, onClear, onRestored }: { jobs: number; onClose: () => void; onClear: () => Promise<void>; onRestored: () => void }) {
  const [saved, setSaved] = useState(!jobs), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), [file, setFile] = useState<File | null>(null);
  const save = async () => { setBusy(true); setBad(''); try { const url = URL.createObjectURL(new Blob([JSON.stringify(await api('/factory-files/backup'))], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = `erp-jobs-${new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); setSaved(true); } catch (e: any) { setBad(e.message); } finally { setBusy(false); } };
  return <SidePanel title="Backup & clear" onClose={onClose} tone="danger" saveLabel={file ? 'Restore backup' : 'Clear and import again'} disabled={!sure || (!file && !saved)} onSave={async () => { if (!file) return onClear(); let body: unknown; try { body = JSON.parse(await file.text()); } catch { throw new Error('This is not a backup of the job data'); } await post('/factory-files/restore', body); onRestored(); }}>
    <div className="fl-wide"><Button type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Download backup'}</Button></div>{bad && <div className="fl-wide"><Alert tone="danger">{bad}</Alert></div>}
    <label className="fl-f fl-wide">Restore from a backup<input className="fl-input" type="file" accept=".json" onChange={(e) => { setFile(e.target.files?.[0] || null); setSure(false); }} /></label>
    <div className="fl-wide"><Alert tone="info">{file ? 'All job data here is replaced by the backup' : `All ${fmtNum(jobs)} jobs and their entries go out, then the reports come in again. Trims Store, yarn, HR and users stay`}</Alert></div>
    <label className="fl-wide im-check"><input type="checkbox" checked={sure} disabled={!file && !saved} onChange={(e) => setSure(e.target.checked)} />{file ? 'Replace the job data' : 'Clear the job data'}</label>
  </SidePanel>;
}
