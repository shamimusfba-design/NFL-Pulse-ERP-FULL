'use client';
import { useScreenState } from '../../lib/screens';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { expected, leftOf, Level, levelOf, QuotaJob, QuotaLine, QuotaReport, SampleItem, SampleUse, TONE, usedPct } from '../../lib/quota';
import { monthText } from '../../lib/week';
import { LoadError, PickList, Tabs, Tools, useLists } from '../fabric/kit';
import { PageActions } from '../shell/PageTabs';
import Shell from '../Shell';
import { Alert, Badge, Button, DataGrid, Figures, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { ItemsPanel, LineForm, LinePanel, PickPanel, TargetPanel, Unplaced } from './QuotaPanels';
import './quota.css';

type View = 'bulk' | 'months' | 'orders' | 'samples' | 'lines';
type Open = { kind: 'line' | 'edit' | 'styles'; id: string } | { kind: 'new' | 'target' } | { kind: 'job'; job: QuotaJob };
type Row = QuotaLine & { loose?: boolean };
type SampleRow = Row & SampleUse;
export default function QuotaWorkspace({ samples = false }: { samples?: boolean }) { return <Shell title={samples ? 'Sample Quota' : 'Quota'}><ToastProvider><Page samples={samples} /></ToastProvider></Shell>; }

const dash = (v: number | null) => (v === null ? '' : fmtNum(v)), buyerOf = (r: { buyers: string[] }) => r.buyers.join(', '), total = (l: Row[], f: (r: Row) => number) => l.reduce((a, r) => a + f(r), 0);
export const Left = ({ used, quota }: { used: number; quota: number | null }) => { const v = leftOf(used, quota); return v === null ? null : <span className={`qt-left is-${levelOf(used, quota)}`}>{v < 0 ? `${fmtNum(-v)} over` : fmtNum(v)}</span>; };
const LEVEL: Record<Level, string> = { over: 'Over', full: 'Full', near: 'Nearly full', free: 'Room left', none: 'No quota' };
const Used = ({ used, quota }: { used: number; quota: number | null }) => { const p = usedPct(used, quota); return p === null ? null : <span className={`qt-bar is-${levelOf(used, quota)}`}><i><b style={{ width: `${Math.min(100, p)}%` }} /></i>{fmtNum(p)}%</span>; };
const LOOSE = 'No sub-brand yet';
/** On a phone the two fixed columns are narrow and the people come last, so that the figures stand beside the sub-brand. */
const phone = () => typeof window !== 'undefined' && window.innerWidth < 760;
function columnsOf<T extends Row>(figures: GridColumn<T>[], people = true): GridColumn<T>[] {
  const small = phone(), first: GridColumn<T>[] = [{ key: 'buyer', header: 'Buyer', width: small ? 78 : 125, value: buyerOf }, { key: 'name', header: 'Sub-brand', width: small ? 140 : 230, value: (r) => r.name, render: (r) => (r.loose ? <span className="qt-none">{r.name}</span> : r.name) }];
  const who: GridColumn<T>[] = [{ key: 'team', header: 'Team', width: 80, value: (r) => r.team }, { key: 'leader', header: 'Team leader', width: 120, value: (r) => r.leader }, ...(people ? [{ key: 'people', header: 'Merchandiser', width: 150, value: (r: T) => r.people.join(', ') }] : [])];
  return small ? [...first, ...figures, ...who] : [...first, ...who, ...figures];
}

function Page({ samples }: { samples: boolean }) {
  const { show } = useToast(), [view, setView] = useScreenState<View>('QuotaWorkspace.Page.view', samples ? 'samples' : 'bulk'), [month, setMonth] = useScreenState('QuotaWorkspace.Page.month', ''), [sampleMonth, setSampleMonth] = useScreenState('QuotaWorkspace.Page.sampleMonth', ''), [open, setOpen] = useState<Open | null>(null), [only, setOnly] = useScreenState('QuotaWorkspace.Page.only', '');
  const { data, error, load } = useLists({ report: '/quota' }), d = data.report as QuotaReport | undefined, at = month || d?.month || '';
  const jobs = useLists({ jobs: `/quota/jobs?month=${at}` }), use = useLists({ use: `/quota/samples${sampleMonth ? `?month=${sampleMonth}` : ''}` });
  const reload = useCallback(() => { load(); jobs.load(); use.load(); }, [load, jobs.load, use.load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(load, 180_000); return () => clearInterval(t); }, [load]);
  const close = useCallback(() => setOpen(null), []), done = (t: string) => { show(t); setOpen(null); reload(); };
  const lines = useMemo(() => new Map((d?.rows || []).map((l) => [l.id, l])), [d]);
  if (!d || !Array.isArray(d.rows)) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const u = use.data.use as { month: string; months: string[]; rows: SampleUse[]; items: SampleItem[] } | undefined, line = open && 'id' in open ? lines.get(open.id) : undefined, waiting = d.open.filter((o) => o.lines.length), looseJobs = waiting.reduce((a, o) => a + o.jobs, 0), looseSamples = waiting.reduce((a, o) => a + o.samples, 0);
  const months = <PickList aria-label="Shipment month" value={at} onText={setMonth} options={d.months.map((m) => [m, monthText(m)])} />;
  return (
    <div className="fl-page">
      <PageActions>
        {view === 'lines' && d.can && <><Button onClick={() => setOpen({ kind: 'target' })}>Sales target</Button><Button variant="primary" onClick={() => setOpen({ kind: 'new' })}>+ Sub-brand</Button></>}
      </PageActions>
      <LoadError error={error || jobs.error || use.error} retry={reload} />
      <Tools>
        <Tabs value={view} onChange={(v) => { setView(v); setOnly(''); }} items={samples ? [['samples', 'Samples'], ['lines', 'Sub-brands', waiting.length]] : [['bulk', 'Bulk'], ['months', 'All months'], ['orders', 'Orders'], ['samples', 'Samples'], ['lines', 'Sub-brands', waiting.length]]} />
        <span className="spacer" />
        {(view === 'bulk' || view === 'orders') && months}
        {view === 'samples' && u && <PickList aria-label="Sample month" value={u.month} onText={setSampleMonth} options={(u.months.includes(u.month) ? u.months : [...u.months, u.month]).map((m) => [m, monthText(m)])} />}
      </Tools>
      {!d.rows.length && view !== 'lines' && <Alert tone="info" action={d.can ? <Button size="sm" onClick={() => setView('lines')}>Set quota</Button> : undefined}>No quota is set yet</Alert>}
      {(view === 'bulk' ? looseJobs : view === 'samples' ? looseSamples : 0) > 0 && <Alert tone="warn" action={<Button size="sm" onClick={() => setView('lines')}>Choose</Button>}>{view === 'bulk' ? `${fmtNum(looseJobs)} jobs` : `${fmtNum(looseSamples)} samples`} have no sub-brand yet</Alert>}
      {view === 'bulk' && <Bulk d={d} month={at} onOpen={(id) => (id ? setOpen({ kind: 'line', id }) : setView('lines'))} />}
      {view === 'months' && <Months d={d} onOpen={(id) => setOpen({ kind: 'line', id })} />}
      {view === 'orders' && <Orders rows={(jobs.data.jobs?.rows || []) as QuotaJob[]} loading={!jobs.ready} lines={lines} only={only} onAll={() => setOnly('')} month={at} onOpen={d.can ? (job) => setOpen({ kind: 'job', job }) : undefined} />}
      {view === 'samples' && u && <Samples d={d} use={u} onOpen={(id) => (id ? setOpen({ kind: 'styles', id }) : setView('lines'))} />}
      {view === 'lines' && <><Unplaced d={d} onSaved={(t) => { show(t); reload(); }} /><Lines d={d} onOpen={d.can ? (id) => setOpen({ kind: 'edit', id }) : undefined} /></>}
      {open?.kind === 'line' && line && <LinePanel key={line.id} d={d} line={line} month={at} onClose={close} onSaved={done} onOrders={(m) => { setMonth(m); setOnly(line.id); setView('orders'); close(); }} />}
      {open?.kind === 'styles' && line && u && <ItemsPanel line={line} month={u.month} items={u.items.filter((i) => i.lineId === line.id)} onClose={close} />}
      {(open?.kind === 'new' || (open?.kind === 'edit' && line)) && <LineForm key={line?.id} line={line} stopped={d.stopped} onClose={close} onSaved={done} />}
      {open?.kind === 'target' && <TargetPanel d={d} onClose={close} onSaved={done} />}
      {open?.kind === 'job' && <PickPanel job={open.job} rows={d.rows} onClose={close} onSaved={done} />}
    </div>
  );
}

/** Quota against orders on a dashboard: bulk, or samples by their type. The buyer chosen on the page narrows it. A sub-brand opens the Quota page. */
export function QuotaBlock({ samples = false, buyer = '' }: { samples?: boolean; buyer?: string }) {
  const [month, setMonth] = useScreenState('QuotaWorkspace.QuotaBlock.month', ''), { data } = useLists({ report: '/quota' }), { data: s } = useLists({ use: `/quota/samples${samples && month ? `?month=${month}` : ''}` }), router = useRouter();
  const all = data.report as QuotaReport | undefined, use = s.use as { month: string; months: string[]; rows: SampleUse[]; items: SampleItem[] } | undefined; if (!Array.isArray(all?.rows) || (samples && !use)) return <SkeletonTable rows={4} />;
  const d = { ...all, rows: all.rows.filter((r) => !buyer || r.buyers.some((b) => b.toLowerCase() === buyer.toLowerCase())), loose: buyer ? {} : all.loose }, at = samples ? use!.month : month || d.month, months = samples ? [...new Set([...use!.months, at])].sort() : d.months, go = () => router.push(samples ? '/modules/sample-room/quota' : '/modules/quota');
  return <section className="ap-card"><h3 className="qt-title">{samples ? 'Sample quota' : 'Quota and orders'}<span><PickList aria-label="Quota month" value={at} onText={setMonth} options={months.map((m) => [m, monthText(m)])} /> <Button size="sm" onClick={go}>Quota page</Button></span></h3>{samples ? <Samples d={d} use={use!} onOpen={go} /> : <Bulk d={d} month={at} onOpen={go} />}</section>;
}

/** One month: quota, orders, projection and what is left, for every sub-brand. */
function Bulk({ d, month, onOpen }: { d: QuotaReport; month: string; onOpen: (id: string) => void }) {
  const loose = d.loose[month], blank = { team: '', leader: '', buyers: [], monthQty: null, devQuota: null, smsQuota: null, otherQuota: null, people: [] };
  const rows: Row[] = [...d.rows, ...(loose && (loose.ordered || loose.projected || loose.confirmed) ? [{ ...blank, id: '', name: LOOSE, loose: true, months: { [month]: { ...loose, quota: null, accepted: 0, typed: false } } }] : [])], c = (r: Row) => r.months[month] || { quota: null, ordered: 0, accepted: 0, jobs: 0, projected: 0, typed: false, confirmed: 0 };
  const n = (key: string, header: string, f: (r: Row) => number, width = 110): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit: 'pcs', value: f, render: (r) => (f(r) ? fmtNum(f(r)) : '') }), over = d.rows.filter((r) => levelOf(c(r).ordered, c(r).quota) === 'over');
  return <DataGrid storageKey="quota-bulk" exportName={`quota-${month}`} rows={rows} rowKey={(r) => r.id || 'none'} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No sub-brand"
    toolbarLeft={<Figures items={[['Quota', total(rows, (r) => c(r).quota || 0), 'pcs'], ['Ordered', total(rows, (r) => c(r).ordered), 'pcs'], ['Projected', total(rows, (r) => c(r).projected), 'pcs', 'mid'], ['Over quota', over.length, 'sub-brands', 'balance']]} />}
    columns={columnsOf([n('quota', 'Quota', (r) => c(r).quota || 0), n('ordered', 'Ordered', (r) => c(r).ordered), { key: 'jobs', header: 'Jobs', width: 70, numeric: true, total: true, value: (r) => c(r).jobs || null }, { key: 'left', header: 'Left', width: 120, numeric: true, value: (r) => leftOf(c(r).ordered, c(r).quota), render: (r) => <Left used={c(r).ordered} quota={c(r).quota} /> },
      { key: 'used', header: 'Used', width: 150, numeric: true, value: (r) => usedPct(c(r).ordered, c(r).quota), render: (r) => <Used used={c(r).ordered} quota={c(r).quota} />, totalOf: (l) => { const q = total(l, (r) => c(r).quota || 0); return q ? `${Math.round((total(l, (r) => c(r).ordered) / q) * 100)}%` : ''; } },
      n('projected', 'Projected', (r) => c(r).projected), n('expected', 'Ordered + projected', (r) => expected(c(r)), 150), { key: 'after', header: 'Left after projection', width: 160, numeric: true, value: (r) => leftOf(expected(c(r)), c(r).quota), render: (r) => <Left used={expected(c(r))} quota={c(r).quota} /> },
      { key: 'state', header: 'State', width: 110, value: (r) => (r.loose ? '' : LEVEL[levelOf(c(r).ordered, c(r).quota)]), render: (r) => { if (r.loose) return null; const l = levelOf(c(r).ordered, c(r).quota); return <Badge tone={TONE[l]}>{LEVEL[l]}</Badge>; } },
      { ...n('confirmed', 'Order Summary', (r) => c(r).confirmed, 130), hiddenByDefault: !d.summaryDate }])} />;
}

/** Every month beside each other: orders with projection over the quota of that month. */
function Months({ d, onOpen }: { d: QuotaReport; onOpen: (id: string) => void }) {
  const from = d.months.filter((m) => m >= d.month), sum = (m: string, f: 'quota' | 'both') => d.rows.reduce((a, r) => a + (f === 'quota' ? r.months[m].quota || 0 : expected(r.months[m])), 0);
  return <DataGrid storageKey="quota-months" exportName="quota-months" rows={d.rows as Row[]} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No sub-brand" toolbarLeft={<Figures items={from.slice(0, 4).map((m) => [monthText(m), sum(m, 'quota') ? `${Math.round((sum(m, 'both') / sum(m, 'quota')) * 100)}%` : '—'])} />}
    columns={columnsOf([...from.map((m): GridColumn<Row> => ({ key: m, header: monthText(m), width: 125, numeric: true, total: true, unit: 'pcs', value: (r) => expected(r.months[m]), render: (r) => { const c = r.months[m], v = expected(c); return v || c.quota ? <span className={`qt-cell is-${levelOf(v, c.quota)}`}><b>{v ? fmtNum(v) : '—'}</b><small>{c.quota === null ? '' : `of ${fmtNum(c.quota)}`}</small></span> : null; } }))], false)} />;
}

/** The orders behind the figures, each with its sub-brand. */
function Orders({ rows, loading, lines, only, onAll, month, onOpen }: { rows: QuotaJob[]; loading: boolean; lines: Map<string, QuotaLine>; only: string; onAll: () => void; month: string; onOpen?: (j: QuotaJob) => void }) {
  const list = only ? rows.filter((r) => r.lineId === only) : rows, name = (r: QuotaJob) => (r.lineId && lines.get(r.lineId)?.name) || LOOSE;
  return <>
    {only && <Tools><Button size="sm" onClick={onAll}>✕ {lines.get(only)?.name}</Button></Tools>}
    <DataGrid storageKey="quota-orders" exportName={`quota-orders-${month}`} rows={list} rowKey={(r) => `${r.styleId}${r.month}`} loading={loading} frozenColumns={2} onRowClick={onOpen} emptyText="No order leaves in this month" columns={[
      { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo) }, { key: 'style', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'line', header: 'Sub-brand', width: 240, value: name, render: (r) => (r.lineId ? name(r) : <span className="qt-none">{LOOSE}</span>) },
      { key: 'merch', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'ccd', header: 'CCD', width: 100, value: (r) => fmtDate(r.ccd), order: (r) => r.ccd },
      { key: 'accepted', header: 'Planning', width: 110, value: (r) => (r.accepted ? 'Accepted' : 'Waiting'), render: (r) => <Badge tone={r.accepted ? 'done' : 'mid'}>{r.accepted ? 'Accepted' : 'Waiting'}</Badge> }, { key: 'reason', header: 'Reason over quota', width: 220, value: (r) => (r.reason ? [r.reason, r.reasonBy].filter(Boolean).join(' · ') : '') },
    ]} />
  </>;
}

/** Samples of a month: Offer / Development and Others by month, SMS by collection. */
function Samples({ d, use, onOpen }: { d: QuotaReport; use: { month: string; rows: SampleUse[]; items: SampleItem[] }; onOpen: (id: string) => void }) {
  const by = new Map(use.rows.map((r) => [r.lineId, r])), empty: SampleUse = { lineId: '', dev: 0, other: 0, colls: [], waiting: 0 }, rows: SampleRow[] = d.rows.map((r) => ({ ...r, ...(by.get(r.id) || empty) })), sms = (r: SampleRow) => r.colls[0]?.used || 0, sum = (f: (r: SampleRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const three = (key: string, band: string, used: (r: SampleRow) => number, quota: (r: SampleRow) => number | null): GridColumn<SampleRow>[] => [{ key: `${key}q`, header: 'Quota', band, width: 85, numeric: true, total: true, value: quota, render: (r) => dash(quota(r)) }, { key, header: 'Ordered', band, width: 90, numeric: true, total: true, value: (r) => used(r) || null }, { key: `${key}l`, header: 'Left', band, width: 95, numeric: true, value: (r) => leftOf(used(r), quota(r)), render: (r) => <Left used={used(r)} quota={quota(r)} /> }];
  const over = rows.filter((r) => [levelOf(r.dev, r.devQuota), levelOf(sms(r), r.smsQuota), levelOf(r.other, r.otherQuota)].includes('over')).length, smsCols = three('sms', 'SMS, per collection', sms, (r) => r.smsQuota);
  smsCols.splice(1, 0, { key: 'coll', header: 'Collection', band: 'SMS, per collection', width: 130, value: (r) => r.colls.map((c) => c.coll || 'No no.').join(', '), render: (r) => r.colls.map((c) => (r.colls.length > 1 ? `${c.coll || 'No no.'} (${c.used})` : c.coll || 'No no.')).join(', ') });
  return <DataGrid storageKey="quota-samples" exportName={`sample-quota-${use.month}`} rows={rows} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No sub-brand" toolbarLeft={<Figures items={[['Offer / Development', sum((r) => r.dev), 'styles'], ['SMS', sum(sms), 'styles'], ['Others', sum((r) => r.other), 'styles'], ['Over quota', over, 'sub-brands', 'balance']]} />}
    columns={columnsOf([...three('dev', 'Offer / Development, per month', (r) => r.dev, (r) => r.devQuota), ...smsCols, ...three('other', 'Others (PP, Fit, Photo, BPS, Test), per month', (r) => r.other, (r) => r.otherQuota), { key: 'waiting', header: 'Waiting for dates', width: 130, numeric: true, total: true, value: (r) => r.waiting || null }])} />;
}

/** The quota itself. */
function Lines({ d, onOpen }: { d: QuotaReport; onOpen?: (id: string) => void }) {
  const n = (key: 'monthQty' | 'devQuota' | 'smsQuota' | 'otherQuota', header: string, unit: string, width = 130): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit, value: (r) => r[key], render: (r) => dash(r[key]) });
  return <DataGrid storageKey="quota-lines" exportName="quota" rows={d.rows as Row[]} rowKey={(r) => r.id} frozenColumns={2} onRowClick={onOpen && ((r) => onOpen(r.id))} emptyText="No quota yet. Import the quota file on Factory Reports, or add a sub-brand" columns={columnsOf([n('monthQty', 'Bulk, pcs a month', 'pcs', 150), n('devQuota', 'Offer / Dev, a month', 'styles', 160), n('smsQuota', 'SMS, a collection', 'styles', 150), n('otherQuota', 'Others, a month', 'styles', 140)])} />;
}
