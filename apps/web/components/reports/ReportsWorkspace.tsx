'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byDayBuyer, Cut, cutRows, isCut, NO_CUT, picks, QualityRow, qualitySum, rate } from '../../lib/reports';
import { Kpis, LoadError, Tabs, Text, Tools } from '../fabric/kit';
import { PROCESS, PROCESSES, todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, SkeletonTable } from '../ui';
import '../management/management.css';
import '../quality/quality.css';
import { AMBER, BLUE, Chart, GREEN, RED, sumBy } from './charts';

export type ReportId = 'production' | 'quality' | 'lead-time';
type R = Record<string, any>;
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
const red = (on: boolean, v: React.ReactNode) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{v}</span>;
const num = (key: string, header: string, width = 95, total = true): GridColumn<R> => ({ key, header, width, numeric: true, total, value: (r) => r[key], render: (r) => (r[key] === null || r[key] === undefined ? '' : fmtNum(r[key])) });
const date = (key: string, header: string, width = 95): GridColumn<R> => ({ key, header, width, value: (r) => fmtDate(r[key]) }), share = (key: string, header: string, f: (r: R) => number | null): GridColumn<R> => ({ key, header, width: 85, numeric: true, decimals: 1, value: f });
const job: GridColumn<R>[] = [{ key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }];
const average = (rows: R[], key: string) => { const v = rows.map((r) => r[key]).filter((x) => x !== null && x !== undefined && x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const LEAD: [string, string][] = [['sheetToCut', 'Fabric sheet to cut'], ['cutToInput', 'Cut to input'], ['inputToOutput', 'Input to output'], ['sewToPack', 'Sewing to packing'], ['cutToShip', 'Cut to shipment']];
const NONE: any[] = [];

export default function ReportsWorkspace({ report = 'production', title = 'Reports' }: { report?: ReportId; title?: string }) {
  const router = useRouter(), open = (j: string) => router.push(`/jobs/${encodeURIComponent(j)}`);
  const [tab, setTab] = useState<ReportId>(report), [from, setFrom] = useState(todayDhaka(-29)), [to, setTo] = useState(todayDhaka()), [data, setData] = useState<{ tab: ReportId; rows: any[] } | null>(null), [error, setError] = useState(''), [cut, setCut] = useState<Cut>(NO_CUT);
  const load = useCallback(async () => {
    try { const d = await api(`/management/reports/${tab}${tab === 'lead-time' ? '' : `?from=${from}&to=${to}`}`), rows = tab === 'lead-time' ? d : d?.rows; if (!Array.isArray(rows)) throw new Error('The ERP server is not connected'); setData({ tab, rows }); setError(''); } catch (e: any) { setError(e.message); }
  }, [tab, from, to]);
  useEffect(() => { load(); }, [load]);
  // The production report has no jobs, so the search word stays for the other two.
  const all = data?.tab === tab ? data.rows : null, used = useMemo(() => (tab === 'production' ? { ...cut, q: '' } : cut), [tab, cut]), rows = useMemo(() => cutRows(all || NONE, used), [all, used]);
  const pick = (key: 'buyer' | 'mr', label: string, any: string) => <select aria-label={label} className={`fl-input ${cut[key] ? 'is-on' : ''}`} value={cut[key]} onChange={(e) => setCut({ ...cut, [key]: e.target.value })}><option value="">{any}</option>{picks(all || NONE, used, key).map((v) => <option key={v}>{v}</option>)}</select>;
  return (
    <Shell title={title}>
      <div className="fl-page">
        <Tools><Tabs value={tab} onChange={setTab} items={[['production', 'Production'], ['quality', 'Quality'], ['lead-time', 'Lead time']]} /><span className="spacer" />{tab !== 'lead-time' && <><input className="fl-input" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={{ width: 145 }} /><input className="fl-input" type="date" aria-label="To" value={to} min={from} max={todayDhaka()} onChange={(e) => e.target.value && setTo(e.target.value)} style={{ width: 145 }} /></>}</Tools>
        <div className="qc-filter">{tab !== 'production' && <Text aria-label="Search job or style" placeholder="Job or style" className={cut.q ? 'is-on' : ''} value={cut.q} onText={(q) => setCut({ ...cut, q })} />}{pick('mr', 'Merchandiser', 'All merchandisers')}{pick('buyer', 'Buyer', 'All buyers')}{isCut(used) && <Button size="sm" variant="quiet" onClick={() => setCut(NO_CUT)}>Clear</Button>}</div>
        <LoadError error={error} retry={load} />
        {!all && !error && <SkeletonTable rows={8} />}
        {all && tab === 'production' && <Production rows={rows} />}
        {all && tab === 'quality' && <Quality rows={rows as QualityRow[]} open={open} />}
        {all && tab === 'lead-time' && <LeadTime rows={rows} open={open} />}
      </div>
    </Shell>
  );
}

function Production({ rows }: { rows: any[] }) {
  const list = useMemo(() => byDayBuyer(rows, [...PROCESSES, 'reject']), [rows]), sum = (k: string) => list.reduce((a, r) => a + r[k], 0), days = sumBy(list, (r) => r.date, { CUT: (r) => r.CUT, SEW: (r) => r.SEW, SHIP: (r) => r.SHIP }, 400).sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ ...x, name: fmtDate(x.name).slice(0, 5) }));
  const good = PROCESSES.filter((p) => PROCESS[p].reject).reduce((a, p) => a + sum(p), 0);
  return <>
    <Kpis items={[{ label: 'Cut', value: sum('CUT'), unit: 'pcs', tone: 'blue' }, { label: 'Input', value: sum('INPUT'), unit: 'pcs', tone: 'blue' }, { label: 'Sewn', value: sum('SEW'), unit: 'pcs', tone: 'green' }, { label: 'Packed', value: sum('PACK'), unit: 'pcs', tone: 'green' }, { label: 'Shipped', value: sum('SHIP'), unit: 'pcs', tone: 'green' }, { label: 'Reject', value: pct(rate(sum('reject'), good + sum('reject'))), tone: 'red' }]} />
    {list.length > 0 && <div className="mg-two"><Chart title="By day (pcs)" line data={days} series={[['CUT', 'Cut', BLUE], ['SEW', 'Sewn', AMBER], ['SHIP', 'Shipped', GREEN]]} /><Chart title="By buyer (pcs)" data={sumBy(list, (r) => r.buyer, { SEW: (r) => r.SEW, SHIP: (r) => r.SHIP })} series={[['SEW', 'Sewn', AMBER], ['SHIP', 'Shipped', GREEN]]} /></div>}
    <DataGrid storageKey="report-production" exportName="production-report" rows={list} rowKey={(r) => r.id} emptyText="No entries on these days" columns={[{ key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer }, date('date', 'Date'), ...PROCESSES.map((p) => num(p, PROCESS[p].label, 125)), num('reject', 'Reject', 90)]} />
  </>;
}

function Quality({ rows, open }: { rows: QualityRow[]; open: (job: string) => void }) {
  const d = useMemo(() => qualitySum(rows), [rows]), add = (f: (r: QualityRow) => number) => rows.reduce((a, r) => a + f(r), 0), failed = add((r) => r.failed);
  return <>
    <Kpis items={[{ label: 'DHU', value: pct(d.dhu), tone: 'red' }, { label: 'OQL', value: pct(d.oql), tone: 'red' }, { label: 'Checked', value: add((r) => r.checked), unit: 'pcs', tone: 'blue' }, { label: 'Final audits', value: add((r) => r.audits), unit: failed ? `${failed} failed` : '', tone: 'green' }, { label: 'Rejected', value: add((r) => r.reject), unit: 'pcs', tone: 'red' }]} />
    {(d.days.length > 0 || d.defects.length > 0) && <div className="mg-two"><Chart title="DHU by day (%)" line data={d.days.map((x) => ({ name: fmtDate(x.date).slice(0, 5), dhu: x.dhu }))} series={[['dhu', 'DHU', RED]]} /><Chart title="Defects found most" data={d.defects} series={[['qty', 'Defects', RED]]} /></div>}
    <DataGrid storageKey="report-quality" exportName="quality-report" rows={rows as R[]} rowKey={(r) => r.id} frozenColumns={2} emptyText="No checks on these days" onRowClick={(r) => open(r.jobNo)} columns={[...job, num('checked', 'Checked'), num('defects', 'Defects'), share('dhu', 'DHU %', (r) => rate(r.defects, r.checked)), { key: 'topDefect', header: 'Main defect', width: 150, value: (r) => r.defectList[0]?.name || '' }, num('audits', 'Audits', 80), { ...num('failed', 'Failed', 80), render: (r) => red(r.failed > 0, r.failed) }, share('oql', 'OQL %', (r) => rate(r.auditDefective, r.audited)), num('reject', 'Rejected'), date('last', 'Last check')]} />
  </>;
}

function LeadTime({ rows, open }: { rows: R[]; open: (job: string) => void }) {
  const day = (v: number | null) => (v === null ? '—' : v.toFixed(1)), shipped = rows.filter((r) => r.shipDelay !== null && r.shipDelay !== undefined), late = shipped.filter((r) => r.shipDelay > 0);
  const buyers = useMemo(() => [...new Set(rows.map((r) => r.buyer))].map((name) => ({ name, days: average(rows.filter((r) => r.buyer === name), 'cutToShip') })).filter((x) => x.days !== null).sort((a, b) => b.days! - a.days!).slice(0, 10), [rows]), steps = LEAD.slice(0, 4).map(([k, name]) => ({ name, days: average(rows, k) })).filter((x) => x.days !== null);
  return <>
    <Kpis items={[...LEAD.map(([k, label]) => ({ label, value: day(average(rows, k)), unit: 'days', tone: 'blue' as const })), { label: 'Shipped after CCD', value: shipped.length ? `${late.length} / ${shipped.length}` : '—', unit: 'jobs', tone: 'red' as const }]} />
    {steps.length > 0 && <div className="mg-two"><Chart title="Average of each step (days)" data={steps} series={[['days', 'Days', BLUE]]} />{buyers.length > 0 && <Chart title="Cut to shipment, by buyer (days)" data={buyers} series={[['days', 'Days', AMBER]]} />}</div>}
    <DataGrid storageKey="report-lead-time" exportName="lead-time" rows={rows} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job has passed a step yet" onRowClick={(r) => open(r.jobNo)} columns={[...job, num('qty', 'Order'), date('FABRIC_SHEET', 'Fabric sheet', 105), date('FILE_HANDOVER', 'File handover', 115), date('PP_MEETING', 'PP meeting', 105), date('CUT', 'First cut'), date('INPUT', 'First input'), date('SEW', 'First output', 105), date('PACK', 'First packing', 115), date('SHIP_LAST', 'Last shipment', 115), date('ccd', 'CCD'), ...LEAD.map(([k, l]) => num(k, l, 150, false)), { ...num('shipDelay', 'Days after CCD', 125, false), render: (r) => (r.shipDelay === null || r.shipDelay === undefined ? '' : red(r.shipDelay > 0, r.shipDelay)) }]} />
  </>;
}
