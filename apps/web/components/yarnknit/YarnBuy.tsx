'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { isPast, Quick } from '../../lib/quick';
import { sum, YarnCount } from '../../lib/yarn';
import { BuyJob, buyJobs, BuyRow, buySoon, buyWhen } from '../../lib/yarn-buy';
import { Facts, Field, Kpis, N, Num, SidePanel, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarKey, BarList, Button, Card, DataGrid, GridColumn, Info, useCross } from '../ui';
import '../merch/merch.css';
import './yarn-buy.css';

const STATUS: StatusMap = { LATE: ['Short, date passed', 'red'], BUY: ['Short', 'red'], ORDER: ['To order', 'amber'], MINIMUM: ['Below minimum', 'blue'], COMING: ['On the way', 'blue'], ENOUGH: ['Sufficient', 'green'], NO_COUNT: ['Count missing', 'amber'] };
const n = (v: number) => fmtNum(Math.round(v)), jobsText = (v: number) => `${n(v)} ${v === 1 ? 'job' : 'jobs'}`, firstJobs = (l: string[]) => (l.length > 1 ? `${l[0]} +${l.length - 1}` : l[0] || '');
const Due = ({ d, today }: { d: string | null; today: string }) => (d ? <span className={isPast(d, today) ? 'yb-late' : undefined}>{fmtDate(d)}</span> : null);
const kgCol = <T,>(key: string, header: string, f: (r: T) => number, width = 100, more: Partial<GridColumn<T>> = {}): GridColumn<T> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f(r)) || null, render: (r) => (f(r) ? n(f(r)) : ''), ...more });

const cols = (today: string): GridColumn<BuyRow>[] => [
  { key: 'code', header: 'Yarn count', width: 130, value: (r) => r.code, render: (r) => <strong>{r.code}</strong> },
  { key: 'status', header: 'Status', width: 140, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> },
  { key: 'due', header: 'Needed by', width: 100, value: (r) => (r.due ? fmtDate(r.due) : ''), order: (r) => r.due || '9', render: (r) => <Due d={r.due} today={today} /> },
  { key: 'jobs', header: 'Which jobs', width: 165, value: (r) => r.jobs.join(', '), render: (r) => firstJobs(r.jobs) },
  kgCol('need', 'Need', (r) => r.need, 90, { band: 'Orders' }), kgCol('forJobs', 'Short', (r) => r.forJobs, 90, { band: 'Orders', render: (r) => (r.forJobs ? <strong className="yb-late">{n(r.forJobs)}</strong> : '') }), kgCol('ask', 'Requisition to order', (r) => r.ask, 130, { band: 'Orders' }),
  kgCol('stock', 'Stock', (r) => r.stock, 90, { band: 'In store' }), kgCol('minimum', 'Minimum', (r) => r.minimum, 95, { band: 'In store' }), kgCol('onOrder', 'On order', (r) => r.onOrder, 90, { band: 'Pipeline' }), kgCol('pipeMin', 'Minimum', (r) => r.count?.pipeMin || 0, 95, { band: 'Pipeline' }),
  kgCol('forMinimum', 'To buy for minimum', (r) => r.forMinimum, 125),
  kgCol('free', 'Free stock', (r) => r.free, 95, { hiddenByDefault: true }), kgCol('notPassed', 'QC not passed', (r) => r.notPassed, 110, { hiddenByDefault: true }), kgCol('overdue', 'Overdue', (r) => r.overdue, 90, { hiddenByDefault: true }),
  { key: 'composition', header: 'Composition', width: 120, hiddenByDefault: true, value: (r) => r.count?.composition }, { key: 'shade', header: 'Shade', width: 80, hiddenByDefault: true, value: (r) => r.count?.shade },
];
const quick = (today: string): Quick<BuyRow>[] => [
  { key: 'late', label: 'Short, date passed', tone: 'red', test: (r) => r.status === 'LATE' }, { key: 'soon', label: 'Needed in 14 days', tone: 'amber', test: (r) => buySoon(r, today) }, { key: 'jobs', label: 'Short for orders', tone: 'red', test: (r) => r.forJobs > 0 }, { key: 'ask', label: 'Requisition to order', tone: 'amber', test: (r) => r.ask > 0 },
  { key: 'minimum', label: 'Below minimum', tone: 'blue', test: (r) => r.forMinimum > 0 }, { key: 'overdue', label: 'Order overdue', tone: 'red', test: (r) => r.overdue > 0 }, { key: 'enough', label: 'Sufficient', tone: 'green', test: (r) => r.status === 'ENOUGH' },
];

/** The supply chain's page. Three stocks side by side: the minimum in the store, the minimum in the pipeline, and the orders, each with its own requisition; then every count. */
export default function YarnBuy({ rows, today, all, need, onNeed, counts, count, onCount, onOpen }: { rows: BuyRow[]; today: string; /** the rows of the two charts, each without its own choice */ all: BuyRow[]; need: string; onNeed: (id: string) => void; counts: BuyRow[]; count: string; onCount: (code: string) => void; onOpen: (r: BuyRow) => void }) {
  const buttons = useMemo(() => quick(today), [today]), x = useCross<BuyRow>(buttons), seen = x.rows(rows, 'cards'), when = buyWhen(x.rows(all), today);
  const fx = useFxScope(), late = seen.flatMap((r) => r.lines).filter((l) => l.buy > 0 && isPast(l.due, today)), buy = seen.filter((r) => r.forJobs), top = x.rows(counts).filter((r) => r.forJobs).filter((r, i) => i < 6 || r.code === count);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'In store', value: sum(seen, (r) => r.stock), unit: `kg · minimum ${n(sum(seen, (r) => r.minimum))}`, tone: 'green' }, { label: 'Pipeline', value: sum(seen, (r) => r.onOrder), unit: `kg · minimum ${n(sum(seen, (r) => r.count?.pipeMin || 0))}`, tone: 'blue' },
      { label: 'Requisitions to order', value: sum(seen, (r) => r.ask), unit: 'kg for orders', tone: 'amber', pick: 'ask' }, { label: 'Orders short of yarn', value: sum(buy, (r) => r.forJobs), unit: `kg · ${n(Math.round(sum(late, (l) => l.buy)))} date passed`, tone: 'red', pick: 'jobs' },
    ]} />
    {when.length > 0 && <div className="mh-two" {...fx}>
      <Card title="Short, by the day it is needed" action={<Info text="Before the planned start of knitting; without a plan, before the last knitting day of the T&A." />}><BarList items={when.map((w) => ({ id: w.id, name: w.name, parts: [[w.kg, w.late ? 'red' : 'blue']], value: `${n(w.kg)} kg`, sub: jobsText(w.jobs) }))} picked={need} onPick={onNeed} /></Card>
      <Card title="Counts most short" action={<BarKey items={[['green', 'In stock or on order'], ['red', 'Short']]} />}><BarList items={top.map((r) => ({ id: r.code, name: r.code, parts: [[r.need - r.forJobs, 'green'], [r.forJobs, 'red']], value: `${n(r.forJobs)} kg`, sub: jobsText(r.jobs.length) }))} picked={count} onPick={onCount} empty="Every job has its yarn" /></Card>
    </div>}
    <DataGrid storageKey="yarn-buy" exportName="yarn-to-buy" {...x.table(rows)} columns={cols(today)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No yarn count here" onRowClick={onOpen} />
  </>;
}

export function BuyByJob({ rows, today }: { rows: BuyRow[]; today: string }) {
  const text = (key: keyof BuyJob, header: string, width: number): GridColumn<BuyJob> => ({ key, header, width, value: (r) => r[key] as string }), date = (key: 'due' | 'ccd', header: string): GridColumn<BuyJob> => ({ key, header, width: 100, value: (r) => (r[key] ? fmtDate(r[key]!) : ''), order: (r) => r[key] || '9', ...(key === 'due' && { render: (r: BuyJob) => <Due d={r.due} today={today} /> }) });
  return <DataGrid storageKey="yarn-buy-jobs" exportName="yarn-by-job" rows={buyJobs(rows)} rowKey={(r) => r.id} frozenColumns={2} emptyText="No order takes yarn"
    quick={[{ key: 'short', label: 'Short', tone: 'red', test: (r) => r.buy > 0 }, { key: 'late', label: 'Short, date passed', tone: 'red', test: (r) => r.buy > 0 && isPast(r.due, today) }, { key: 'there', label: 'Yarn is there', tone: 'green', test: (r) => !!r.code && !r.buy }, { key: 'noreq', label: 'No requisition', tone: 'amber', test: (r) => !r.reqNos.length }, { key: 'nocount', label: 'Count missing', tone: 'amber', test: (r) => !r.code }]}
    columns={[text('buyer', 'Buyer', 110), text('jobNo', 'Job', 155), text('code', 'Yarn count', 135), date('due', 'Needed by'), kgCol('need', 'Needs', (r: BuyJob) => r.need), kgCol('cover', 'In stock for it', (r: BuyJob) => r.cover, 120), kgCol('buy', 'Short', (r: BuyJob) => r.buy, 95, { render: (r) => (r.buy ? <strong className="yb-late">{n(r.buy)}</strong> : '') }), { key: 'reqNos', header: 'Requisition', width: 130, value: (r) => r.reqNos.join(', ') || 'None' }, text('colours', 'Colour', 200), date('ccd', 'Shipment'), text('merchandiser', 'Merchandiser', 130)]} />;
}

/** One count with its jobs, the first date on top; the requisition starts from here. */
export function BuyPanel({ row, today, onClose, onOrder, onMinimum }: { row: BuyRow; today: string; onClose: () => void; onOrder?: (c: YarnCount) => void; /** saves the minimum in the store and in the pipeline */ onMinimum?: (code: string, moqKg: number, pipeKg: number) => Promise<unknown> }) {
  const kg = (v: number) => (v ? `${n(v)} kg` : ''), jobs = row.count ? buyJobs([row]) : [], c = row.count, was = [String(c?.moq || 0), String(c?.pipeMin || 0)], [min, setMin] = useState(was), edit = c && onMinimum;
  return <SidePanel title={row.code} onClose={onClose} onSave={edit ? () => onMinimum!(c!.code, N(min[0]), N(min[1])) : undefined} disabled={min.join() === was.join()} saveLabel="Save minimum" extra={c && onOrder && row.forMinimum > 0 && <Button type="button" onClick={() => onOrder(c)}>+ Requisition for minimum</Button>}>
    <Facts rows={[['Status', statusText(STATUS, row.status)], ['Orders need', kg(row.need)], ['Orders short', kg(row.forJobs)], ['Requisition to order', kg(row.ask)], ['In store', kg(row.stock)], ['In store without orders', c && c.baseStock !== c.phys ? `${n(c.baseStock)} kg` : ''], ['Pipeline', kg(row.onOrder)], ['To buy for minimum', kg(row.forMinimum)], ...(edit ? [] : [['Minimum in store', kg(row.minimum)], ['Minimum in pipeline', kg(c?.pipeMin || 0)]] as [string, string][])]} />
    {edit && <><Field label="Minimum in store (kg)"><Num value={min[0]} onText={(v) => setMin([v, min[1]])} /></Field><Field label="Minimum in pipeline (kg)"><Num value={min[1]} onText={(v) => setMin([min[0], v])} /></Field></>}
    {(jobs.length > 0 || !row.count) && <table className="yb-jobs"><thead><tr><th>Buyer</th><th>Job</th><th>Needed by</th><th>{row.count ? 'Needs' : 'Yarn in the program'}</th>{row.count && <th>Short</th>}</tr></thead><tbody>
      {row.count ? jobs.map((j) => <tr key={j.id}><td>{j.buyer}</td><td>{j.jobNo}</td><td><Due d={j.due} today={today} /></td><td>{n(j.need)} kg</td><td>{j.buy ? <span className="yb-late">{n(j.buy)} kg</span> : ''}</td></tr>) : row.lines.map((l) => <tr key={l.id}><td>{l.buyer}</td><td>{l.jobNo}</td><td><Due d={l.due} today={today} /></td><td>{l.yarnCount || 'Not written'} · {n(l.yarnNeedKg)} kg</td></tr>)}
    </tbody></table>}
  </SidePanel>;
}
