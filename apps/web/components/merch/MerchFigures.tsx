'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { isPale, paleOf, rowOf, toggle } from '../../lib/cross-filter';
import { shown } from '../../lib/dashboard-parts';
import { displayJobNo } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { monthName } from '../../lib/merch';
import { Kpis, LoadError, SidePanel, Tabs, Tools, useLists } from '../fabric/kit';
import { FX_BAR, FX_PIE, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import DashFilters, { DashChoices, DashFilter, filterOn, filterQuery, NO_FILTER } from '../management/DashFilters';
import '../management/management.css';
import { Button, Card, DataGrid, GridColumn, Info, SkeletonTable } from '../ui';
import './merch.css';

/** Figures of the server (apps/api/src/merch/dashboard.rules.ts). A value marked est. rests on an estimated FOB: CM ÷ the share set in Settings. */
type Sum = { key: string; jobs: number; pcs: number; value: number; estValue: number; shipped: number; shippedValue: number; left: number; leftValue: number; openJobs: number; airJobs: number; airPcs: number };
type MonthLine = { month: string; inJobs: number; inPcs: number; inValue: number; due: Sum; projected: number | null; target: number | null };
type CmLine = { key: string; jobs: number; pcs: number; smv: number; cm: number; perMinute: number };
type QuotaLine = { id: string; name: string; team: string; months: Record<string, { quota: number | null; ordered: number; projected: number }> };
type SampleLine = { id: string; name: string; team: string; dev: number; devQuota: number | null; sms: number; smsQuota: number | null; other: number; otherQuota: number | null; ordered: number; sent: number };
type ShipLine = { key: string; jobs: number; onTime: number; late: number; unknown: number; onTimePct: number | null; lateDays: number | null; order: number; shipped: number; short: number; over: number; shippedPct: number | null };
type Data = { jobs: number; shipment: { byMonth: ShipLine[]; byBuyer: ShipLine[]; byMerchandiser: ShipLine[] }; month: string; view: 'all' | 'team' | 'own'; canTeam: boolean; choices: DashChoices; cmShare: number; hasChart: boolean; totals: { inHand: { jobs: number; pcs: number; value: number }; shipped: { pcs: number; value: number }; avgFob: number | null; estShare: number; noPrice: number; air: { jobs: number; pcs: number }; noOrderDate: { jobs: number; pcs: number } };
  months: MonthLine[]; byMerchandiser: Sum[]; byBuyer: Sum[]; byTeam: Sum[]; byBrand: Sum[]; cmBySmv: CmLine[]; cmByItem: CmLine[]; quotaMonths: string[]; quota: QuotaLine[]; samples: SampleLine[] };
type Tab = 'value' | 'compare' | 'shipment' | 'quota' | 'cm';
type ShipBy = 'byMonth' | 'byBuyer' | 'byMerchandiser';
type By = 'byBrand' | 'byBuyer' | 'byMerchandiser' | 'byTeam';
type Share = 'jobs' | 'pcs' | 'value';
const SLICES = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#94a3b8'], DIM: Record<By, 'brand' | 'buyer' | 'merchandiser' | 'team'> = { byBrand: 'brand', byBuyer: 'buyer', byMerchandiser: 'merchandiser', byTeam: 'team' }, BY_NAME: Record<By, [string, string]> = { byBrand: ['Brand', 'Brands'], byBuyer: ['Buyer', 'Buyers'], byMerchandiser: ['Merchandiser', 'Merchandisers'], byTeam: ['Team', 'Teams'] };

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));
const money = (v: number) => `$${short(v)}`;
const n = <T,>(key: string, header: string, of: (r: T) => number | null, o: Partial<GridColumn<T>> = {}): GridColumn<T> => ({ key, header, width: 110, numeric: true, total: true, value: (r) => of(r) || null, render: (r) => (of(r) ? fmtNum(Math.round(of(r)!)) : ''), ...o });

type JobLine = { id: string; jobNo: string; styleNo: string | null; buyer: string; brand: string; merchandiser: string; qty: number; shipped: number; left: number; ship: string | null; price: number | null; est: boolean; value: number };
/** The jobs behind the figures: the same view and filter. A click on a job opens it. */
function JobsOf({ query, onClose }: { query: string; onClose: () => void }) {
  const name = 'Jobs of the selection';
  const { data, ready, error, load } = useLists({ j: `/merch/dashboard?${[query, 'list=all'].filter(Boolean).join('&')}` }), rows: JobLine[] = data.j?.jobs || [];
  const cols: GridColumn<JobLine>[] = [
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo || '' }, { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser },
    { key: 'ship', header: 'Shipment', width: 95, value: (r) => (r.ship ? monthName(r.ship) : ''), order: (r) => r.ship || '' }, n('qty', 'Order', (r) => r.qty, { unit: 'pcs', width: 95 }), n('shipped', 'Shipped', (r) => r.shipped, { unit: 'pcs', width: 95 }), n('left', 'In hand', (r) => r.left, { unit: 'pcs', width: 95 }),
    { key: 'price', header: 'FOB $', width: 95, numeric: true, value: (r) => r.price, render: (r) => (r.price ? `${r.price.toFixed(2)}${r.est ? ' est.' : ''}` : '') }, n('value', 'Value $', (r) => r.value, { unit: '$', width: 105 }),
  ];
  return <SidePanel title={`${name} · ${ready ? `${fmtNum(rows.length)} jobs` : 'jobs'}`} onClose={onClose}><LoadError error={error} retry={load} /><DataGrid storageKey="merch-figures-jobs" exportName="jobs-of-the-selection" rows={rows} columns={cols} rowKey={(r) => r.id} loading={!ready && !error} emptyText="No job here" onRowClick={(r) => window.open(`/jobs/${encodeURIComponent(r.jobNo)}`, '_self')} /></SidePanel>;
}

/**
 * Orders and value, the comparison of people, quota and CM: the second half of the merchandising dashboard, and a part of the main dashboard.
 * `filter`: the page holds the filter line itself (main dashboard); without it the line stands here.
 */
export default function MerchFigures({ filter, onFilter }: { filter?: DashFilter; onFilter?: (f: DashFilter) => void }) {
  const [team, setTeam] = useScreenState('MerchFigures.team', false), [own, setOwn] = useState<DashFilter>(NO_FILTER), f = filter || own, query = [team ? 'scope=team' : '', filterQuery(f)].filter(Boolean).join('&');
  const { data, ready, error, load } = useLists({ d: `/merch/dashboard${query ? `?${query}` : ''}` }), [tab, setTab] = useScreenState<Tab>('MerchFigures.tab', 'value'), [by, setBy] = useScreenState<By>('MerchFigures.by', 'byMerchandiser'), [unit, setUnit] = useScreenState<'pcs' | 'value'>('MerchFigures.unit', 'pcs'), [shipBy, setShipBy] = useState<ShipBy>('byMonth'), [share, setShare] = useState<Share>('pcs'), [jobsOpen, setJobsOpen] = useState(false);
  // Cross-filtering: a click on a part of a chart or a line of a table chooses it for the whole page (lib/cross-filter.ts).
  const pick = (dim: keyof DashFilter, value: string) => (filter ? onFilter?.(toggle(f, dim, value)) : setOwn(toggle(f, dim, value)));
  const d: Data | undefined = data.d?.totals ? data.d : undefined;
  const bars = useMemo(() => (d?.months || []).map((m) => ({ month: m.month, name: monthName(m.month), Shipped: unit === 'pcs' ? m.due.shipped : m.due.shippedValue, 'In hand': unit === 'pcs' ? m.due.left : m.due.leftValue, Projected: unit === 'pcs' && m.month >= (d?.month || '') ? Math.max(0, (m.projected || 0) - m.due.pcs) : 0 })), [d, unit]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const group = d.view === 'all' ? 'ALL' : 'OWN', tabs = ([['value', 'Orders and value'], ['compare', 'Comparison'], ['shipment', 'Shipment'], ['quota', 'Quota'], ['cm', 'CM']] as [Tab, string][]).filter(([id]) => shown(group, `fig.${id}`)), at = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0];
  const t = d.totals, est = t.estShare > 0, mark = est ? ' est.' : '', people = d[by], most = people.reduce((a, r) => a + r.leftValue, 0), mostPcs = people.reduce((a, r) => a + r.left, 0);
  const months: GridColumn<MonthLine>[] = [
    { key: 'month', header: 'Month', width: 96, value: (r) => (r.month ? monthName(r.month) : 'No order date'), order: (r) => r.month || '9999', render: (r) => !r.month ? 'No order date' : <span className={f.period === r.month ? 'mh-on' : isPale(f, 'period', r.month) ? 'mh-pale' : undefined}>{monthName(r.month)}</span> },
    n('inJobs', 'Jobs', (r) => r.inJobs, { band: 'Orders received', width: 76, unit: 'jobs' }), n('inPcs', 'Pieces', (r) => r.inPcs, { band: 'Orders received', unit: 'pcs' }), n('inValue', `Value $${mark}`, (r) => r.inValue, { band: 'Orders received', unit: '$' }),
    n('duePcs', 'Pieces', (r) => r.due.pcs, { band: 'Shipment of the month', unit: 'pcs' }), n('dueValue', `Value $${mark}`, (r) => r.due.value, { band: 'Shipment of the month', unit: '$' }), n('shipped', 'Shipped', (r) => r.due.shipped, { band: 'Shipment of the month', unit: 'pcs' }), n('shippedValue', `Shipped $${mark}`, (r) => r.due.shippedValue, { band: 'Shipment of the month', unit: '$' }),
    n('left', 'In hand', (r) => r.due.left, { band: 'Shipment of the month', unit: 'pcs' }), n('leftValue', `In hand $${mark}`, (r) => r.due.leftValue, { band: 'Shipment of the month', unit: '$' }), n('air', 'By air', (r) => r.due.airPcs, { band: 'Shipment of the month', unit: 'pcs', width: 90 }),
    n('projected', 'Projected', (r) => r.projected, { band: 'Forecast', unit: 'pcs' }), { key: 'turned', header: 'Ordered of it', band: 'Forecast', width: 110, numeric: true, value: (r) => (r.projected ? Math.round((r.due.pcs / r.projected) * 100) : null), render: (r) => (r.projected ? `${fmtNum(Math.round((r.due.pcs / r.projected) * 100))}%` : '') },
    ...(d.view === 'all' ? [n<MonthLine>('target', 'Sales target', (r) => r.target, { band: 'Forecast', unit: 'pcs', width: 115 }), n<MonthLine>('free', 'Free of target', (r) => (r.target ? r.target - r.due.pcs : null), { band: 'Forecast', unit: 'pcs', width: 120, total: false, render: (r) => (r.target ? <span className={r.target - r.due.pcs < 0 ? 'mj-bad' : undefined}>{fmtNum(r.target - r.due.pcs)}</span> : '') }), { key: 'reached', header: 'Target reached', band: 'Forecast', width: 120, numeric: true, value: (r: MonthLine) => (r.target ? Math.round((r.due.pcs / r.target) * 100) : null), render: (r: MonthLine) => (r.target ? `${fmtNum(Math.round((r.due.pcs / r.target) * 100))}%` : '') }] : []),
  ];
  // Jobs the reports gave no order date for stand in a line of their own, not in a month.
  const zero: Sum = { key: '', jobs: 0, pcs: 0, value: 0, estValue: 0, shipped: 0, shippedValue: 0, left: 0, leftValue: 0, openJobs: 0, airJobs: 0, airPcs: 0 }, monthRows: MonthLine[] = t.noOrderDate.jobs ? [...d.months, { month: '', inJobs: t.noOrderDate.jobs, inPcs: t.noOrderDate.pcs, inValue: 0, due: zero, projected: null, target: null }] : d.months;
  const compare: GridColumn<Sum>[] = [
    { key: 'key', header: BY_NAME[by][0], width: 180, value: (r) => r.key, render: (r) => <span className={f[DIM[by]] === r.key ? 'mh-on' : isPale(f, DIM[by], r.key) ? 'mh-pale' : undefined}>{r.key}</span> }, n('jobs', 'Jobs', (r) => r.jobs, { width: 80, unit: 'jobs' }), { key: 'avgQty', header: 'Avg order qty', width: 115, numeric: true, unit: 'pcs', value: (r) => (r.jobs ? Math.round(r.pcs / r.jobs) : null), render: (r) => (r.jobs ? fmtNum(Math.round(r.pcs / r.jobs)) : '') },
    n('openJobs', 'Open jobs', (r) => r.openJobs, { width: 96, unit: 'jobs' }), n('left', 'In hand', (r) => r.left, { unit: 'pcs' }), n('leftValue', `In hand $${mark}`, (r) => r.leftValue, { unit: '$', width: 120 }),
    { key: 'share', header: 'Share', width: 84, numeric: true, value: (r) => (most ? Math.round((r.leftValue / most) * 100) : mostPcs ? Math.round((r.left / mostPcs) * 100) : null), render: (r) => { const s = most ? (r.leftValue / most) * 100 : mostPcs ? (r.left / mostPcs) * 100 : 0; return s ? `${fmtNum(Math.round(s))}%` : ''; } },
    n('shipped', 'Shipped', (r) => r.shipped, { unit: 'pcs' }), n('shippedValue', `Shipped $${mark}`, (r) => r.shippedValue, { unit: '$', width: 120 }), n('pcs', 'All orders', (r) => r.pcs, { unit: 'pcs' }), n('value', `All orders $${mark}`, (r) => r.value, { unit: '$', width: 125 }),
    { key: 'fob', header: `Avg FOB $${mark}`, width: 110, numeric: true, decimals: 2, value: (r) => (r.pcs && r.value ? r.value / r.pcs : null), render: (r) => (r.pcs && r.value ? (r.value / r.pcs).toFixed(2) : '') },
    { key: 'est', header: 'Estimated', width: 100, numeric: true, value: (r) => (r.value ? Math.round((r.estValue / r.value) * 100) : null), render: (r) => (r.value && r.estValue ? `${fmtNum(Math.round((r.estValue / r.value) * 100))}%` : '') },
    n('airJobs', 'Air jobs', (r) => r.airJobs, { width: 90, unit: 'jobs' }), n('airPcs', 'Air pieces', (r) => r.airPcs, { width: 100, unit: 'pcs' }),
  ];
  const pctCol = (key: keyof ShipLine, header: string, band: string, bad?: (v: number) => boolean): GridColumn<ShipLine> => ({ key, header, band, width: 100, numeric: true, value: (r) => r[key] as number | null, render: (r) => (r[key] == null ? '' : <span className={bad?.(r[key] as number) ? 'mj-bad' : undefined}>{fmtNum(r[key] as number)}%</span>) });
  const shipCols: GridColumn<ShipLine>[] = [
    { key: 'key', header: shipBy === 'byMonth' ? 'Closing month' : shipBy === 'byBuyer' ? 'Buyer' : 'Merchandiser', width: 170, value: (r) => (shipBy === 'byMonth' ? monthName(r.key) : r.key), order: (r) => r.key },
    n('jobs', 'Jobs shipped', (r) => r.jobs, { width: 105, unit: 'jobs' }), n('onTime', 'In time', (r) => r.onTime, { band: 'Shipped in time', width: 90, unit: 'jobs' }), n('late', 'Late', (r) => r.late, { band: 'Shipped in time', width: 80, unit: 'jobs' }), n('unknown', 'Day not known', (r) => r.unknown, { band: 'Shipped in time', width: 115, unit: 'jobs' }),
    pctCol('onTimePct', 'In time %', 'Shipped in time', (v) => v < 90), { key: 'lateDays', header: 'Days late, avg', band: 'Shipped in time', width: 115, numeric: true, value: (r) => r.lateDays },
    n('order', 'Order', (r) => r.order, { band: 'Order against shipped', unit: 'pcs' }), n('shipped', 'Shipped', (r) => r.shipped, { band: 'Order against shipped', unit: 'pcs' }), n('short', 'Short', (r) => r.short, { band: 'Order against shipped', unit: 'pcs', width: 95 }), n('over', 'Over', (r) => r.over, { band: 'Order against shipped', unit: 'pcs', width: 95 }), pctCol('shippedPct', 'Shipped %', 'Order against shipped'),
  ];
  const shipRows = d.shipment[shipBy], known = d.shipment.byBuyer.reduce((a, r) => a + r.onTime + r.late, 0), inTime = d.shipment.byBuyer.reduce((a, r) => a + r.onTime, 0), notKnown = d.shipment.byBuyer.reduce((a, r) => a + r.unknown, 0);
  // Share of each brand, buyer, merchandiser or team in all orders of the selection: the eight largest by name, the rest together.
  const all = d.byBuyer.reduce((a, r) => ({ jobs: a.jobs + r.jobs, pcs: a.pcs + r.pcs }), { jobs: 0, pcs: 0 }), avgQty = all.jobs ? Math.round(all.pcs / all.jobs) : 0;
  const ranked = [...people].sort((x, y) => y[share] - x[share]).filter((r) => r[share] > 0), whole = ranked.reduce((a, r) => a + r[share], 0), rest = ranked.slice(8).reduce((a, r) => a + r[share], 0);
  const slices = [...ranked.slice(0, 8).map((r) => ({ name: r.key, value: r[share], open: true })), ...(rest ? [{ name: `Others (${fmtNum(ranked.length - 8)})`, value: rest, open: false }] : [])].map((x, i) => ({ ...x, color: SLICES[i] })), shareText = (v: number) => (share === 'value' ? money(v) : fmtNum(v));
  const avgBars = [...people].filter((r) => r.jobs).sort((x, y) => y.pcs / y.jobs - x.pcs / x.jobs).slice(0, 15).map((r) => ({ name: r.key, 'Avg order qty': Math.round(r.pcs / r.jobs), jobs: r.jobs }));
  const now = d.quotaMonths.indexOf(d.month), cell = (l: QuotaLine, m: string) => l.months[m] || { quota: null, ordered: 0, projected: 0 };
  const quota: GridColumn<QuotaLine>[] = [
    { key: 'team', header: 'Team', width: 110, value: (r) => r.team }, { key: 'name', header: 'Sub-brand', width: 170, value: (r) => r.name },
    ...d.quotaMonths.flatMap((m, i): GridColumn<QuotaLine>[] => [
      n(`q${m}`, 'Quota', (r) => cell(r, m).quota, { band: monthName(m), width: 92, hiddenByDefault: i < now }), n(`o${m}`, 'Ordered', (r) => cell(r, m).ordered, { band: monthName(m), width: 92, hiddenByDefault: i < now }),
      { key: `l${m}`, header: 'Left', band: monthName(m), width: 92, numeric: true, total: true, hiddenByDefault: i < now, value: (r) => (cell(r, m).quota == null ? null : cell(r, m).quota! - cell(r, m).ordered), render: (r) => { const c = cell(r, m); if (c.quota == null) return ''; const left = c.quota - c.ordered; return <span className={left < 0 ? 'mj-bad' : undefined}>{fmtNum(left)}</span>; } },
    ]),
  ];
  const used = (key: string, header: string, band: string, of: (r: SampleLine) => number, quotaOf: (r: SampleLine) => number | null): GridColumn<SampleLine>[] => [n(`${key}q`, 'Quota', quotaOf, { band, width: 84 }), n(key, header, of, { band, width: 84 }), { key: `${key}l`, header: 'Left', band, width: 84, numeric: true, total: true, value: (r) => (quotaOf(r) == null ? null : quotaOf(r)! - of(r)), render: (r) => (quotaOf(r) == null ? '' : <span className={quotaOf(r)! - of(r) < 0 ? 'mj-bad' : undefined}>{fmtNum(quotaOf(r)! - of(r))}</span>) }];
  const samples: GridColumn<SampleLine>[] = [{ key: 'team', header: 'Team', width: 110, value: (r) => r.team }, { key: 'name', header: 'Sub-brand', width: 170, value: (r) => r.name }, ...used('dev', 'Used', 'Offer / Development', (r) => r.dev, (r) => r.devQuota), ...used('sms', 'Used', 'SMS, largest collection', (r) => r.sms, (r) => r.smsQuota), ...used('other', 'Used', 'Others', (r) => r.other, (r) => r.otherQuota), n('ordered', 'Ordered', (r) => r.ordered, { band: 'Samples of the month', width: 92 }), n('sent', 'Sent', (r) => r.sent, { band: 'Samples of the month', width: 84 })];
  const cm = (first: string): GridColumn<CmLine>[] => [{ key: 'key', header: first, width: 190, value: (r) => r.key }, n('jobs', 'Jobs', (r) => r.jobs, { width: 80, unit: 'jobs' }), n('pcs', 'Pieces', (r) => r.pcs, { unit: 'pcs' }), { key: 'smv', header: 'Avg SMV', width: 96, numeric: true, decimals: 2, value: (r) => r.smv }, { key: 'cm', header: 'Avg CM $/dz', width: 110, numeric: true, decimals: 2, value: (r) => r.cm }, { key: 'perMinute', header: 'CM cent/min', width: 110, numeric: true, decimals: 2, value: (r) => r.perMinute }];
  return (
    <>
      {!filter && <DashFilters value={own} onChange={setOwn} choices={d.choices} month={d.month} />}
      <LoadError error={error} retry={load} />
      {shown(group, 'fig.kpis') && <Kpis items={[
        { label: `Order in hand${mark}`, value: t.inHand.value ? money(t.inHand.value) : fmtNum(t.inHand.pcs), unit: t.inHand.value ? `${fmtNum(t.inHand.pcs)} pcs · ${fmtNum(t.inHand.jobs)} jobs` : `pcs · ${fmtNum(t.inHand.jobs)} jobs`, tone: 'blue' },
        { label: `Shipped this year${mark}`, value: t.shipped.value ? money(t.shipped.value) : fmtNum(t.shipped.pcs), unit: t.shipped.value ? `${fmtNum(t.shipped.pcs)} pcs` : 'pcs', tone: 'green' },
        { label: `Average FOB${mark}`, value: t.avgFob == null ? '—' : `$${t.avgFob.toFixed(2)}`, unit: t.noPrice ? `${fmtNum(t.noPrice)} jobs without a price` : undefined, tone: 'green' },
        { label: 'Value that is estimated', value: `${fmtNum(t.estShare)}%`, unit: est ? `CM ÷ ${fmtNum(d.cmShare)}%` : t.noPrice ? 'no CM to estimate the rest from' : 'all prices entered', tone: est ? 'amber' : 'green' },
        { label: 'Shipped by air', value: t.air.jobs, unit: `jobs · ${fmtNum(t.air.pcs)} pcs`, tone: t.air.jobs ? 'red' : 'blue' },
        { label: 'Average order quantity', value: avgQty ? fmtNum(avgQty) : '—', unit: `pcs a job · ${fmtNum(all.jobs)} jobs`, tone: 'blue' },
        { label: 'Shipped in time', value: known ? `${fmtNum(Math.round((inTime / known) * 100))}%` : '—', unit: known ? `of ${fmtNum(known)} finished jobs${notKnown ? ` · ${fmtNum(notKnown)} without a day` : ''}` : notKnown ? `${fmtNum(notKnown)} jobs without a shipment day` : 'no job shipped yet', tone: known && inTime / known < 0.9 ? 'red' : 'green' },
      ]} />}
      {jobsOpen && <JobsOf query={query} onClose={() => setJobsOpen(false)} />}
      <Tools>{at && <Tabs value={at} onChange={setTab} items={tabs} />}{d.canTeam && <Tabs value={team ? 'team' : 'own'} onChange={(v) => setTeam(v === 'team')} items={[['own', 'My jobs'], ['team', 'My team']]} />}<span className="spacer" />{est && <Info text={`est. = the job has no price yet. Its FOB is estimated: CM of the job by the CM chart ÷ ${fmtNum(d.cmShare)}% (Settings). A job without SMV takes the average CM of its buyer. An imported PO price replaces the estimate.`} />}<Button size="sm" onClick={() => setJobsOpen(true)}>Show jobs ({fmtNum(d.jobs)})</Button>
        {at === 'value' && <Tabs value={unit} onChange={setUnit} items={[['pcs', 'Pieces'], ['value', `Value${mark}`]]} />}{at === 'compare' && <Tabs value={by} onChange={setBy} items={[['byBrand', 'Brand'], ['byBuyer', 'Buyer'], ['byMerchandiser', 'Merchandiser'], ...(d.byTeam.length ? [['byTeam', 'Team'] as [By, string]] : [])]} />}</Tools>
      {at === 'value' && <>
        <Card title={`Shipment by month: shipped, in hand${unit === 'pcs' ? ' and still projected' : ''}, ${unit === 'pcs' ? 'pcs' : `$${mark}`}`}><ResponsiveContainer width="100%" height={240}><BarChart data={bars} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={4} angle={-30} textAnchor="end" height={48} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={48} /><Tooltip formatter={(v) => `${unit === 'value' ? '$' : ''}${fmtNum(Math.round(Number(v)))}`} /><Legend wrapperStyle={{ fontSize: 12 }} /><Bar {...FX_BAR} dataKey="Shipped" stackId="a" fill="var(--nos-green, #16a34a)" onClick={(e: any) => pick('period', rowOf(e).month)}>{bars.map((x) => <Cell key={x.month} {...paleOf(f, 'period', x.month)} />)}</Bar><Bar {...FX_BAR} dataKey="In hand" stackId="a" fill="var(--nos-blue, #2563eb)" onClick={(e: any) => pick('period', rowOf(e).month)}>{bars.map((x) => <Cell key={x.month} {...paleOf(f, 'period', x.month)} />)}</Bar>{unit === 'pcs' && <Bar {...FX_BAR} dataKey="Projected" stackId="a" fill="var(--nos-line-2, #cbd5e1)" onClick={(e: any) => pick('period', rowOf(e).month)}>{bars.map((x) => <Cell key={x.month} {...paleOf(f, 'period', x.month)} />)}</Bar>}</BarChart></ResponsiveContainer></Card>
        <DataGrid storageKey="merch-figures-months" exportName="orders-and-value-by-month" rows={monthRows} columns={months} rowKey={(r) => r.month || 'none'} emptyText="No order this year" onRowClick={(r) => r.month && pick('period', r.month)} />
      </>}
      {at === 'compare' && <>
        <div className="mg-two">
          {shown(group, 'fig.share') && slices.length > 0 && <Card title={`${BY_NAME[by][1]}: share of all orders`} action={<Tabs value={share} onChange={setShare} items={[['jobs', 'Jobs'], ['pcs', 'Pieces'], ['value', `Value${mark}`]]} />}><div className="mh-share"><ResponsiveContainer width="100%" height={210}><PieChart><Pie {...FX_PIE} data={slices} dataKey="value" nameKey="name" innerRadius={56} outerRadius={88} paddingAngle={1} onClick={(x: any) => { const of = rowOf(x); if (of.open) pick(DIM[by], of.name); }}>{slices.map((x) => <Cell key={x.name} fill={x.color} {...(x.open ? paleOf(f, DIM[by], x.name) : { fillOpacity: f[DIM[by]] ? 0.25 : 1 })} />)}</Pie><Tooltip formatter={(v) => `${shareText(Number(v))} · ${fmtNum(Math.round((Number(v) / whole) * 100))}%`} /></PieChart></ResponsiveContainer>
            <ul>{slices.map((x) => <li key={x.name}><i style={{ background: x.color }} />{x.open ? <button type="button" aria-pressed={f[DIM[by]] === x.name} className={isPale(f, DIM[by], x.name) ? 'mh-pale' : undefined} title={f[DIM[by]] === x.name ? `${x.name}: click again to show all` : `${x.name}: click to filter the page`} onClick={() => pick(DIM[by], x.name)}>{x.name}</button> : <span title={x.name}>{x.name}</span>}<b>{shareText(x.value)}</b><em>{fmtNum(Math.round((x.value / whole) * 100))}%</em></li>)}</ul></div></Card>}
          {shown(group, 'fig.avgqty') && avgBars.length > 1 && <Card title={`${BY_NAME[by][1]}: average order quantity, pcs a job`}><ResponsiveContainer width="100%" height={230}><BarChart data={avgBars} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={-25} textAnchor="end" height={58} tickFormatter={(v) => (String(v).length > 12 ? `${String(v).slice(0, 11)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={48} /><Tooltip formatter={(v, _n, p: any) => [`${fmtNum(Number(v))} pcs a job, ${fmtNum(p?.payload?.jobs || 0)} jobs`, 'Average']} /><Bar {...FX_BAR} dataKey="Avg order qty" fill="var(--nos-blue, #2563eb)" maxBarSize={40} onClick={(e: any) => pick(DIM[by], rowOf(e).name)}>{avgBars.map((x) => <Cell key={x.name} {...paleOf(f, DIM[by], x.name)} />)}</Bar></BarChart></ResponsiveContainer></Card>}
        </div>
        <DataGrid storageKey={`merch-figures-${by}`} exportName={`comparison-${by}`} rows={people} columns={compare} rowKey={(r) => r.key} frozenColumns={1} emptyText={filterOn(f) ? "No job fits the filter" : "No job here"} onRowClick={(r) => pick(DIM[by], r.key)} />
      </>}
      {at === 'shipment' && <>
        <Tools><Tabs value={shipBy} onChange={setShipBy} items={[['byMonth', 'Month'], ['byBuyer', 'Buyer'], ['byMerchandiser', 'Merchandiser']]} /><Info text={'Finished jobs only: a job past its closing date and not shipped yet is not in the %. In time = the last pieces left on or before the last closing date of the job. A job whose shipment came from the reports without a real day is "day not known" and stands outside the %.'} /></Tools>
        <DataGrid storageKey={`merch-figures-ship-${shipBy}`} exportName={`shipment-${shipBy}`} rows={shipRows} columns={shipCols} rowKey={(r) => r.key} frozenColumns={1} emptyText={filterOn(f) ? 'No shipped job fits the filter' : 'No job is shipped yet'} />
      </>}
      {at === 'quota' && <>
        <DataGrid storageKey="merch-figures-quota" exportName="bulk-quota" rows={d.quota} columns={quota} rowKey={(r) => r.id} frozenColumns={2} emptyText="No sub-brand with a quota is tied to these jobs yet" toolbarLeft={<><strong className="ot-who">Bulk quota, pcs</strong>{(f.period || f.factory) && <Info side="right" text="A quota is of the sub-brand: the shipment month and the factory of the filter do not narrow it." />}</>} />
        <DataGrid storageKey="merch-figures-samples" exportName="sample-quota" rows={d.samples} columns={samples} rowKey={(r) => r.id} frozenColumns={2} emptyText="No sub-brand here" toolbarLeft={<strong className="ot-who">Sample quota, {monthName(d.month)}, styles</strong>} />
      </>}
      {at === 'cm' && (d.cmBySmv.length ? <>
        <DataGrid storageKey="merch-figures-cm-smv" exportName="cm-by-smv" rows={d.cmBySmv} columns={cm('SMV range')} rowKey={(r) => r.key} toolbarLeft={<strong className="ot-who">CM by SMV range</strong>} />
        <DataGrid storageKey="merch-figures-cm-item" exportName="cm-by-item" rows={d.cmByItem} columns={cm('Item')} rowKey={(r) => r.key} toolbarLeft={<strong className="ot-who">CM by item, jobs with an own SMV</strong>} />
      </> : <p className="mh-none">{d.hasChart ? 'No job here has an SMV yet' : 'The CM chart is not loaded yet (IE > CM)'}</p>)}
    </>
  );
}
