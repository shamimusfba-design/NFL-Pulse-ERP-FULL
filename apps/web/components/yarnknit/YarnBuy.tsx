'use client';
import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { isPast, Quick } from '../../lib/quick';
import { sum, YarnCount } from '../../lib/yarn';
import { BuyJob, buyJobs, BuyRow, buySoon, buyWhen } from '../../lib/yarn-buy';
import { Facts, Kpis, SidePanel, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { Button, Card, DataGrid, GridColumn, Info } from '../ui';
import '../merch/merch.css';
import './yarn-buy.css';

const STATUS: StatusMap = { LATE: ['Buy now', 'red'], BUY: ['To buy', 'amber'], MINIMUM: ['Below minimum', 'blue'], COMING: ['On the way', 'blue'], ENOUGH: ['Enough', 'green'], NO_COUNT: ['Count missing', 'amber'] };
const n = (v: number) => fmtNum(Math.round(v)), jobsText = (v: number) => `${n(v)} ${v === 1 ? 'job' : 'jobs'}`, firstJobs = (l: string[]) => (l.length > 1 ? `${l[0]} +${l.length - 1}` : l[0] || '');
const Due = ({ d, today }: { d: string | null; today: string }) => (d ? <span className={isPast(d, today) ? 'yb-late' : undefined}>{fmtDate(d)}</span> : null);
const kgCol = <T,>(key: string, header: string, f: (r: T) => number, width = 100, more: Partial<GridColumn<T>> = {}): GridColumn<T> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f(r)) || null, render: (r) => (f(r) ? n(f(r)) : ''), ...more });

const cols = (today: string): GridColumn<BuyRow>[] => [
  { key: 'code', header: 'Yarn count', width: 130, value: (r) => r.code, render: (r) => <strong>{r.code}</strong> },
  kgCol('forJobs', 'For jobs', (r) => r.forJobs, 95, { band: 'To buy', render: (r) => (r.forJobs ? <strong>{n(r.forJobs)}</strong> : '') }), kgCol('forMinimum', 'For minimum stock', (r) => r.forMinimum, 125, { band: 'To buy' }),
  { key: 'status', header: 'Status', width: 120, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> },
  { key: 'due', header: 'Needed by', width: 100, value: (r) => (r.due ? fmtDate(r.due) : ''), order: (r) => r.due || '9', render: (r) => <Due d={r.due} today={today} /> },
  { key: 'jobs', header: 'Which jobs', width: 165, value: (r) => r.jobs.join(', '), render: (r) => firstJobs(r.jobs) },
  kgCol('need', 'Jobs need', (r) => r.need, 95), kgCol('stock', 'In stock', (r) => r.stock, 95), kgCol('onOrder', 'On order', (r) => r.onOrder, 90),
  kgCol('minimum', 'Minimum stock', (r) => r.minimum, 115, { hiddenByDefault: true }), kgCol('free', 'Free stock', (r) => r.free, 95, { hiddenByDefault: true }), kgCol('notPassed', 'QC not passed', (r) => r.notPassed, 110, { hiddenByDefault: true }), kgCol('overdue', 'Overdue', (r) => r.overdue, 90, { hiddenByDefault: true }),
  { key: 'composition', header: 'Composition', width: 120, hiddenByDefault: true, value: (r) => r.count?.composition }, { key: 'shade', header: 'Shade', width: 80, hiddenByDefault: true, value: (r) => r.count?.shade },
];
const quick = (today: string): Quick<BuyRow>[] => [
  { key: 'late', label: 'Buy now, date passed', tone: 'red', test: (r) => r.status === 'LATE' }, { key: 'soon', label: 'Needed in 14 days', tone: 'amber', test: (r) => buySoon(r, today) }, { key: 'jobs', label: 'All to buy for jobs', tone: 'blue', test: (r) => r.forJobs > 0 },
  { key: 'minimum', label: 'Below minimum stock', tone: 'blue', test: (r) => r.forMinimum > 0 }, { key: 'overdue', label: 'Order overdue', tone: 'red', test: (r) => r.overdue > 0 }, { key: 'enough', label: 'Enough', tone: 'green', test: (r) => r.status === 'ENOUGH' },
];

/** The yarn buyer's page: what to buy for the jobs, how much of it is late, what is on order and in stock; when it is needed and which counts are the largest; then every count. */
export default function YarnBuy({ rows, today, onOpen }: { rows: BuyRow[]; today: string; onOpen: (r: BuyRow) => void }) {
  const fx = useFxScope(), when = buyWhen(rows, today), late = when.find((w) => w.late), buy = rows.filter((r) => r.forJobs), top = buy.slice(0, 6), most = Math.max(1, ...when.map((w) => w.kg)), big = Math.max(1, ...top.map((r) => r.need));
  return <>
    <Kpis items={[
      { label: 'To buy for jobs', value: sum(buy, (r) => r.forJobs), unit: `kg · ${n(buy.length)} ${buy.length === 1 ? 'count' : 'counts'}`, tone: 'blue' }, { label: 'Date already passed', value: late?.kg || 0, unit: `kg · ${jobsText(late?.jobs || 0)}`, tone: 'red' },
      { label: 'On order', value: sum(rows, (r) => r.onOrder), unit: 'kg', tone: 'amber' }, { label: 'In stock', value: sum(rows, (r) => r.stock), unit: 'kg', tone: 'green' },
    ]} />
    {buy.length > 0 && <div className="mh-two" {...fx}>
      <Card title="When the yarn is needed" action={<Info text="Before the planned start of knitting; without a plan, before the last knitting day of the T&A." />}><ul className="mh-bars yb-bars">{when.map((w) => <li key={w.id}><span>{w.name}</span><i><b className={`fx-hbar ${w.late ? 'yb-red' : ''}`} style={{ width: `${(w.kg / most) * 100}%` }} /></i><strong>{n(w.kg)} kg</strong><small>{jobsText(w.jobs)}</small></li>)}</ul></Card>
      <Card title="Largest counts to buy" action={<span className="yb-key"><i className="yb-green" />In stock or on order<i className="yb-amber" />To buy</span>}><ul className="mh-bars yb-bars">{top.map((r) => <li key={r.id}><button type="button" onClick={() => onOpen(r)}>{r.code}</button><i><span className="fx-hbar" style={{ width: `${(r.need / big) * 100}%` }}><b className="yb-green" style={{ width: `${(1 - r.forJobs / r.need) * 100}%` }} /><b className="yb-amber" style={{ width: `${(r.forJobs / r.need) * 100}%` }} /></span></i><strong>{n(r.forJobs)} kg</strong><small>{jobsText(r.jobs.length)}</small></li>)}</ul></Card>
    </div>}
    <DataGrid storageKey="yarn-buy" exportName="yarn-to-buy" rows={rows} quick={quick(today)} columns={cols(today)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No yarn count here" onRowClick={onOpen} />
  </>;
}

export function BuyByJob({ rows, today }: { rows: BuyRow[]; today: string }) {
  const text = (key: keyof BuyJob, header: string, width: number): GridColumn<BuyJob> => ({ key, header, width, value: (r) => r[key] as string }), date = (key: 'due' | 'ccd', header: string): GridColumn<BuyJob> => ({ key, header, width: 100, value: (r) => (r[key] ? fmtDate(r[key]!) : ''), order: (r) => r[key] || '9', ...(key === 'due' && { render: (r: BuyJob) => <Due d={r.due} today={today} /> }) });
  return <DataGrid storageKey="yarn-buy-jobs" exportName="yarn-to-buy-by-job" rows={buyJobs(rows)} rowKey={(r) => r.id} frozenColumns={2} emptyText="Every job has its yarn"
    quick={[{ key: 'late', label: 'Date passed', tone: 'red', test: (r) => isPast(r.due, today) }]}
    columns={[text('buyer', 'Buyer', 110), text('jobNo', 'Job', 155), text('code', 'Yarn count', 135), date('due', 'Needed by'), kgCol('buy', 'To buy', (r: BuyJob) => r.buy), kgCol('need', 'Job needs', (r: BuyJob) => r.need), kgCol('cover', 'In stock for it', (r: BuyJob) => r.cover, 120), text('colours', 'Colour', 200), date('ccd', 'Shipment'), text('merchandiser', 'Merchandiser', 130)]} />;
}

/** One count with its jobs, the first date on top; the requisition starts from here. */
export function BuyPanel({ row, today, onClose, onOrder }: { row: BuyRow; today: string; onClose: () => void; onOrder?: (c: YarnCount) => void }) {
  const kg = (v: number) => (v ? `${n(v)} kg` : ''), jobs = row.count ? buyJobs([row]) : [];
  return <SidePanel title={row.code} onClose={onClose} extra={row.count && onOrder && row.buy > 0 && <Button type="button" variant="primary" onClick={() => onOrder(row.count!)}>+ Requisition</Button>}>
    <Facts rows={[['Status', statusText(STATUS, row.status)], ['To buy for jobs', kg(row.forJobs)], ['To buy for minimum stock', kg(row.forMinimum)], ['Jobs need', kg(row.need)], ['In stock', kg(row.stock)], ['On order', kg(row.onOrder)], ['Minimum stock', kg(row.minimum)]]} />
    {(jobs.length > 0 || !row.count) && <table className="yb-jobs"><thead><tr><th>Buyer</th><th>Job</th><th>Needed by</th><th>{row.count ? 'To buy' : 'Yarn in the program'}</th></tr></thead><tbody>
      {row.count ? jobs.map((j) => <tr key={j.id}><td>{j.buyer}</td><td>{j.jobNo}</td><td><Due d={j.due} today={today} /></td><td>{n(j.buy)} kg</td></tr>) : row.lines.map((l) => <tr key={l.id}><td>{l.buyer}</td><td>{l.jobNo}</td><td><Due d={l.due} today={today} /></td><td>{l.yarnCount || 'Not written'} · {n(l.yarnNeedKg)} kg</td></tr>)}
    </tbody></table>}
  </SidePanel>;
}
