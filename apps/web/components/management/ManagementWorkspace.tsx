'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bar as RBar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { TASK_MODULE } from '../../lib/task-modules';
import { paleOf, rowOf, toggle } from '../../lib/cross-filter';
import { shown } from '../../lib/dashboard-parts';
import { fmtDate, fmtDay } from '../../lib/format';
import { isOpen, toShip } from '../../lib/jobs';
import { LIMIT } from '../../lib/limits';
import { fabricDue, notDone } from '../../lib/quick';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { kg, Kpis, LoadError, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import MerchFigures from '../merch/MerchFigures';
import Shell from '../Shell';
import { Card, DataGrid, Info } from '../ui';
import { useTaOver } from '../planning/TaSelect';
import DashFilters, { DashFilter, filterOn, filterQuery, NO_FILTER } from './DashFilters';
import JobsWorkspace from './JobsWorkspace';
import { JOB_COLUMNS, jobQuick, JobRow, STAGE, STAGE_ORDER } from './jobs';
import './management.css';

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const k = (v: unknown) => (Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : String(v));
const month = (m: string) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const SHORT: Record<string, string> = { NOT_STARTED: 'To start', FABRIC_READY: 'Fabric in', PART_SHIPPED: 'Part ship' };

/** Owner's screen: orders, material, floor, quality and what waits for a decision, all from the departments' own entries. */
export default function ManagementWorkspace({ title }: { title: string }) {
  const router = useRouter();
  const [filter, setFilter] = useScreenState<DashFilter>('ManagementWorkspace.filter', NO_FILTER), [part, setPart] = useScreenState<'factory' | 'orders'>('ManagementWorkspace.part', 'factory'), query = filterQuery(filter), { data, ready, error, load } = useLists({ o: `/management/overview${query ? `?${query}` : ''}` });
  const o = data.o;
  const over = useTaOver<JobRow>('');
  const jobs: JobRow[] = o?.jobs || [];
  const list = useMemo(() => [...jobs].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9')), [jobs]);
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
  const f = o?.fabric || {}, w = o?.wip || {};
  const seq: [string, number, string, string, string][] = [
    ['Yarn stock', f.yarnStock, 'kg', '/modules/yarn-store', 'green'], ['Yarn on order', f.yarnOnOrder, 'kg', '/modules/yarn', 'blue'], ['To knit', f.toKnit, 'kg', '/modules/knitting', 'red'], ['Greige stock', f.greigeStock, 'kg', '/modules/greige-store', 'green'], ['To come from dyeing', f.toDye, 'kg', '/modules/dyeing/entry', 'red'], ['Finished fabric', f.finishedStock, 'kg', '/modules/finished-fabric/entry', 'green'],
    ['In cutting', w.inCutting, 'pcs', '/modules/cutting/entry', 'blue'], ['Print and embroidery', (w.atPrint || 0) + (w.atEmb || 0), 'pcs', '/modules/printing', 'amber'], ['Sewing WIP', w.sewingWip, 'pcs', '/modules/sewing/entry', 'amber'], ['Packing WIP', w.packingWip, 'pcs', '/modules/finishing', 'amber'], ['Packed stock', w.packedStock, 'pcs', '/modules/shipment', 'green'],
  ];
  const stages = STAGE_ORDER.filter((s) => s !== 'SHIPPED').map((s) => ({ name: SHORT[s] || statusText(STAGE, s), qty: o?.stages.find((x: any) => x.stage === s)?.qty || 0 }));
  const months = (o?.months || []).map((m: any) => ({ key: m.name, name: month(m.name), shipped: m.shipped, left: Math.max(0, m.order - m.shipped) }));
  const buyers = (o?.buyers || []).slice(0, 10).map((b: any) => ({ name: b.name, shipped: b.shipped, left: Math.max(0, b.order - b.shipped) }));
  const waiting: { name: string; href: string; count: number; oldest: string | null }[] = [];
  for (const t of o?.waiting || []) {
    const [name, href] = TASK_MODULE[t.module] || [t.module, '/my-pending-work'], same = waiting.find((x) => x.name === name);
    if (same) { same.count += t.count; if (t.oldest && (!same.oldest || t.oldest < same.oldest)) same.oldest = t.oldest; } else waiting.push({ name, href, count: t.count, oldest: t.oldest });
  }
  // Shipments of the coming days and what they still wait for. Trims are not here: the store's receipts are not kept by job on the server.
  const coming = jobs.filter((j) => isOpen(j) && j.daysLeft !== null && j.daysLeft >= 0 && j.daysLeft <= LIMIT.nearDays), pcsOf = (l: JobRow[]) => l.reduce((a, j) => a + toShip(j), 0), uncut = coming.filter((j) => notDone(j.CUT, j.orderQty)), noFabric = uncut.filter((j) => fabricDue(j.fabricPct)), unsewn = coming.filter((j) => !j.SEW);
  const pickMonth = (m: string) => setFilter(toggle(filter, 'period', m));
  const see = (id: string) => shown('ALL', id), both = see('main.figures'), at = both ? part : 'factory';
  // The company-wide figures are for management; other staff get the job list.
  if (/management dashboard is not allowed/i.test(error)) return <JobsWorkspace title={title} />;
  return (
    <Shell title={title}>
      <div className="fl-page">
        <DashFilters value={filter} onChange={setFilter} choices={o?.choices} month={o?.month} />
        {o && (both || filterOn(filter)) && <Tools>{both && <Tabs value={part} onChange={setPart} items={[['factory', 'Factory overview'], ['orders', 'Orders, value, quota and CM']]} />}{at === 'factory' && filterOn(filter) && (see('main.stock') || see('main.waiting')) && <Info text="Fabric in kg and the waiting work are of the whole company: the filter does not narrow them." />}</Tools>}
        <LoadError error={error} retry={load} />
        {at === 'orders' && <MerchFigures filter={filter} onFilter={setFilter} />}
        {at === 'factory' && o && <>
          {see('main.orders') && <Kpis items={[{ label: `Open orders, ${kg(o.orders.jobs)} jobs`, value: o.orders.qty, unit: 'pcs', tone: 'blue' }, { label: `Closing in 30 days, ${kg(o.orders.soonJobs)} jobs`, value: o.orders.soonQty, unit: 'pcs', tone: 'amber' }, { label: `CCD passed, not shipped, ${kg(o.orders.lateJobs)} jobs`, value: o.orders.lateQty, unit: 'pcs', tone: 'red' }, { label: 'Shipped', value: o.orders.shippedQty, unit: 'pcs', tone: 'green' }, { label: 'DHU, 14 days', value: pct(o.quality.dhu), tone: 'amber' }, { label: 'OQL, 14 days', value: pct(o.quality.oql), tone: 'red' }]} />}
          {see('main.ready') && <Card title={`Shipment in the next ${LIMIT.nearDays} days: what it still waits for`}><Kpis items={[{ label: `To ship, ${kg(coming.length)} jobs`, value: pcsOf(coming), unit: 'pcs', tone: 'blue' }, { label: `Fabric not in, ${kg(noFabric.length)} jobs`, value: pcsOf(noFabric), unit: 'pcs', tone: noFabric.length ? 'red' : 'green' }, { label: `Cutting not finished, ${kg(uncut.length)} jobs`, value: pcsOf(uncut), unit: 'pcs', tone: uncut.length ? 'amber' : 'green' }, { label: `Sewing not started, ${kg(unsewn.length)} jobs`, value: pcsOf(unsewn), unit: 'pcs', tone: unsewn.length ? 'red' : 'green' }]} /></Card>}
          {see('main.stock') && <div className="mg-seq">{seq.map(([label, v, unit, href, tone]) => <Link key={label} href={href} className={`fl-${tone}`}><span>{label}</span><strong data-fx-count>{kg(v)}</strong><small>{unit}</small></Link>)}</div>}
          <div className="mg-two">
            {see('main.months') && <Card title="Orders by closing month (pcs)"><ResponsiveContainer width="100%" height={230}><BarChart data={months} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={k} width={48} /><Tooltip formatter={(v) => kg(v)} /><Legend wrapperStyle={{ fontSize: 12 }} /><RBar {...FX_BAR} stackId="a" dataKey="shipped" name="Shipped" fill="#16a34a" maxBarSize={48} onClick={(e: any) => pickMonth(rowOf(e).key)}>{months.map((x: any) => <Cell key={x.key} {...paleOf(filter, 'period', x.key)} />)}</RBar><RBar {...FX_BAR} stackId="a" dataKey="left" name="To ship" fill="#2563eb" maxBarSize={48} onClick={(e: any) => pickMonth(rowOf(e).key)}>{months.map((x: any) => <Cell key={x.key} {...paleOf(filter, 'period', x.key)} />)}</RBar></BarChart></ResponsiveContainer></Card>}
            {see('main.stages') && <Card title="Open orders by stage (pcs)"><ResponsiveContainer width="100%" height={230}><BarChart data={stages} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={k} width={48} /><Tooltip formatter={(v) => kg(v)} /><RBar {...FX_BAR} dataKey="qty" name="Open orders" fill="#d97706" maxBarSize={44} /></BarChart></ResponsiveContainer></Card>}
            {see('main.production') && <Card title="Production, last 14 days (pcs)"><ResponsiveContainer width="100%" height={230}><LineChart data={o.trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="date" tick={axis} tickLine={false} axisLine={false} tickFormatter={(d) => fmtDay(d)} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={k} width={48} /><Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => kg(v)} /><Legend wrapperStyle={{ fontSize: 12 }} /><Line {...FX_SERIES} dataKey="CUT" name="Cutting" stroke="#2563eb" strokeWidth={2} dot={false} /><Line {...FX_SERIES} dataKey="SEW" name="Sewing" stroke="#d97706" strokeWidth={2} dot={false} /><Line {...FX_SERIES} dataKey="PACK" name="Packing" stroke="#7c3aed" strokeWidth={2} dot={false} /><Line {...FX_SERIES} dataKey="SHIP" name="Shipment" stroke="#16a34a" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></Card>}
            {see('main.buyers') && <Card title="Orders by buyer (pcs)"><ResponsiveContainer width="100%" height={230}><BarChart data={buyers} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={k} width={48} /><Tooltip formatter={(v) => kg(v)} /><Legend wrapperStyle={{ fontSize: 12 }} /><RBar {...FX_BAR} stackId="a" dataKey="shipped" name="Shipped" fill="#16a34a" maxBarSize={40} onClick={(e: any) => setFilter(toggle(filter, 'buyer', rowOf(e).name))}>{buyers.map((x: any) => <Cell key={x.name} {...paleOf(filter, 'buyer', x.name)} />)}</RBar><RBar {...FX_BAR} stackId="a" dataKey="left" name="To ship" fill="#2563eb" maxBarSize={40} onClick={(e: any) => setFilter(toggle(filter, 'buyer', rowOf(e).name))}>{buyers.map((x: any) => <Cell key={x.name} {...paleOf(filter, 'buyer', x.name)} />)}</RBar></BarChart></ResponsiveContainer></Card>}
          </div>
          {see('main.waiting') && waiting.length > 0 && <Card title="Waiting for work or approval"><div className="mg-list mg-cols">{waiting.map((t) => <Link key={t.name} href={t.href}><span>{t.name}{t.oldest ? ` · oldest ${fmtDate(t.oldest)}` : ''}</span><b>{t.count}</b></Link>)}</div></Card>}
        </>}
        {at === 'factory' && see('main.jobs') && <DataGrid key={filter.period ? 'month' : 'all'} storageKey="management-jobs" exportName="jobs" rows={list} columns={JOB_COLUMNS} rowKey={(r) => r.id} loading={!ready && !error} emptyText="No jobs here" onRowClick={(r) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`)} quick={jobQuick(over)} quickStart={filter.period ? '' : '30'} />}
      </div>
    </Shell>
  );
}
