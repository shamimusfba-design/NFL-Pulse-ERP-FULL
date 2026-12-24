'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate, fmtNum } from '../../lib/format';
import { avgFob, By, isComing, merchReport, MerchRow, needs, Report, STAGE_SHORT, valueOf } from '../../lib/merch';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools, useLists } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import '../management/management.css';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Card, DataGrid, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { JobPanel } from './JobPanel';
import MerchBoard from './MerchBoard';
import { useMerchFilter } from './parts';

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' }, NAME: Record<By, string> = { month: 'Month', buyer: 'Buyer', merch: 'Merchandiser', stage: 'Stage' };
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));
type Measure = 'qty' | 'value' | 'jobs';

export default function MerchDashboard() { return <Shell title="Merchandising"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ jobs: '/merch/bulk/jobs?all=1' }), today = todayDhaka();
  const [tab, setTab] = useState<'board' | 'report'>('board'), [who, setWho] = useState<'all' | 'mine'>('all'), [open, setOpen] = useState<string | null>(null), [flow, setFlow] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const all: MerchRow[] = data.jobs?.rows || [], mine = useMemo(() => all.filter((r) => r.mine), [all]), f = useMerchFilter(who === 'mine' ? mine : all, today);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const done = (t: string) => { toast(t); load(); };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['report', 'Report']]} /><span className="spacer" />{mine.length > 0 && <Tabs value={who} onChange={setWho} items={[['all', 'All jobs', all.length], ['mine', 'My jobs', mine.length]]} />}</Tools>
      {f.bar}
      {tab === 'board' ? <MerchBoard rows={f.shown} today={today} period={fmtDate(today)} filter={f.filter} setFilter={f.setFilter} filters={f.selects} found={f.on} need={f.need} onJob={(r) => setOpen(r.styleId)} /> : <ReportTab rows={f.shown} today={today} />}
      {open && !flow && <JobPanel key={open} styleId={open} onClose={() => setOpen(null)} onChanged={done} onWorkflow={() => setFlow(open)} />}
      {flow && <JobWorkflowPanel key={flow} styleId={flow} onClose={() => setFlow(null)} onChanged={done} />}
    </div>
  );
}

function ReportTab({ rows, today }: { rows: MerchRow[]; today: string }) {
  const [by, setBy] = useState<By>('month'), [measure, setMeasure] = useState<Measure>('qty'), list = useMemo(() => merchReport(rows, by, today), [rows, by, today]);
  const coming = rows.filter((r) => isComing(r, today)), near = coming.filter((r) => needs(r, 'near', today)), price = avgFob(rows), unit = measure === 'value' ? '$' : measure === 'jobs' ? 'jobs' : 'pcs';
  const bars = (l: Report[], b: By) => (b === 'month' ? l.filter((x) => x.id !== 'none').slice(-12) : b === 'stage' ? l : [...l].sort((x, y) => y[measure] - x[measure]).slice(0, 10)).map((x) => ({ ...x, name: STAGE_SHORT[x.name] || x.name }));
  const chart = (b: By, l: ReturnType<typeof bars>) => <Card key={b} title={`${b === 'month' ? 'Ship month' : NAME[b]}, ${unit}`}><ResponsiveContainer width="100%" height={230}><BarChart data={l} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={l.length > 6 ? -30 : 0} textAnchor={l.length > 6 ? 'end' : 'middle'} height={l.length > 6 ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={48} /><Tooltip formatter={(v) => `${fmtNum(Math.round(Number(v)))} ${unit}`} /><Bar {...FX_BAR} dataKey={measure} name={NAME[b]} fill="#2563eb" maxBarSize={44} /></BarChart></ResponsiveContainer></Card>;
  const n = (key: keyof Report, header: string, u: string, width = 110) => ({ key: String(key), header, width, numeric: true, total: true, unit: u, value: (r: Report) => Math.round(Number(r[key])) || null, render: (r: Report) => (Number(r[key]) ? fmtNum(Math.round(Number(r[key]))) : '') });
  return (
    <>
      <Kpis items={[{ label: 'Orders', value: sum(rows, (r) => r.qty), unit: `pcs · ${fmtNum(rows.length)} jobs`, tone: 'blue' }, { label: 'Order value', value: valueOf(rows) ? `$${short(valueOf(rows))}` : '—', unit: `${fmtNum(rows.filter((r) => r.orderValue !== null).length)} jobs with FOB`, tone: 'green' }, { label: 'Average FOB', value: price === null ? '—' : `$${price.toFixed(2)}`, tone: 'green' }, { label: 'Still to ship', value: coming.length, unit: 'jobs', tone: 'amber' }, { label: 'Ship in 45 days, not in production', value: near.length, unit: 'jobs', tone: 'red' }]} />
      <Tools><Tabs value={by} onChange={setBy} items={(['month', 'buyer', 'merch', 'stage'] as By[]).map((b) => [b, NAME[b]])} /><span className="spacer" /><Tabs value={measure} onChange={setMeasure} items={[['qty', 'Pieces'], ['value', 'Value'], ['jobs', 'Jobs']]} /></Tools>
      <div className="mg-two">{(['month', 'buyer', 'merch', 'stage'] as By[]).filter((b) => b === by || b === (by === 'month' ? 'buyer' : 'month')).sort((a, b) => Number(b === by) - Number(a === by)).map((b) => chart(b, bars(b === by ? list : merchReport(rows, b, today), b)))}</div>
      <DataGrid storageKey={`merch-report-${by}`} exportName={`orders-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText="No orders here" columns={[
        { key: 'name', header: NAME[by], width: 180, value: (r) => r.name }, n('jobs', 'Jobs', 'jobs', 80), n('qty', 'Order qty', 'pcs'), { ...n('value', 'Value $', '$', 120) }, { key: 'avg', header: 'Avg FOB $', width: 100, numeric: true, decimals: 2, value: (r) => r.avg, render: (r) => (r.avg === null ? '' : r.avg.toFixed(2)) },
        n('shipped', 'Shipped', 'pcs'), n('left', 'Left to ship', 'pcs'), n('near', 'Ship soon', 'jobs', 100), n('passed', 'Date passed', 'jobs', 110), n('sizeless', 'No colour / size', 'jobs', 130),
      ]} />
    </>
  );
}
