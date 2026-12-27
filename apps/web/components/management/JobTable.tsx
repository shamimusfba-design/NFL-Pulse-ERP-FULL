'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { Status, StatusMap } from '../fabric/kit';
import { NEEDED, type DocFile } from '../merch/ApprovedDocs';
import { fileKindName, Files, openFile } from '../sample/Files';
import { APPROVED_KIND, FILE_KIND, REPORT_KIND } from '../sample/sample';
import { Alert, Badge, Card } from '../ui';

export type Row = Record<string, any>;
export type Col = [head: string, cell: (r: any) => React.ReactNode, total?: React.ReactNode];
export const add = (l: Row[], k: string): number => l.reduce((a, r) => a + (Number(r[k]) || 0), 0), num = (v: unknown) => (Number(v) ? fmtNum(Math.round(Number(v))) : ''), empty = (v: unknown) => v === '' || v === null || v === undefined || v === false;
export const RESULT: StatusMap = { Pass: ['Pass', 'green'], PASS: ['Pass', 'green'], Fail: ['Fail', 'red'], FAIL: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'], Approved: ['Approved', 'green'], Submitted: ['Submitted', 'amber'], Rejected: ['Rejected', 'red'], Pending: ['Pending', 'amber'], 'Not recorded': ['Not recorded', null] };
export const Result = ({ value }: { value?: string | null }) => <Status map={RESULT} value={value || undefined} />;
export const day = (d?: string | null) => (d ? <span className="js-day">{fmtDate(d)}</span> : '');

/** A column that has nothing in any row is left out. */
export function Table({ rows, cols, total }: { rows: Row[]; cols: Col[]; /** the totals row also stands under a single row */ total?: boolean }) {
  const shown = cols.filter(([, cell]) => rows.some((r) => !empty(cell(r)))), sums = (total || rows.length > 1) && shown.some((c) => c[2] !== undefined);
  return <div className="fl-scroll" data-no-export=""><table className="mg-table js-table"><thead><tr>{shown.map(([h]) => <th key={h}>{label(h)}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className={r.sub ? 'is-sub' : undefined}>{shown.map(([h, cell]) => <td key={h}>{cell(r)}</td>)}</tr>)}</tbody>{sums && <tfoot><tr>{shown.map((c, i) => <td key={c[0]}>{c[2] ?? (i ? '' : label('Total'))}</td>)}</tr></tfoot>}</table></div>;
}

export type Papers = { styleId: string; files: DocFile[]; /** kinds that this login may add */ can: string[]; load: () => unknown };
/** The papers of a style: all of them, or the reports of one section. */
export function JobFiles({ papers: p, title, kinds }: { papers: Papers; title: string; /** only these; left out: all, and the ones every job needs in red while missing */ kinds?: string[] }) {
  const [error, setError] = useState(''), files = p.files.filter((f) => !kinds || kinds.includes(f.kind)), own = new Map([...APPROVED_KIND, ...REPORT_KIND, ...FILE_KIND]), can = [...own].filter(([k]) => p.can.includes(k) && (!kinds || kinds.includes(k))), missing = kinds ? [] : NEEDED.filter(([k]) => !files.some((f) => f.kind === k));
  if (!files.length && !can.length && !missing.length) return null;
  const open = (f: DocFile) => { setError(''); openFile(f).catch((e) => setError(e.message)); };
  return <Card title={title} action={missing.length ? <span className="ad-status">{missing.map(([k, name]) => <Badge key={k} tone="balance">{`${name} pending`}</Badge>)}</span> : undefined}>
    {error && <Alert tone="danger">{error}</Alert>}
    {files.length > 0 && <Table rows={files} cols={[['Document', (f) => fileKindName(f.kind)], ['File', (f) => <button type="button" className="js-file" onClick={() => open(f)}>{f.name}</button>], ['Added', (f) => day(f.createdAt)], ['By', (f) => f.uploadedByName]]} />}
    {can.length > 0 && <Files files={[]} owner={{ styleId: p.styleId }} kinds={can} onChange={p.load} />}
  </Card>;
}
