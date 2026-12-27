'use client';
import Link from 'next/link';
import React, { useMemo } from 'react';
import { fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { daysTo, isComing, MerchRow } from '../../lib/merch';
import { byStage, monthLines, MonthLine, stuckBy, withBuyer } from '../../lib/merch-home';
import { dueFor, stuckElsewhere, TrackRow, TrackTask } from '../../lib/tracking';
import { sum } from '../../lib/yarn';
import { shown } from '../../lib/dashboard-parts';
import { Kpis } from '../fabric/kit';
import { useFxScope } from '../fx';
import { Card, DataGrid, GridColumn } from '../ui';
import './merch.css';

export type TrackData = { today: string; section: string | null; all: boolean; stages: string[]; tasks: TrackTask[]; rows: TrackRow[] };
const money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${fmtNum(Math.round(v / 1000))}k` : `$${fmtNum(Math.round(v))}`);

/** What a merchandiser follows, on one page: orders in hand, own work that is due, where the jobs wait, and orders against shipments by month. */
export default function MerchHome({ t, jobs }: { t: TrackData; jobs: MerchRow[] }) {
  const today = t.today, rows = useMemo(() => t.rows.filter((r) => r.styleId), [t]), open = useMemo(() => jobs.filter((r) => isComing(r, today)), [jobs, today]);
  const stages = useMemo(() => byStage(t.rows, t.tasks, t.stages), [t]), stuck = useMemo(() => stuckBy(t.rows, t.tasks), [t]), months = useMemo(() => monthLines(jobs, today), [jobs, today]);
  const priced = open.filter((r) => r.orderValue !== null), value = sum(priced, (r) => r.orderValue || 0), soon = open.filter((r) => (daysTo(r.shipDate, today) ?? 999) <= LIMIT.nearDays), most = Math.max(1, ...stages.map((s) => s.jobs)), fx = useFxScope();
  const n = (key: keyof MonthLine, header: string, unit: string, band: string, width = 110): GridColumn<MonthLine> => ({ key: String(key), header, band, width, numeric: true, total: true, unit, value: (r) => Math.round(Number(r[key])) || null, render: (r) => (Number(r[key]) ? fmtNum(Math.round(Number(r[key]))) : '') });
  const see = (id: string) => shown(t.all ? 'ALL' : 'OWN', id);
  return (
    <>
      {see('work.kpis') && <Kpis items={[
        { label: 'Orders in hand', value: sum(rows, (r) => r.qty), unit: `pcs · ${fmtNum(rows.length)} jobs`, tone: 'blue' },
        ...(priced.length ? [{ label: 'Order value', value: money(value), unit: `${fmtNum(open.length - priced.length)} jobs without FOB`, tone: 'green' as const }] : []),
        ...(t.section ? [{ label: 'My work due', value: t.rows.filter((r) => dueFor(r, t.tasks, t.section).length).length, unit: 'jobs', tone: 'amber' as const }] : []),
        { label: t.section ? 'Delayed at other sections' : 'Delayed', value: t.rows.filter((r) => stuckElsewhere(r, t.tasks, t.section)).length, unit: 'jobs', tone: 'red' },
        { label: 'Waiting for the buyer', value: t.rows.filter((r) => withBuyer(r, t.tasks)).length, unit: 'jobs', tone: 'amber' },
        { label: `Ship in ${LIMIT.nearDays} days`, value: sum(soon, (r) => r.qty), unit: `pcs · ${fmtNum(soon.length)} jobs`, tone: 'blue' },
      ]} />}
      <div className="mh-two" {...fx}>
        {see('work.stages') && <Card title="Jobs by stage" action={<Link className="nos-btn nos-btn-sm" href="/modules/order-tracking">Order Tracking</Link>}>
          <ul className="mh-bars">{stages.map((s) => <li key={s.stage}><span>{s.stage}</span><i><b className="fx-hbar" style={{ width: `${(s.jobs / most) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em className={s.late ? 'mj-bad' : undefined}>{s.late ? `${fmtNum(s.late)} delayed` : ''}</em></li>)}</ul>
        </Card>}
        {see('work.stuck') && <Card title="Delayed jobs by section">
          {stuck.length ? <ul className="mh-bars mh-stuck">{stuck.map((s) => <li key={s.owner}><span>{s.owner}</span><i><b className="fx-hbar" style={{ width: `${(s.jobs / stuck[0].jobs) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em>up to {fmtNum(s.worst)} days late</em></li>)}</ul> : <p className="mh-none">No job is late</p>}
        </Card>}
      </div>
      {see('work.months') && <DataGrid storageKey="merch-home-months" exportName="orders-and-shipments-by-month" rows={months} rowKey={(r) => r.id} emptyText="No order this year" columns={[
        { key: 'name', header: 'Month', width: 110, value: (r) => r.name, order: (r) => r.id },
        n('inJobs', 'Jobs', 'jobs', 'Orders received', 80), n('inQty', 'Pieces', 'pcs', 'Orders received'), ...(priced.length ? [n('inValue', 'Value $', '$', 'Orders received', 120)] : []),
        n('dueJobs', 'Jobs', 'jobs', 'Shipment due', 80), n('dueQty', 'Pieces', 'pcs', 'Shipment due'), ...(priced.length ? [n('dueValue', 'Value $', '$', 'Shipment due', 120)] : []), n('shipped', 'Shipped', 'pcs', 'Shipment due'), n('left', 'Left to ship', 'pcs', 'Shipment due', 120),
      ]} />}
    </>
  );
}
