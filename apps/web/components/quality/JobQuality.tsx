'use client';
import { useScreenState } from '../../lib/screens';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { showPct } from '../../lib/quality';
import { CenterRow, defectStages, Kind, KIND_NAME, KINDS, mainDefects, rateName, rateOf } from '../../lib/quality-reports';
import { testRows } from '../../lib/lab-tests';
import { Kpis, LoadError, Status, StatusMap, Tabs, useLists } from '../fabric/kit';
import type { History } from '../management/JobHistory';
import { add, day, JobFiles, num, Papers, Result, Row, Table } from '../management/JobTable';
import { Alert, Badge, Card, EmptyState, SkeletonTable } from '../ui';
import '../management/management.css';

const RESULT: StatusMap = { Pass: ['Pass', 'green'], Fail: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'] };
export type JobQualityData = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; orderQty: number | null; rows: CenterRow[];
  fabric: { color: string; test: string | null; testDate: string | null; testNote: string | null; inspection: string | null; inspectionDate: string | null; released: boolean }[];
  operators: { name: string; process: string; defects: number; types: string }[]; repair: { sent: number; back: number; spotSent: number; spotBack: number };
};
export function useJobQuality(styleId: string) {
  const [data, setData] = useState<JobQualityData | null>(null), [error, setError] = useState('');
  useEffect(() => { let on = true; setData(null); setError(''); if (styleId) api(`/quality-center/job/${styleId}`).then((r) => { if (!on) return; if (!Array.isArray(r?.rows)) throw new Error('The ERP server is not connected'); setData(r); }).catch((e) => on && setError(e.message)); return () => { on = false; }; }, [styleId]);
  return { data, error };
}

/** What every section found, from knitting to the final inspection. */
export function SectionTable({ rows, all }: { rows: CenterRow[]; /** these checks are due for the job: one without an entry says so */ all?: Kind[] }) {
  const add = (l: CenterRow[], k: 'checks' | 'checked' | 'defective' | 'total' | 'passed' | 'failed') => l.reduce((a, r) => a + r[k], 0);
  return <div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Section</th><th className="l">Last check</th><th>Checks</th><th>Checked</th><th>Defective</th><th>Defects</th><th>Rate</th><th>Passed</th><th>Failed</th><th className="l">Main defects</th></tr></thead><tbody>{KINDS.filter((k) => !all || all.includes(k)).map((k) => {
    const l = rows.filter((r) => r.kind === k); if (!l.length) return all ? <tr key={k}><td className="l"><b>{KIND_NAME[k]}</b></td><td className="l"><span className="mg-note">Not entered</span></td><td colSpan={8} /></tr> : null; const kg = k === 'KNIT' || k === 'FABRIC';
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

type Part = 'garment' | 'fabric' | 'meeting' | 'trims';
const FABRIC: Kind[] = ['KNIT', 'FABRIC'], PRINT: Kind[] = ['PRINT_IN_LINE', 'PRINT', 'PRINT_AUDIT'], EMB: Kind[] = ['EMB_IN_LINE', 'EMB', 'EMB_AUDIT'], BUYER: Kind[] = ['BUYER_IN_LINE'];
const sums = (l: CenterRow[], k: 'checked' | 'defective' | 'total' | 'passed' | 'failed' | 'rectified') => l.reduce((a, r) => a + r[k], 0);

/** Quality of one style in Job 360: what the fabric division found, what the garment division found, the PP meeting and the accessories. The reports over many jobs stand in the quality module. */
export default function JobQuality({ style, jobNo, name, past: h, papers }: { style: Row; jobNo: string; /** the style, when the job has several */ name?: string; past: History; papers?: Papers }) {
  const { data: d, error } = useJobQuality(style.id), [part, setPart] = useScreenState<Part>('JobQuality.part', 'garment'), trims = h.trims, bad = trims.filter((t) => t.quality === 'FAIL').length;
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!d) return <SkeletonTable rows={6} />;
  return <>
    <div className="mg-head">{name && <h2>{name}</h2>}<Tabs<Part> value={part} onChange={setPart} items={[['garment', 'Garment division'], ['fabric', 'Fabric division'], ['meeting', 'PP meeting'], ['trims', 'Trims & accessories', bad || undefined]]} /><Link href={`/modules/quality-360?job=${encodeURIComponent(jobNo)}`} style={{ fontSize: 13 }}>Quality 360</Link></div>
    {part === 'garment' && <Garment d={d} style={style} past={h} />}
    {part === 'fabric' && <Fabric rows={d.rows} past={h} />}
    {part === 'meeting' && <Meeting styleId={style.id} />}
    {part === 'trims' && <Card title="Trims and accessories" action={trims.length ? bad ? <Badge tone="balance">{`${bad} failed`}</Badge> : trims.some((t) => t.received) ? <Badge tone="done">OK</Badge> : undefined : undefined}>{trims.length ? <Table rows={trims} cols={[['Item', (r) => r.name], ['Colour and size', (r) => [r.colour, r.size].filter(Boolean).join(' · ')], ['Required', (r) => num(r.need)], ['Received', (r) => num(r.received)], ['Unit', (r) => r.unit], ['Check', (r) => (r.quality === 'FAIL' ? <Result value="Fail" /> : r.received ? <Result value="Pass" /> : <Badge tone="quiet">Not received</Badge>)], ['Problem', (r) => r.note]]} /> : <EmptyState title="No trims are entered for this job yet" />}</Card>}
    {papers && <JobFiles papers={papers} title="Reports" kinds={{ garment: ['INSPECTION_REPORT'], fabric: ['FABRIC_REPORT'], meeting: ['PP_MEETING_REPORT', 'SIZE_SET'], trims: ['TRIMS_REPORT'] }[part]} />}
  </>;
}

function Garment({ d, style, past }: { d: JobQualityData; style: Row; past: History }) {
  const { rows, operators, repair } = d, of = (k: Kind) => rows.filter((r) => r.kind === k), end = of('END_LINE'), audits = of('LINE_AUDIT'), final = of('FINAL'), checked = sums(end, 'checked'), garment = rows.filter((r) => !FABRIC.includes(r.kind)), needs = String(style.printEmb || ''), has = (l: Kind[]) => rows.some((r) => l.includes(r.kind));
  const due = KINDS.filter((k) => !FABRIC.includes(k) && (!PRINT.includes(k) || /print|both/i.test(needs) || has(PRINT)) && (!EMB.includes(k) || /emb|both/i.test(needs) || has(EMB)) && (!BUYER.includes(k) || has(BUYER))), shrink = testRows(past.fabric.colours).flatMap((g) => g.rows).filter((r) => r.test === 'Shrinkage'), last = [...final].sort((a, b) => b.date.localeCompare(a.date))[0], fixed = sums(garment, 'rectified');
  return <>
    <Kpis items={[{ label: 'End line DHU', value: checked ? showPct(rateOf('END_LINE', end)) : 'Not entered', tone: checked ? 'blue' : 'amber' }, { label: 'RFT', value: checked ? showPct(((checked - sums(end, 'defective')) / checked) * 100) : 'Not entered', unit: checked ? 'end line' : undefined, tone: checked ? 'green' : 'amber' }, { label: 'OQL', value: audits.length ? showPct(rateOf('LINE_AUDIT', audits)) : 'Not entered', unit: audits.length ? 'line audit' : undefined, tone: audits.length ? 'blue' : 'amber' }, { label: 'Defects', value: sums(garment, 'total'), tone: 'amber' }, { label: 'Rectified', value: fixed || repair.back, unit: repair.sent ? `of ${fmtNum(repair.sent)} sent to repair` : undefined, tone: 'green' }, { label: 'Final inspection', value: last ? (last.failed ? 'Fail' : last.passed ? 'Pass' : 'Hold') : 'Pending', unit: last ? fmtDate(last.date) : undefined, tone: last ? (last.failed ? 'red' : 'green') : 'amber' }]} />
    <Card title="Checks from cutting to packing"><SectionTable rows={rows} all={due} /></Card>
    {garment.some((r) => r.total > 0) && <Card title="Defects by stage"><DefectTable rows={garment} /></Card>}
    <Card title="Fabric shrinkage by colour, for cutting">{shrink.length ? <Table rows={shrink} cols={[['Colour', (r) => r.colour || 'All colours'], ['Batch', (r) => r.batch], ['Requirement', (r) => r.need], ['Shrinkage', (r) => r.got || 'Not entered'], ['Pass / fail', (r) => <Result value={r.result} />], ['Date', (r) => day(r.date)]]} /> : <EmptyState title="No shrinkage test is entered yet" />}</Card>
    <div className="mg-two">
      {operators.length > 0 && <Card title="Operators with most defects"><Table rows={operators} cols={[['Operator', (r) => r.name], ['Process', (r) => r.process], ['Defects', (r) => r.defects, num(add(operators, 'defects'))], ['Defect', (r) => r.types]]} /></Card>}
      {(repair.sent > 0 || repair.spotSent > 0) && <Card title="Repair and spots (pcs)"><Table rows={[{ k: 'Repair', sent: repair.sent, back: repair.back }, { k: 'Spot', sent: repair.spotSent, back: repair.spotBack }].filter((r) => r.sent)} cols={[['Work', (r) => r.k], ['Sent', (r) => num(r.sent)], ['Rectified and back', (r) => num(r.back)], ['Balance', (r) => num(Math.max(0, r.sent - r.back))]]} /></Card>}
    </div>
  </>;
}

function Fabric({ rows, past: h }: { rows: CenterRow[]; past: History }) {
  const f = h.fabric, checked = f.colours.filter((c) => c.test || c.inspection || c.rft || c.released), again = f.batches.filter((b) => b.reprocess), fabric = rows.filter((r) => FABRIC.includes(r.kind));
  return <>
    <Card title="Knitting and fabric inspection"><SectionTable rows={rows} all={FABRIC} /></Card>
    {fabric.some((r) => r.kind === 'FABRIC' && r.total > 0) && <Card title="Defects of the fabric inspection"><DefectTable rows={fabric} /></Card>}
    <Card title="Dyeing, by colour and batch">{checked.length ? <Table rows={checked} cols={[['Colour', (r) => r.color || 'All colours'], ['Lab test', (r) => r.test && <Result value={r.test.result} />], ['Inspection', (r) => r.inspection && <Result value={r.inspection.result} />], ['Rolls', (r) => r.inspection?.rolls], ['Points', (r) => r.inspection?.points], ['Right first time', (r) => r.rft && `${r.rft.right} of ${r.rft.all}`], ['Findings', (r) => [r.test?.note, r.inspection?.note, r.released ? 'Released with a condition' : ''].filter(Boolean).join('; ')]]} /> : <EmptyState title="No dyeing check is entered yet" />}</Card>
    {again.length > 0 && <Card title="Dyeing defects and reprocess"><Table rows={again} cols={[['Batch', (r) => r.batch], ['Colour', (r) => r.colour], ['Machine no.', (r) => r.machine], ['Kg', (r) => num(r.kg)], ['Reprocess', (r) => r.reprocess, num(add(again, 'reprocess'))], ['Reason', (r) => r.reasons]]} /></Card>}
    <Card title="Greige store check of received fabric">{f.greige.length ? <Table rows={f.greige} cols={[['Date', (r) => day(r.date)], ['From', (r) => r.from], ['Challan', (r) => r.challan], ['Colour', (r) => r.colour], ['Kg', (r) => num(r.kg), num(add(f.greige, 'kg'))], ['Points / 100 sq yd', (r) => r.points], ['Result', (r) => <Result value={r.result} />], ['Findings', (r) => r.findings]]} /> : <EmptyState title="No greige check is entered yet" />}</Card>
  </>;
}

/** The PP meeting as the technical section keeps it: who sat, what was said and the points that stay open. */
function Meeting({ styleId }: { styleId: string }) {
  const { data, ready, error, load } = useLists({ t: `/technical/jobs/${styleId}` }), t: Row | undefined = data.t, m = t?.meeting, points: Row[] = t?.points || [];
  if (!ready || !t) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={4} />;
  return <Card title="PP meeting" action={m ? <Badge tone="done">{`Held ${fmtDate(m.date)}`}</Badge> : <Badge tone="mid">{t.call?.date ? `Planned ${fmtDate(t.call.date)}` : 'Pending'}</Badge>}>
    {m && <div className="mg-list">{([['People', (m.people || []).map((p: any) => p?.name || p).join(', ')], ['Summary', m.note], ['Saved by', m.by]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
    {points.length > 0 && <Table rows={points} cols={[['Point', (r) => r.text], ['Section', (r) => r.owner], ['Due', (r) => day(r.due)], ['State', (r) => (r.done ? <Badge tone="done">Done</Badge> : <Badge tone="mid">Open</Badge>)]]} />}
    {!m && !points.length && <EmptyState title="The PP meeting is not held yet" />}
  </Card>;
}
