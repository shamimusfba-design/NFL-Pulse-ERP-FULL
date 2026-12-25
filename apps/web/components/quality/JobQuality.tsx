'use client';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { showPct } from '../../lib/quality';
import { CenterRow, defectStages, KIND_NAME, KINDS, mainDefects, rateName, rateOf } from '../../lib/quality-reports';
import { Status, StatusMap } from '../fabric/kit';
import { Alert, Card, EmptyState, SkeletonTable } from '../ui';
import '../management/management.css';

const RESULT: StatusMap = { Pass: ['Pass', 'green'], Fail: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'] };
export type JobQualityData = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; orderQty: number | null; rows: CenterRow[];
  fabric: { color: string; test: string | null; testDate: string | null; testNote: string | null; inspection: string | null; inspectionDate: string | null; released: boolean }[];
};
export function useJobQuality(styleId: string) {
  const [data, setData] = useState<JobQualityData | null>(null), [error, setError] = useState('');
  useEffect(() => { let on = true; setData(null); setError(''); if (styleId) api(`/quality-center/job/${styleId}`).then((r) => { if (!on) return; if (!Array.isArray(r?.rows)) throw new Error('The ERP server is not connected'); setData(r); }).catch((e) => on && setError(e.message)); return () => { on = false; }; }, [styleId]);
  return { data, error };
}

/** What every section found, from knitting to the final inspection. */
export function SectionTable({ rows }: { rows: CenterRow[] }) {
  const add = (l: CenterRow[], k: 'checks' | 'checked' | 'defective' | 'total' | 'passed' | 'failed') => l.reduce((a, r) => a + r[k], 0);
  return <div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Section</th><th className="l">Last check</th><th>Checks</th><th>Checked</th><th>Defective</th><th>Defects</th><th>Rate</th><th>Passed</th><th>Failed</th><th className="l">Main defects</th></tr></thead><tbody>{KINDS.map((k) => {
    const l = rows.filter((r) => r.kind === k); if (!l.length) return null; const kg = k === 'KNIT' || k === 'FABRIC';
    return <tr key={k}><td className="l"><b>{KIND_NAME[k]}</b></td><td className="l">{fmtDate(l.map((r) => r.date).sort().at(-1))}</td><td>{fmtNum(add(l, 'checks'))}</td><td>{fmtNum(add(l, 'checked'))} {kg ? 'kg' : 'pcs'}</td><td>{fmtNum(add(l, 'defective'))}</td><td>{k === 'KNIT' ? '' : fmtNum(add(l, 'total'))}</td><td>{rateName(k).replace(' %', '')} {showPct(rateOf(k, l))}</td><td>{add(l, 'passed') || ''}</td><td>{add(l, 'failed') || ''}</td><td className="l">{mainDefects(l)}</td></tr>;
  })}</tbody></table></div>;
}
/** Every defect of the job and the stage that found it. It stays readable after the shipment. */
export function DefectTable({ rows }: { rows: CenterRow[] }) {
  const { stages, rows: list, totals } = defectStages(rows); if (!list.length) return null;
  return <div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Defect</th>{stages.map((k) => <th key={k}>{KIND_NAME[k]}</th>)}<th>Total</th></tr></thead><tbody>{list.map((r) => <tr key={r.defect}><td className="l"><b>{r.defect}</b></td>{stages.map((k) => <td key={k}>{r.at[k] ? fmtNum(r.at[k]) : ''}</td>)}<td><b>{fmtNum(r.total)}</b></td></tr>)}</tbody><tfoot><tr><td className="l">Total</td>{stages.map((k) => <td key={k}>{fmtNum(totals[k])}</td>)}<td>{fmtNum(list.reduce((a, r) => a + r.total, 0))}</td></tr></tfoot></table></div>;
}
export function FabricResults({ rows }: { rows: JobQualityData['fabric'] }) {
  return <div className="mg-list">{rows.map((f) => <div key={f.color}><span>{f.color || 'All colours'}{f.testNote ? ` · ${f.testNote}` : ''}</span><span style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10 }}>{f.test && <span>Lab {f.testDate && fmtDate(f.testDate)} <Status map={RESULT} value={f.test} /></span>}{f.inspection && <span>Inspection {f.inspectionDate && fmtDate(f.inspectionDate)} <Status map={RESULT} value={f.inspection} /></span>}{f.released && <span>Released on condition</span>}</span></div>)}</div>;
}

/** The quality card of Job 360. Quality 360 has the details. */
export default function JobQuality({ styleId, jobNo, title, empty }: { styleId: string; jobNo: string; title: string; /** say so when nothing is checked yet */ empty?: boolean }) {
  const { data: d, error } = useJobQuality(styleId);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!d) return <SkeletonTable rows={6} />;
  if (!d.rows.length && !d.fabric.length) return empty ? <EmptyState title="No quality check is entered for this job yet" /> : null;
  return (<>
    <Card title={title} action={<Link href={`/modules/quality-360?job=${encodeURIComponent(jobNo)}`} style={{ fontSize: 13 }}>Quality 360</Link>}>
      {d.rows.length > 0 && <SectionTable rows={d.rows} />}
      {d.fabric.length > 0 && <FabricResults rows={d.fabric} />}
    </Card>
    {d.rows.some((r) => r.kind !== 'KNIT' && r.total > 0) && <Card title="Defects by stage"><DefectTable rows={d.rows} /></Card>}
  </>);
}
