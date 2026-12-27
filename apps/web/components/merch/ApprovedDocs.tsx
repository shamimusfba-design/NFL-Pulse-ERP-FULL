'use client';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { LoadError, SidePanel, useLists } from '../fabric/kit';
import { Files } from '../sample/Files';
import { APPROVED_KIND, JobFile } from '../sample/sample';
import Shell from '../Shell';
import { Badge, DataGrid, GridColumn, SkeletonTable } from '../ui';

export type DocFile = JobFile & { uploadedByName?: string | null; createdAt?: string };
export type DocRow = { styleId: string; jobNo: string; buyer: string; styleNo: string; qty: number; merchandiser: string | null; shipDate: string | null; files: DocFile[] };
const latest = (r: DocRow, kind: string) => r.files.find((f) => f.kind === kind);

/** The approved papers of every job in one place: the latest MMC, artwork, PP comments and others. Every section opens them from Job 360. */
export default function ApprovedDocs() { return <Shell title="Approved Docs"><Docs /></Shell>; }

function Docs() {
  const { data, ready, error, load } = useLists({ d: '/merch/files/approved' }), [open, setOpen] = useState<string | null>(null);
  const d: { canAdd: boolean; rows: DocRow[] } | undefined = data.d?.rows ? data.d : undefined, row = d?.rows.find((r) => r.styleId === open);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const columns: GridColumn<DocRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, value: (r) => r.qty, render: (r) => fmtNum(r.qty) }, { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9' },
    ...APPROVED_KIND.map(([kind, name]): GridColumn<DocRow> => ({ key: kind, header: name, width: 130, value: (r) => { const f = latest(r, kind); return f ? fmtDate(f.createdAt) : 'Not uploaded'; }, order: (r) => latest(r, kind)?.createdAt || '', render: (r) => { const f = latest(r, kind), n = r.files.filter((x) => x.kind === kind).length; return f ? <span title={f.name}>{fmtDate(f.createdAt)}{n > 1 ? ` · ${n}` : ''}</span> : <Badge tone="quiet">Not uploaded</Badge>; } })),
    { key: 'files', header: 'Files', width: 80, numeric: true, value: (r) => r.files.length || null },
  ];
  const quick: Quick<DocRow>[] = [...APPROVED_KIND.slice(0, 3).map(([kind, name]): Quick<DocRow> => ({ key: kind, label: `${name} not uploaded`, tone: 'amber', test: (r) => !latest(r, kind) })), { key: 'has', label: 'With documents', tone: 'green', test: (r) => r.files.length > 0 }];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="approved-docs" exportName="approved-documents" rows={d.rows} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} quick={quick} emptyText="No job here" onRowClick={(r) => setOpen(r.styleId)} />
      {row && <SidePanel title={`${displayJobNo(row.jobNo, row.buyer)} · ${row.styleNo}`} onClose={() => setOpen(null)}><DocList files={row.files} styleId={row.styleId} readOnly={!d.canAdd} onChange={load} /></SidePanel>}
    </div>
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
