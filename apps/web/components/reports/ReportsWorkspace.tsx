'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { PROCESS, PROCESSES, todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { DataGrid, GridColumn, SkeletonTable } from '../ui';
import '../management/management.css';
import { AMBER, BLUE, Chart, GREEN, RED, sumBy } from './charts';

export type ReportId = 'production' | 'quality' | 'lead-time';
type R = Record<string, any>;
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
const red = (on: boolean, v: React.ReactNode) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{v}</span>;
const num = (key: string, header: string, width = 95, total = true): GridColumn<R> => ({ key, header, width, numeric: true, total, value: (r) => r[key], render: (r) => (r[key] === null || r[key] === undefined ? '' : fmtNum(r[key])) });
const date = (key: string, header: string, width = 95): GridColumn<R> => ({ key, header, width, value: (r) => fmtDate(r[key]) });
const job: GridColumn<R>[] = [{ key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }];
const average = (rows: R[], key: string) => { const v = rows.map((r) => r[key]).filter((x) => x !== null && x !== undefined && x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const LEAD: [string, string][] = [['sheetToCut', 'Fabric sheet to cut'], ['cutToInput', 'Cut to input'], ['inputToOutput', 'Input to output'], ['sewToPack', 'Sewing to packing'], ['cutToShip', 'Cut to shipment']];

export default function ReportsWorkspace({ report = 'production', title = 'Reports' }: { report?: ReportId; title?: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<ReportId>(report), [from, setFrom] = useState(todayDhaka(-29)), [to, setTo] = useState(todayDhaka()), [data, setData] = useState<{ tab: ReportId; d: any } | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const d = await api(`/management/reports/${tab}${tab === 'lead-time' ? '' : `?from=${from}&to=${to}`}`); if (!Array.isArray(tab === 'lead-time' ? d : d?.rows)) throw new Error('The ERP server is not connected'); setData({ tab, d }); setError(''); } catch (e: any) { setError(e.message); }
  }, [tab, from, to]);
  useEffect(() => { load(); }, [load]);
  const d = data?.tab === tab ? data.d : null;
  return (
    <Shell title={title}>
      <div className="fl-page">
        <Tools><Tabs value={tab} onChange={setTab} items={[['production', 'Production'], ['quality', 'Quality'], ['lead-time', 'Lead time']]} /><span className="spacer" />{tab !== 'lead-time' && <><input className="fl-input" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={{ width: 145 }} /><input className="fl-input" type="date" aria-label="To" value={to} min={from} max={todayDhaka()} onChange={(e) => e.target.value && setTo(e.target.value)} style={{ width: 145 }} /></>}</Tools>
        <LoadError error={error} retry={load} />
        {!d && !error && <SkeletonTable rows={8} />}
        {d && tab === 'production' && <Production rows={d.rows} />}
        {d && tab === 'quality' && <Quality d={d} open={(j) => router.push(`/jobs/${encodeURIComponent(j)}`)} />}
        {d && tab === 'lead-time' && <LeadTime rows={d} open={(j) => router.push(`/jobs/${encodeURIComponent(j)}`)} />}
      </div>
    </Shell>
  );
}

function Production({ rows }: { rows: R[] }) {
  const sum = (k: string) => rows.reduce((a, r) => a + r[k], 0), days = sumBy(rows, (r) => r.date, { CUT: (r) => r.CUT, SEW: (r) => r.SEW, SHIP: (r) => r.SHIP }, 400).sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ ...x, name: fmtDate(x.name).slice(0, 5) }));
  const good = PROCESSES.filter((p) => PROCESS[p].reject).reduce((a, p) => a + sum(p), 0);
  return <>
    <Kpis items={[{ label: 'Cut', value: sum('CUT'), unit: 'pcs', tone: 'blue' }, { label: 'Input', value: sum('INPUT'), unit: 'pcs', tone: 'blue' }, { label: 'Sewn', value: sum('SEW'), unit: 'pcs', tone: 'green' }, { label: 'Packed', value: sum('PACK'), unit: 'pcs', tone: 'green' }, { label: 'Shipped', value: sum('SHIP'), unit: 'pcs', tone: 'green' }, { label: 'Reject', value: good ? pct((sum('reject') / (good + sum('reject'))) * 100) : '—', tone: 'red' }]} />
    {rows.length > 0 && <div className="mg-two"><Chart title="By day (pcs)" line data={days} series={[['CUT', 'Cut', BLUE], ['SEW', 'Sewn', AMBER], ['SHIP', 'Shipped', GREEN]]} /><Chart title="By buyer (pcs)" data={sumBy(rows, (r) => r.buyer, { SEW: (r) => r.SEW, SHIP: (r) => r.SHIP })} series={[['SEW', 'Sewn', AMBER], ['SHIP', 'Shipped', GREEN]]} /></div>}
    <DataGrid storageKey="report-production" exportName="production-report" rows={rows} rowKey={(r) => r.id} emptyText="No entries on these days" columns={[date('date', 'Date'), { key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer }, ...PROCESSES.map((p) => num(p, PROCESS[p].label, 125)), num('reject', 'Reject', 90)]} />
  </>;
}

function Quality({ d, open }: { d: any; open: (job: string) => void }) {
  const rows: R[] = d.rows, audits = rows.reduce((a, r) => a + r.audits, 0), failed = rows.reduce((a, r) => a + r.failed, 0);
  return <>
    <Kpis items={[{ label: 'DHU', value: pct(d.dhu), tone: 'red' }, { label: 'OQL', value: pct(d.oql), tone: 'red' }, { label: 'Checked', value: rows.reduce((a, r) => a + r.checked, 0), unit: 'pcs', tone: 'blue' }, { label: 'Final audits', value: audits, unit: failed ? `${failed} failed` : '', tone: 'green' }, { label: 'Rejected', value: rows.reduce((a, r) => a + r.reject, 0), unit: 'pcs', tone: 'red' }]} />
    {(d.days.length > 0 || d.defects.length > 0) && <div className="mg-two"><Chart title="DHU by day (%)" line data={d.days.map((x: any) => ({ name: fmtDate(x.date).slice(0, 5), dhu: x.dhu }))} series={[['dhu', 'DHU', RED]]} /><Chart title="Defects found most" data={d.defects} series={[['qty', 'Defects', RED]]} /></div>}
    <DataGrid storageKey="report-quality" exportName="quality-report" rows={rows} rowKey={(r) => r.id} frozenColumns={2} emptyText="No checks on these days" onRowClick={(r) => open(r.jobNo)} columns={[...job, num('checked', 'Checked'), num('defects', 'Defects'), { key: 'dhu', header: 'DHU %', width: 85, numeric: true, decimals: 1, value: (r) => r.dhu }, { key: 'topDefect', header: 'Main defect', width: 150, value: (r) => r.topDefect || '' }, num('audits', 'Audits', 80), { ...num('failed', 'Failed', 80), render: (r) => red(r.failed > 0, r.failed) }, { key: 'oql', header: 'OQL %', width: 85, numeric: true, decimals: 1, value: (r) => r.oql }, num('reject', 'Rejected'), date('last', 'Last check')]} />
  </>;
}

function LeadTime({ rows, open }: { rows: R[]; open: (job: string) => void }) {
  const day = (v: number | null) => (v === null ? '—' : v.toFixed(1)), shipped = rows.filter((r) => r.shipDelay !== null && r.shipDelay !== undefined), late = shipped.filter((r) => r.shipDelay > 0);
  return <>
    <Kpis items={[...LEAD.map(([k, label]) => ({ label, value: day(average(rows, k)), unit: 'days', tone: 'blue' as const })), { label: 'Shipped after CCD', value: shipped.length ? `${late.length} / ${shipped.length}` : '—', unit: 'jobs', tone: 'red' as const }]} />
    <DataGrid storageKey="report-lead-time" exportName="lead-time" rows={rows} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job has passed a step yet" onRowClick={(r) => open(r.jobNo)} columns={[...job, num('qty', 'Order'), date('FABRIC_SHEET', 'Fabric sheet', 105), date('FILE_HANDOVER', 'File handover', 115), date('PP_MEETING', 'PP meeting', 105), date('CUT', 'First cut'), date('INPUT', 'First input'), date('SEW', 'First output', 105), date('PACK', 'First packing', 115), date('SHIP_LAST', 'Last shipment', 115), date('ccd', 'CCD'), ...LEAD.map(([k, l]) => num(k, l, 150, false)), { ...num('shipDelay', 'Days after CCD', 125, false), render: (r) => (r.shipDelay === null || r.shipDelay === undefined ? '' : red(r.shipDelay > 0, r.shipDelay)) }]} />
  </>;
}
