'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { showPct } from '../../lib/ie';
import { kg, Status, StatusMap } from '../fabric/kit';
import { AMBER, BLUE, Chart, GREEN } from '../reports/charts';
import { Badge, Button, Card, EmptyState } from '../ui';
import '../quality/quality.css';

type Row = Record<string, any>;
type Ta = { key: string; label: string; start: string | null; end: string | null; first: string | null; actualStart: string | null; actualEnd: string | null; done: boolean; late: number; reason: string | null; outside: string | null };
type Day = { date: string; reject: number } & Record<string, any>;
export type StylePast = { id: string; styleNo: string; ta: Ta[]; ship: { date: string | null; reason: string; note: string; cancelled: boolean; changes: { date: string | null; reason: string; note: string; cancelled: boolean; by: string | null; on: string }[] } | null; days: Day[]; challans: Row[]; cad: Row[] };
type Colour = { color: string; labdip: Row | null; test: { result: string | null; date: string | null; note: string | null; items: Record<string, string> } | null; inspection: Row | null; released: boolean; rft: { right: number; all: number } | null };
export type History = { today: string; styles: StylePast[]; fabric: { days: Day[]; colours: Colour[] }; sewing: { days: Row[]; stops: Row[]; changes: Row[] }; trims: Row[]; samples: Row[] };

const RESULT: StatusMap = { Pass: ['Pass', 'green'], PASS: ['Pass', 'green'], Fail: ['Fail', 'red'], FAIL: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'], Approved: ['Approved', 'green'], Submitted: ['Submitted', 'amber'], Rejected: ['Rejected', 'red'] };
const STEPS: [string, string][] = [['CUT', 'Cut'], ['PRINT_SEND', 'Print sent'], ['PRINT_RECEIVE', 'Print received'], ['EMB_SEND', 'Emb sent'], ['EMB_RECEIVE', 'Emb received'], ['INPUT', 'Input'], ['SEW', 'Sewn'], ['FINISH', 'Finished'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];
const FABRIC: [string, string][] = [['KNIT', 'Knitted'], ['GREIGE', 'Greige received'], ['DYE', 'Dyed'], ['DELIVER', 'Dyeing delivered'], ['TO_CUT', 'To cutting']];
const MOVE: Record<string, string> = Object.fromEntries(STEPS), SHOWN = 14, add = (l: Row[], k: string) => l.reduce((a, r) => a + (Number(r[k]) || 0), 0), short = (d: string) => fmtDate(d).slice(0, 5);

function Table({ head, left = 1, children, foot }: { head: string[]; /** how many first columns are words */ left?: number; children: React.ReactNode; foot?: React.ReactNode }) {
  return <div className="fl-scroll"><table className="mg-table"><thead><tr>{head.map((h, i) => <th key={h} className={i < left ? 'l' : ''}>{h}</th>)}</tr></thead><tbody>{children}</tbody>{foot && <tfoot>{foot}</tfoot>}</table></div>;
}
/** The newest rows first, the rest on request. */
function useMore<T>(rows: T[]) {
  const [all, setAll] = useState(false);
  return [all ? rows : rows.slice(0, SHOWN), rows.length > SHOWN ? <Button size="sm" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${fmtNum(rows.length)}`}</Button> : null] as const;
}

/** The plan of every step beside the dates on which it really started and ended. */
export function TaTable({ rows }: { rows: Ta[] }) {
  if (!rows.length) return <EmptyState title="No T&A is made for this job yet" />;
  return <Table head={['Step', 'State', 'Plan start', 'Plan end', 'Actual start', 'Actual end', 'Late (days)', 'Reason', 'Outside']}>{rows.map((r) => <tr key={r.key}>
    <td className="l"><b>{r.label}</b></td>
    <td>{r.done ? <Badge tone={r.late > 0 ? 'mid' : 'done'}>{r.late > 0 ? 'Done late' : 'Done'}</Badge> : r.late > 0 ? <Badge tone="balance">Late</Badge> : r.actualStart ? <Badge tone="info">Running</Badge> : <Badge tone="quiet">Planned</Badge>}</td>
    <td>{r.start && fmtDate(r.start)}</td><td>{r.first && <s style={{ color: 'var(--nos-ink-3)', marginRight: 6 }}>{fmtDate(r.first)}</s>}{r.end && fmtDate(r.end)}</td>
    <td>{r.actualStart && fmtDate(r.actualStart)}</td><td>{r.actualEnd && fmtDate(r.actualEnd)}</td>
    <td style={{ color: r.late > 0 ? 'var(--nos-balance)' : r.late < 0 ? 'var(--nos-done)' : undefined }}>{r.late > 0 ? r.late : r.late < 0 ? `${-r.late} early` : ''}</td><td>{r.reason}</td><td>{r.outside}</td>
  </tr>)}</Table>;
}

/** What every process made on every day, with the total of the job up to that day for sewing. */
export function ProductionDays({ title, past, order }: { title: string; past: StylePast; order: number }) {
  const steps = STEPS.filter(([k]) => past.days.some((d) => d[k])); let up = 0;
  const rows = past.days.map((d) => ({ ...d, up: (up += Number(d.SEW) || 0) })).reverse() as Day[], [shown, more] = useMore(rows), [moves, moreMoves] = useMore(past.challans);
  if (!rows.length) return <EmptyState title="No production is entered for this job yet" />;
  return <>
    <Chart title={title.replace('Production', 'Cut, sewn and packed')} data={past.days.map((d) => ({ name: short(d.date), CUT: d.CUT || 0, SEW: d.SEW || 0, PACK: d.PACK || 0 }))} series={[['CUT', 'Cut', AMBER], ['SEW', 'Sewn', BLUE], ['PACK', 'Packed', GREEN]]} />
    <Card title={title} action={more}><Table head={['Date', ...steps.map(([, l]) => l), 'Reject', 'Sewn up to date', 'Sewing balance']} foot={<tr><td className="l">Total</td>{steps.map(([k]) => <td key={k}>{kg(add(rows, k))}</td>)}<td>{kg(add(rows, 'reject'))}</td><td /><td /></tr>}>{shown.map((d) => <tr key={d.date}><td className="l">{fmtDate(d.date)}</td>{steps.map(([k]) => <td key={k}>{d[k] ? kg(d[k]) : ''}</td>)}<td style={{ color: 'var(--nos-balance)' }}>{d.reject || ''}</td><td>{kg(d.up)}</td><td>{kg(Math.max(0, order - d.up))}</td></tr>)}</Table></Card>
    {past.challans.length > 0 && <Card title="Shipments, print and embroidery challans" action={moreMoves}><Table left={3} head={['Date', 'Movement', 'Colour', 'Pcs', 'Cartons', 'Challan', 'PO', 'Mode', 'Party']}>{moves.map((c) => <tr key={c.id}><td className="l">{fmtDate(c.date)}</td><td className="l">{MOVE[c.process]}</td><td className="l">{c.color}</td><td>{kg(c.qty)}</td><td>{c.cartons ? kg(c.cartons) : ''}</td><td>{c.challanNo}</td><td>{c.poNo}</td><td>{c.shipMode ? String(c.shipMode).toLowerCase().replace('_', ' / ') : ''}</td><td>{c.party}</td></tr>)}</Table></Card>}
  </>;
}

/** Lines, target, efficiency, lost time and changeovers of the job. Efficiency = earned ÷ available minutes, added up first. */
export function SewingDays({ data }: { data: History['sewing'] }) {
  const [shown, more] = useMore(data.days), known = data.days.filter((d) => d.earned !== null && d.available), eff = (l: Row[]) => { const k = l.filter((d) => d.earned !== null && d.available), a = add(k, 'available'); return a ? (add(k, 'earned') / a) * 100 : null; };
  if (!data.days.length && !data.stops.length && !data.changes.length) return <EmptyState title="No sewing is entered for this job yet" />;
  const dates = [...new Set(data.days.map((d) => d.date as string))].sort(), planned = data.days.filter((d) => d.target);
  return <>
    <div className="rc-charts">
      <Chart title="Target and output by day (pcs)" data={dates.map((d) => ({ name: short(d), t: add(data.days.filter((r) => r.date === d), 'target'), o: add(data.days.filter((r) => r.date === d), 'output') }))} series={[['t', 'Target', BLUE], ['o', 'Output', GREEN]]} />
      {known.length > 0 && <Chart title="Efficiency by day (%)" line data={dates.map((d) => ({ name: short(d), v: eff(data.days.filter((r) => r.date === d)) })).map((r) => ({ ...r, v: r.v === null ? null : Math.round(r.v * 10) / 10 }))} series={[['v', 'Efficiency %', GREEN]]} />}
    </div>
    {data.days.length > 0 && <Card title="Sewing by day and line" action={more}><Table left={3} head={['Date', 'Floor', 'Line', 'People', 'SMV', 'Target', 'Output', 'Over / short', 'Efficiency', 'Source']} foot={<tr><td className="l">Total</td><td /><td /><td /><td /><td>{kg(add(planned, 'target'))}</td><td>{kg(add(data.days, 'output'))}</td><td>{planned.length ? fmtNum(add(planned, 'output') - add(planned, 'target')) : ''}</td><td>{showPct(eff(data.days))}</td><td /></tr>}>{shown.map((d) => <tr key={`${d.date}${d.floor}${d.line}`}><td className="l">{fmtDate(d.date)}</td><td className="l">{d.floor}</td><td className="l">{d.line}</td><td>{d.people || ''}</td><td>{d.smv ? fmtNum(d.smv, 2) : ''}</td><td>{d.target ? kg(d.target) : ''}</td><td>{kg(d.output)}</td><td style={{ color: d.target && d.output < d.target ? 'var(--nos-balance)' : undefined }}>{d.target ? fmtNum(d.output - d.target) : ''}</td><td>{showPct(eff([d]))}</td><td>{d.source === 'MIS' ? 'MIS file' : 'Floor entry'}</td></tr>)}</Table></Card>}
    <div className="mg-two">
      {data.stops.length > 0 && <Card title="Lost time by reason"><Table head={['Reason', 'Times', 'Lost (min)', 'Last']} foot={<tr><td className="l">Total</td><td>{fmtNum(add(data.stops, 'times'))}</td><td>{fmtNum(add(data.stops, 'lost'))}</td><td /></tr>}>{data.stops.map((s) => <tr key={s.type}><td className="l">{s.type}</td><td>{s.times}</td><td>{fmtNum(s.lost)}</td><td>{fmtDate(s.last)}</td></tr>)}</Table></Card>}
      {data.changes.length > 0 && <Card title="Changeovers"><Table left={2} head={['Date', 'Line', 'Job before', 'Standard (min)', 'Actual (min)', 'Reason']}>{data.changes.map((c) => <tr key={c.id}><td className="l">{fmtDate(c.date)}</td><td className="l">{c.line}</td><td>{c.before}</td><td>{c.standard}</td><td style={{ color: c.standard && c.actual > c.standard ? 'var(--nos-balance)' : undefined }}>{fmtNum(c.actual)}</td><td>{c.reason}</td></tr>)}</Table></Card>}
    </div>
  </>;
}

/** Lab dip, every lab test and the fabric inspection, colour by colour. */
export function LabResults({ rows }: { rows: Colour[] }) {
  const tests = [...new Set(rows.flatMap((r) => Object.entries(r.test?.items || {}).filter(([, v]) => v !== 'N/A').map(([k]) => k)))];
  if (!rows.length) return null;
  const when = (d: string | null | undefined) => (d ? <small style={{ marginLeft: 6, color: 'var(--nos-ink-3)' }}>{fmtDate(d)}</small> : null);
  return <Card title="Testing reports by colour"><Table head={['Colour', 'Lab dip', 'Round', 'Lab test', ...tests, 'Findings', 'Inspection', 'Rolls', 'Points', 'RFT']}>{rows.map((r) => <tr key={r.color}>
    <td className="l"><b>{r.color || 'All colours'}</b></td><td><Status map={RESULT} value={r.labdip?.status} />{when(r.labdip?.date)}</td><td>{r.labdip?.round}</td><td><Status map={RESULT} value={r.test?.result} />{when(r.test?.date)}</td>
    {tests.map((t) => { const v = r.test?.items[t]; return <td key={t} style={{ color: v === 'Fail' ? 'var(--nos-balance)' : v === 'Pass' ? 'var(--nos-done)' : undefined }}>{v === 'N/A' ? '' : v}</td>; })}
    <td>{[r.test?.note, r.inspection?.note, r.released ? 'Released with a condition' : ''].filter(Boolean).join('; ')}</td><td><Status map={RESULT} value={r.inspection?.result} />{when(r.inspection?.date)}</td><td>{r.inspection?.rolls}</td><td>{r.inspection?.points}</td><td>{r.rft ? `${r.rft.right} of ${r.rft.all}` : ''}</td>
  </tr>)}</Table></Card>;
}
export function FabricDays({ rows }: { rows: Day[] }) {
  const steps = FABRIC.filter(([k]) => rows.some((d) => d[k])), [shown, more] = useMore([...rows].reverse());
  if (!rows.length) return null;
  return <Card title="Fabric by day (kg)" action={more}><Table head={['Date', ...steps.map(([, l]) => l)]} foot={<tr><td className="l">Total</td>{steps.map(([k]) => <td key={k}>{kg(add(rows, k))}</td>)}</tr>}>{shown.map((d) => <tr key={d.date}><td className="l">{fmtDate(d.date)}</td>{steps.map(([k]) => <td key={k}>{d[k] ? kg(d[k]) : ''}</td>)}</tr>)}</Table></Card>;
}

/** Purchase orders, lab dips, sub-contracts, CAD versions and changes of the ship date. */
export function OrderPapers({ style: s, past }: { style: Row; past?: StylePast }) {
  return <div className="mg-two">
    <div className="mg-list">{s.purchaseOrders.map((p: Row) => <div key={p.poNumber}><span>PO {p.poNumber}{p.destination ? ` · ${p.destination}` : ''}</span><b>{kg(p.qty)} pcs{p.ccd ? ` · ${fmtDate(p.ccd)}` : ''}</b></div>)}{(past?.ship?.changes || []).map((c, i) => <div key={i}><span>Ship date changed {fmtDate(c.on)}{c.by ? ` · ${c.by}` : ''} · {c.reason}</span><b>{c.cancelled ? 'Cancelled' : c.date ? fmtDate(c.date) : 'CCD kept'}</b></div>)}</div>
    <div className="mg-list">{s.labDips.map((l: Row) => <div key={l.color}><span>Lab dip · {l.color}</span><b>{String(l.status).toLowerCase().replace(/_/g, ' ')}</b></div>)}{s.subcontracts.map((w: Row, i: number) => <div key={i}><span>Sub-contract · {w.workOrderNo}</span><b>{w.subcontractor || w.vendor || ''}</b></div>)}{(past?.cad || []).map((c) => <div key={c.id}><span>CAD version {c.version} · {fmtDate(c.date)}{c.reason ? ` · ${c.reason}` : ''}</span><b>{fmtNum(c.kgDz, 3)} kg/dz · {kg(c.finishKg)} kg</b></div>)}</div>
  </div>;
}

export function TrimsAndSamples({ past }: { past: History }) {
  const { trims, samples } = past;
  if (!trims.length && !samples.length) return <EmptyState title="No trims or samples are entered for this job yet" />;
  return <>
    {trims.length > 0 && <Card title="Trims and accessories"><Table left={2} head={['Item', 'Colour and size', 'Required', 'Received', 'Balance', 'Delivered', 'Unit', 'Quality']}>{trims.map((t) => { const left = Math.max(0, t.need - t.received); return <tr key={t.id}><td className="l">{t.name}</td><td className="l">{[t.colour, t.size].filter(Boolean).join(' · ')}</td><td>{kg(t.need)}</td><td>{kg(t.received)}</td><td style={{ color: left >= 1 ? 'var(--nos-balance)' : undefined }}>{left >= 1 ? kg(left) : ''}</td><td>{kg(t.delivered)}</td><td>{t.unit}</td><td>{t.quality === 'FAIL' ? <Badge tone="balance">Fail</Badge> : t.received ? <Badge tone="done">Pass</Badge> : ''}{t.note && ` ${t.note}`}</td></tr>; })}</Table></Card>}
    {samples.length > 0 && <Card title="Samples"><Table left={2} head={['Sample', 'Colour', 'Pcs', 'Received', 'Due', 'Sewn', 'Delivered', 'Reason of delay']}>{samples.map((r) => <tr key={r.id}><td className="l">{r.types.join(', ')}</td><td className="l">{r.color}</td><td>{r.qty}</td><td>{r.receivedOn && fmtDate(r.receivedOn)}</td><td>{r.dueOn && fmtDate(r.dueOn)}</td><td>{r.sewnQty ? `${r.sewnQty}${r.sewnOn ? ` · ${fmtDate(r.sewnOn)}` : ''}` : ''}</td><td>{r.deliveredQty ? `${r.deliveredQty}${r.deliveredOn ? ` · ${fmtDate(r.deliveredOn)}` : ''}` : ''}</td><td>{r.reason}</td></tr>)}</Table></Card>}
  </>;
}
