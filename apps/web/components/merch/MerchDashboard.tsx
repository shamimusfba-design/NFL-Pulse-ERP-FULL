'use client';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Kpis, LoadError, Tabs, Tools, useLists } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import Shell from '../Shell';
import { Badge, Card, DataGrid, SkeletonTable } from '../ui';
import '../management/management.css';
import type { MerchRow } from './MerchWorkspace';

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAGES = ['Order review', 'CAD / IE work', 'Fabric sheet + TNA', 'With Planning', 'PP sample', 'File handover due', 'Pre-production', 'Size set', 'Thread consumption', 'PP meeting', 'In production'];
const SHORT: Record<string, string> = { 'Order review': 'Review', 'CAD / IE work': 'CAD / IE', 'Fabric sheet + TNA': 'Fabric sheet', 'With Planning': 'Planning', 'File handover due': 'Handover', 'Pre-production': 'Pre-prod.', 'Thread consumption': 'Thread', 'In production': 'Production' };
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

export default function MerchDashboard() {
  const router = useRouter();
  const { data, ready, error, load } = useLists({ jobs: '/merch/bulk/jobs?all=1' });
  const [who, setWho] = useState<'all' | 'mine'>('all'), [measure, setMeasure] = useState<'qty' | 'value'>('qty');
  const all: MerchRow[] = data.jobs?.rows || [], mine = useMemo(() => all.filter((r) => r.mine), [all]), rows = who === 'mine' ? mine : all;
  const today = new Date().toISOString().slice(0, 10), limit = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  const group = (key: (r: MerchRow) => string | null) => { const m = new Map<string, { name: string; jobs: number; qty: number; value: number }>(); for (const r of rows) { const k = key(r); if (!k) continue; const g = m.get(k) || { name: k, jobs: 0, qty: 0, value: 0 }; g.jobs++; g.qty += r.qty; g.value += r.orderValue || 0; m.set(k, g); } return [...m.values()]; };
  const months = group((r) => r.shipDate?.slice(0, 7) || null).sort((a, b) => a.name.localeCompare(b.name)).slice(-12).map((g) => ({ ...g, name: `${MONTHS[Number(g.name.slice(5)) - 1]} ${g.name.slice(2, 4)}` }));
  const top = (list: ReturnType<typeof group>) => list.sort((a, b) => b[measure] - a[measure]).slice(0, 8);
  const buyers = top(group((r) => r.buyer)), people = top(group((r) => r.merchandiser || 'Not given'));
  const stages = group((r) => r.stage).sort((a, b) => STAGES.indexOf(a.name) - STAGES.indexOf(b.name)).map((g) => ({ ...g, name: SHORT[g.name] || g.name }));
  const priced = rows.filter((r) => r.orderValue !== null), value = priced.reduce((a, r) => a + r.orderValue!, 0), pricedQty = priced.reduce((a, r) => a + r.qty, 0);
  const waiting = rows.filter((r) => r.stage !== 'In production' && r.shipDate && r.shipDate <= limit).sort((a, b) => a.shipDate!.localeCompare(b.shipDate!));
  const chart = (title: string, list: any[], key: 'qty' | 'value' | 'jobs' = measure) => (
    <Card title={`${title} (${key === 'value' ? '$' : key === 'jobs' ? 'jobs' : 'pcs'})`}><ResponsiveContainer width="100%" height={230}><BarChart data={list} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={list.length > 6 ? -30 : 0} textAnchor={list.length > 6 ? 'end' : 'middle'} height={list.length > 6 ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={48} /><Tooltip formatter={(v: any) => fmtNum(Math.round(v))} /><Bar {...FX_BAR} dataKey={key} name={key === 'value' ? 'Value $' : key === 'jobs' ? 'Jobs' : 'Pcs'} fill="#2563eb" maxBarSize={44} /></BarChart></ResponsiveContainer></Card>
  );
  return (
    <Shell title="Merchandising">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={8} />}
        {ready && <>
          <Tools><Tabs value={who} onChange={setWho} items={[['all', 'All jobs', all.length], ['mine', 'My jobs', mine.length]]} /><span className="spacer" /><Tabs value={measure} onChange={setMeasure} items={[['qty', 'Pieces'], ['value', 'Value']]} /></Tools>
          <Kpis items={[
            { label: 'Orders', value: rows.reduce((a, r) => a + r.qty, 0), unit: `pcs · ${fmtNum(rows.length)} jobs`, tone: 'blue' }, { label: 'Order value', value: `$${short(value)}`, unit: `${fmtNum(priced.length)} jobs with FOB`, tone: 'green' }, { label: 'Average FOB', value: pricedQty ? `$${(value / pricedQty).toFixed(2)}` : '—', tone: 'green' },
            { label: 'Before production', value: rows.filter((r) => r.stage !== 'In production').length, unit: 'jobs', tone: 'amber' }, { label: 'CCD in 45 days, not in production', value: waiting.filter((r) => r.shipDate! >= today).length, unit: 'jobs', tone: 'red' },
          ]} />
          <div className="mg-two">{chart('Orders by closing month', months)}{chart('Jobs by stage', stages, 'jobs')}{chart('Orders by buyer', buyers)}{chart('Orders by merchandiser', people)}</div>
          <DataGrid storageKey="merch-waiting" exportName="merch-waiting" rows={waiting} rowKey={(r) => r.styleId} emptyText="No job is waiting" onRowClick={(r) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`)} toolbarLeft={<b>CCD near or passed, not in production</b>} columns={[
            { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 150, value: (r) => r.styleNo }, { key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer }, { key: 'merchandiser', header: 'Merchandiser', width: 150, value: (r) => r.merchandiser || '' },
            { key: 'qty', header: 'Order qty', width: 110, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) }, { key: 'ccd', header: 'CCD', width: 100, value: (r) => fmtDate(r.shipDate) }, { key: 'stage', header: 'Stage', width: 170, value: (r) => r.stage, render: (r) => <Badge tone="mid">{r.stage}</Badge> },
          ]} />
        </>}
      </div>
    </Shell>
  );
}
