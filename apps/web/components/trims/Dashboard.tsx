'use client';
import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { FX_BAR, FX_PIE, FxResponsiveContainer } from '../fx';
import { Card, KpiCard } from '../ui';
import { fmtNum } from '../../lib/format';
import { checklistDue, receivedByMonth, shortItems, stockAge, storeSummary, type GroupRow, type InHouseState } from '../../lib/trims-store';
import { Progress, STATE, ShipBadge, type ViewProps } from './shared';

export type JobPreset = 'ALL' | 'IMPORTED' | InHouseState | 'LATE' | 'DUE_7' | 'TO_ACCEPT' | 'CHECKLIST' | 'QC_FAIL' | 'NO_QTY' | 'NO_DATE' | 'TO_CLOSE' | 'CLOSED';

interface Props extends ViewProps {
  showJobs: (preset: JobPreset) => void;
  showTab: (tab: 'RECEIVE' | 'HISTORY' | 'STOCK') => void;
  setBuyer: (buyer: string) => void;
  setMerchandiser: (name: string) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const AGE_COLORS = ['var(--nos-done)', 'var(--nos-required)', 'var(--nos-mid)', 'var(--nos-balance)', 'var(--nos-ink-3)'];

function GroupTable({ rows, name, onPick }: { rows: GroupRow[]; name: string; onPick: (name: string) => void }) {
  const sum = (k: 'jobs' | 'orderQty' | 'inHouse' | 'partial' | 'notReceived' | 'late' | 'shortItems') => rows.reduce((s, r) => s + r[k], 0);
  return (
    <div className="ts-scroll">
      <table className="ts-table" data-no-export="true">
        <thead><tr><th>{name}</th><th>Jobs</th><th>Order pcs</th><th>In-house</th><th>Partial</th><th>Not in-house</th><th>Late</th><th>Items due</th><th>In-house %</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td><button type="button" className="ts-link" onClick={() => onPick(r.name)}>{r.name}</button></td>
              <td>{fmtNum(r.jobs)}</td><td>{fmtNum(r.orderQty)}</td>
              <td className="is-done">{fmtNum(r.inHouse)}</td>
              <td className={r.partial ? 'is-mid' : ''}>{fmtNum(r.partial)}</td>
              <td className={r.notReceived ? 'is-balance' : ''}>{fmtNum(r.notReceived)}</td>
              <td className={r.late ? 'is-balance' : ''}>{fmtNum(r.late)}</td>
              <td>{fmtNum(r.shortItems)}</td>
              <td><Progress done={r.inHouse} total={r.jobs} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td>Total</td><td>{fmtNum(sum('jobs'))}</td><td>{fmtNum(sum('orderQty'))}</td><td>{fmtNum(sum('inHouse'))}</td><td>{fmtNum(sum('partial'))}</td><td>{fmtNum(sum('notReceived'))}</td><td>{fmtNum(sum('late'))}</td><td>{fmtNum(sum('shortItems'))}</td><td><Progress done={sum('inHouse')} total={sum('jobs')} /></td></tr></tfoot>
      </table>
    </div>
  );
}

export default function Dashboard({ data, jobs, shows, today, openJob, showJobs, showTab, setBuyer, setMerchandiser }: Props) {
  const passes = useMemo(() => data.gatePasses.filter((g) => shows(g, g.lines.map((l) => l.itemId))), [data.gatePasses, shows]);
  const s = useMemo(() => storeSummary(jobs, passes, today), [jobs, passes, today]);
  const age = useMemo(() => stockAge(jobs, today), [jobs, today]);
  const months = useMemo(() => receivedByMonth(jobs, today).map((m) => ({ ...m, label: `${MONTHS[Number(m.month.slice(5)) - 1]} ${m.month.slice(2, 4)}` })), [jobs, today]);
  const donut = (['IN_HOUSE', 'PARTIAL', 'NOT_RECEIVED'] as const)
    .map((k) => ({ key: k, name: STATE[k].label, value: { IN_HOUSE: s.inHouse, PARTIAL: s.partial, NOT_RECEIVED: s.notReceived }[k], color: STATE[k].color }))
    .filter((d) => d.value > 0);
  const noQtyItems = s.buyers.reduce((n, b) => n + b.noQtyItems, 0);
  const issuedJobs = new Set(s.issuedToday.map((g) => g.jobNo)).size;

  return (
    <div className="ts-stack">
      <div className="ts-kpis">
        <KpiCard label="Total jobs" value={fmtNum(s.total)} unit="jobs" sub={`${fmtNum(s.orderQty)} pcs`} onClick={() => showJobs('ALL')} />
        <KpiCard label="In-house" value={fmtNum(s.inHouse)} unit="jobs" tone="done" onClick={() => showJobs('IN_HOUSE')} />
        <KpiCard label="Partial in-house" value={fmtNum(s.partial)} unit="jobs" tone="mid" onClick={() => showJobs('PARTIAL')} />
        <KpiCard label="Not in-house" value={fmtNum(s.notReceived)} unit="jobs" tone="balance" onClick={() => showJobs('NOT_RECEIVED')} />
        <KpiCard label="T&A late" value={fmtNum(s.late)} unit="jobs" tone="balance" sub={`${fmtNum(s.due7.length)} due in 7 days`} onClick={() => showJobs('LATE')} />
        <KpiCard label="Checklist due" value={fmtNum(s.checklistDue)} unit="jobs" tone="mid" sub={`${fmtNum(noQtyItems)} items without quantity`} onClick={() => showJobs(s.checklistDue ? 'CHECKLIST' : 'NO_QTY')} />
        <KpiCard label="Received today" value={fmtNum(s.receivedToday.length)} unit="jobs" tone="plan" onClick={() => showTab('HISTORY')} />
        <KpiCard label="Issued today" value={fmtNum(issuedJobs)} unit="jobs" tone="plan" onClick={() => showTab('HISTORY')} />
      </div>

      <div className="ts-charts">
        <Card title="Jobs in-house">
          <div className="ts-donut">
            <div>
              <FxResponsiveContainer width="100%" height={190}>
                <PieChart>
                  <Pie {...FX_PIE} data={donut} dataKey="value" nameKey="name" innerRadius={54} outerRadius={78} paddingAngle={2} style={{ cursor: 'pointer' }} onClick={(_, i) => donut[i] && showJobs(donut[i].key)}>
                    {donut.map((d) => <Cell key={d.key} fill={d.color} />)}
                  </Pie>
                  <Tooltip formatter={(v) => `${fmtNum(Number(v))} jobs`} />
                </PieChart>
              </FxResponsiveContainer>
              <strong>{fmtNum(s.total)}<small>jobs</small></strong>
            </div>
            <ul>{donut.map((d) => <li key={d.key}><i style={{ background: d.color }} /><button type="button" className="ts-link" onClick={() => showJobs(d.key)}>{d.name}</button><b>{fmtNum(d.value)}</b></li>)}</ul>
          </div>
        </Card>
        <Card title="Items received by month">
          <FxResponsiveContainer width="100%" height={190}>
            <BarChart data={months} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--nos-line)" />
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 12, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip formatter={(v) => [`${fmtNum(Number(v))} items`, 'Received']} />
              <Bar {...FX_BAR} dataKey="lines" fill="#2563EB" />
            </BarChart>
          </FxResponsiveContainer>
        </Card>
        <Card title="Stock age" action={<button type="button" className="nos-link" onClick={() => showTab('STOCK')}>Stock</button>}>
          <ul className="ts-age">
            {age.map((a, i) => (
              <li key={a.label}>
                <span>{a.label}</span>
                <div><i style={{ width: `${(a.lines / Math.max(1, ...age.map((x) => x.lines))) * 100}%`, background: AGE_COLORS[i] }} /></div>
                <b>{fmtNum(a.lines)} items</b><small>{fmtNum(a.jobs)} jobs</small>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Buyers"><GroupTable rows={s.buyers} name="Buyer" onPick={setBuyer} /></Card>
      <div className="ts-two">
        <Card title="Merchandisers"><GroupTable rows={s.merchandisers} name="Merchandiser" onPick={setMerchandiser} /></Card>
        <Card title="Shipment urgent, trims not in-house" action={<button type="button" className="nos-link" onClick={() => showJobs(s.due7.length ? 'DUE_7' : 'LATE')}>All {fmtNum(s.urgent.length)}</button>}>
          <div className="ts-urgent">
            {[...s.due7, ...s.urgent.filter((j) => !s.due7.includes(j))].slice(0, 40).map((j) => (
              <button key={j.id} type="button" onClick={() => openJob(j.id)}>
                <span>{j.buyer}</span><strong>{j.jobNo}</strong><span>{shortItems(j).length > 0 ? `${shortItems(j).length} due` : checklistDue(j) ? 'No checklist' : 'No quantity'}</span><ShipBadge job={j} today={today} />
              </button>
            ))}
            {s.urgent.length === 0 && <p className="ts-none">None</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
