'use client';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { LoadError, SidePanel, useLists } from '../fabric/kit';
import { FILE_TYPES, Files, sendFile } from '../sample/Files';
import { APPROVED_KIND, JobFile } from '../sample/sample';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable } from '../ui';
import './merch.css';

export type DocFile = JobFile & { uploadedByName?: string | null; createdAt?: string };
export type DocRow = { styleId: string; jobNo: string; buyer: string; styleNo: string; qty: number; merchandiser: string | null; shipDate: string | null; files: DocFile[] };
const latest = (r: DocRow, kind: string) => r.files.find((f) => f.kind === kind);

/** Every job needs these; "Other document" is extra. */
const NEEDED = APPROVED_KIND.slice(0, 3);
const statusOf = (r: DocRow) => NEEDED.map(([kind, name]) => (latest(r, kind) ? name : `${name} pending`)).join(' · ');
const Status = ({ row }: { row: DocRow }) => <span className="ad-status">{NEEDED.map(([kind, name]) => <Badge key={kind} tone={latest(row, kind) ? 'done' : 'balance'}>{latest(row, kind) ? `✓ ${name}` : `${name} pending`}</Badge>)}</span>;

/** The papers of every job in one place: MMC, artwork, PP comments and others. Every section opens them from Job 360. */
export default function ApprovedDocs() { return <Shell title="Submit Docs"><Docs /></Shell>; }

function Docs() {
  const { data, ready, error, load } = useLists({ d: '/merch/files/approved' }), [open, setOpen] = useState<string | null>(null);
  const d: { canAdd: boolean; rows: DocRow[] } | undefined = data.d?.rows ? data.d : undefined, row = d?.rows.find((r) => r.styleId === open);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const columns: GridColumn<DocRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, hiddenByDefault: true, value: (r) => r.qty, render: (r) => fmtNum(r.qty) }, { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9' },
    { key: 'status', header: 'Submission status', width: 400, value: statusOf, render: (r) => <Status row={r} /> }, { key: 'last', header: 'Last submitted', width: 110, value: (r) => fmtDate(r.files[0]?.createdAt), order: (r) => r.files[0]?.createdAt || '' },
    { key: 'files', header: 'Files', width: 80, numeric: true, value: (r) => r.files.length || null },
  ];
  const quick: Quick<DocRow>[] = [...NEEDED.map(([kind, name]): Quick<DocRow> => ({ key: kind, label: `${name} pending`, tone: 'red', test: (r) => !latest(r, kind) })), { key: 'all', label: 'All submitted', tone: 'green', test: (r) => NEEDED.every(([kind]) => latest(r, kind)) }];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="approved-docs" exportName="approved-documents" rows={d.rows} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} quick={quick} emptyText="No job here" onRowClick={(r) => setOpen(r.styleId)} />
      {row && <SubmitPanel key={row.styleId} row={row} canAdd={d.canAdd} onClose={() => setOpen(null)} onChange={load} />}
    </div>
  );
}

/** All papers of a job on one panel: each is chosen by itself, then one Submit sends them together. */
function SubmitPanel({ row, canAdd, onClose, onChange }: { row: DocRow; canAdd: boolean; onClose: () => void; onChange: () => Promise<unknown> }) {
  const [files, setFiles] = useState<Record<string, File | undefined>>({}), chosen = APPROVED_KIND.filter(([kind]) => files[kind]);
  // A paper that arrived leaves the form at once: after a mistake only the others are sent again.
  const submit = async () => { try { for (const [kind] of chosen) { await sendFile(kind, { styleId: row.styleId }, files[kind]!); setFiles((f) => ({ ...f, [kind]: undefined })); } } finally { await onChange(); } };
  return (
    <SidePanel title={`${displayJobNo(row.jobNo, row.buyer)} · ${row.styleNo}`} onClose={onClose} {...(canAdd ? { onSave: submit, saveLabel: chosen.length > 1 ? `Submit ${chosen.length} documents` : 'Submit', disabled: !chosen.length } : {})}>
      <div className="fl-wide ad-list">{APPROVED_KIND.map(([kind, name], i) => { const has = latest(row, kind), file = files[kind]; return (
        <div key={kind}><b>{name}</b><Badge tone={has ? 'done' : i < NEEDED.length ? 'balance' : 'quiet'}>{has ? `Submitted ${fmtDate(has.createdAt)}` : 'Pending'}</Badge>
          {canAdd && <span>{file ? <><em title={file.name}>{file.name}</em><Button type="button" size="sm" variant="quiet" aria-label={`Remove ${name}`} onClick={() => setFiles({ ...files, [kind]: undefined })}>✕</Button></> : <label className="nos-btn nos-btn-secondary nos-btn-sm">Choose file<input type="file" className="ad-file" aria-label={`${name} file`} accept={FILE_TYPES} onChange={(e) => { const f = e.target.files?.[0]; if (f) setFiles({ ...files, [kind]: f }); }} /></label>}</span>}
        </div>); })}</div>
      {row.files.length > 0 && <DocList files={row.files} styleId={row.styleId} readOnly onChange={onChange} />}
    </SidePanel>
  );
}

/** The papers of one style, the newest first, with who added each and when. Also shown in Job 360, read only. */
export function DocList({ files, styleId, readOnly, onChange }: { files: DocFile[]; styleId: string; readOnly?: boolean; onChange: () => unknown }) {
  const name = Object.fromEntries(APPROVED_KIND);
  return (
    <div className="fl-wide">
      <Files files={files} owner={{ styleId }} kinds={APPROVED_KIND} readOnly={readOnly} onChange={onChange} />
      {files.length > 0 && <table className="mj-table" style={{ marginTop: 12 }}><thead><tr><th>Document</th><th>File</th><th>Added</th><th>By</th></tr></thead><tbody>{files.map((f, i) => <tr key={f.id}><td>{name[f.kind] || f.kind}{files.findIndex((x) => x.kind === f.kind) === i ? <> <Badge tone="done">Latest</Badge></> : ''}</td><td>{f.name}</td><td>{fmtDate(f.createdAt)}</td><td>{f.uploadedByName || ''}</td></tr>)}</tbody></table>}
    </div>
  );
}
