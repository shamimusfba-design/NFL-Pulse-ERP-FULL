'use client';
import { useRouter } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart } from 'recharts';
import { paleOf } from '../../lib/cross-filter';
import { fmtDay, fmtNum } from '../../lib/format';
import { By, cutSamples, hitRate, MATERIALS, NOW, overQuota, QUOTA_KINDS, QuotaCell, SampleFilter, soonDay, summaryOf, SumRow } from '../../lib/sample-list';
import { monthText } from '../../lib/week';
import { FX_PIE, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import { DataGrid, GridColumn } from '../ui';
import { Tabs } from '../fabric/kit';
import { KIND } from './sample';
import { byDue, sampleColumns, SampleFilters, ViewProps } from './SampleTracking';

type View = 'samples' | By;
const SLICE = { ORDERED: '#16a34a', OPEN: '#94a3b8', DROPPED: '#dc2626' }, NAME: Record<By, string> = { buyer: 'Buyer', brand: 'Sub-brand', merchandiser: 'Merchandiser', kind: 'Sample type' }, VIEWS: [View, string][] = [['samples', 'Samples'], ['buyer', 'By buyer'], ['brand', 'By sub-brand'], ['merchandiser', 'By merchandiser'], ['kind', 'By type']], QUOTA_NAME = { dev: 'Offer / Development', sms: 'SMS', other: 'Others' };
const none = <span className="sd-none">–</span>, daysPast = (due: string, today: string) => Math.round((Date.parse(today) - Date.parse(due)) / 864e5);

/** What needs attention, where the samples stand, a line per buyer, and the samples themselves. A click on any part filters the page. */
export function SampleHome({ d, filter: f, setFilter, onOpen }: ViewProps) {
  const { today } = d, router = useRouter(), fx = useFxScope(), [view, setView] = useState<View>('samples'), [month, setMonth] = useState(d.quota.months[0]);
  const cut = (...without: (keyof SampleFilter)[]) => cutSamples(d.rows, f, today, without), now = (k: string) => setFilter({ ...f, now: f.now === k ? '' : k });
  const rows = useMemo(() => cutSamples(d.rows, f, today).sort(byDue), [d.rows, f, today]), c = useMemo(() => sampleColumns(today), [today]), brandBuyer = useMemo(() => new Map(d.rows.map((r) => [r.brand, r.buyer])), [d.rows]);
  const all = cut('now'), open = all.filter((r) => !r.ended), soon = all.filter((r) => NOW.soon(r, today)), late = all.filter((r) => r.delayed), oldest = late.map((r) => r.due!).sort()[0], toApprove = all.filter((r) => r.tnaState === 'TO_APPROVE').length;
  const week = Array.from({ length: 8 }, (_, i) => soonDay(today, i)).map((day) => ({ day, n: soon.filter((r) => r.due === day).length })), top = Math.max(1, ...week.map((x) => x.n));
  // How many became an order is asked of every sample of the style, finished ones too.
  const hit = hitRate(cut('hit', 'now', 'status')), slices = ([['ORDERED', hit.ordered], ['OPEN', hit.open], ['DROPPED', hit.dropped]] as const).filter(([, n]) => n);
  const lines = d.quota.lines.filter((l) => (!f.brand || l.name === f.brand) && (!f.buyer || brandBuyer.get(l.name) === f.buyer) && (!f.merchandiser || (l.people[month] || []).some((p) => p.name === f.merchandiser))), over = overQuota(lines, month);
  const ends = new Set(d.rows.filter((r) => r.ended).map((r) => r.status));
  // The way of a sample shows only the steps some sample stands on. Finished ones are outside "Open", so a click on them leaves it.
  const held = cut('status', ...(f.now === 'open' ? ['now' as const] : [])), way = d.status.filter((s) => d.rows.some((r) => r.status === s)).map((s) => { const l = held.filter((r) => r.status === s); return { s, n: l.length, late: l.filter((r) => r.delayed).length }; });
  const toStatus = (s: string) => setFilter({ ...f, status: f.status === s ? '' : s, now: f.status === s ? 'open' : ends.has(s) && f.now === 'open' ? '' : f.now });
  const by: By = view === 'samples' ? 'buyer' : view, go = (key: string, more: Partial<SampleFilter> = {}) => { setFilter({ ...f, ...more, [by]: key }); setView('samples'); };
  const table = <span className="sd-table"><Tabs value={view} onChange={setView} items={VIEWS} />{view !== 'samples' && view !== 'kind' && d.quota.lines.length > 0 && <select className="sd-pick" aria-label="Month of the quota" value={month} onChange={(e) => setMonth(e.target.value)}>{d.quota.months.map((m) => <option key={m} value={m}>Quota {monthText(m)}</option>)}</select>}</span>;
  return <>
    <div className="sd-band" role="group" aria-label="Samples" {...fx}>
      <button type="button" className="sd-cell" aria-pressed={f.now === 'open'} onClick={() => now('open')}><span><span>Open samples</span><strong data-fx-count>{fmtNum(open.length)}</strong><small>{fmtNum(open.reduce((n, r) => n + r.qty, 0))} pcs</small></span></button>
      <button type="button" className="sd-cell is-amber" aria-pressed={f.now === 'soon'} onClick={() => now('soon')}><span><span>Due in 7 days</span><strong data-fx-count>{fmtNum(soon.length)}</strong><small>{fmtNum(soon.reduce((n, r) => n + r.qty, 0))} pcs</small></span><span className="sd-days" aria-hidden="true">{week.map((x) => <i key={x.day} title={`${fmtDay(x.day)}: ${fmtNum(x.n)}`} style={{ height: `${(x.n / top) * 100}%` }} />)}</span></button>
      <button type="button" className="sd-cell is-red" aria-pressed={f.now === 'late'} onClick={() => now('late')}><span><span>Delayed</span><strong data-fx-count>{fmtNum(late.length)}</strong><small>{oldest ? `up to ${fmtNum(daysPast(oldest, today))} days` : 'None'}</small></span></button>
      <button type="button" className="sd-cell" aria-pressed={f.hit === 'ORDERED'} title="Styles sampled as SMS, and how many of them became an order. Order confirmed = a job with the same buyer and style number, or the buyer's yes on the style." onClick={() => setFilter({ ...f, ...(f.hit ? { hit: '', now: 'open' } : { hit: 'ORDERED', now: '' }) })}><span><span>SMS hit rate</span><strong>{hit.pct === null ? '–' : `${fmtNum(hit.pct)}%`}</strong><small>{hit.made ? `${fmtNum(hit.ordered)} of ${fmtNum(hit.made)} ordered` : 'No SMS sample'}</small></span>{hit.made > 0 && <span className="sd-ring" aria-hidden="true"><ResponsiveContainer width="100%" height={48}><PieChart><Pie {...FX_PIE} data={slices.map(([key, value]) => ({ key, value }))} dataKey="value" innerRadius={14} outerRadius={23} paddingAngle={2}>{slices.map(([key]) => <Cell key={key} fill={SLICE[key]} {...paleOf(f, 'hit', key)} />)}</Pie></PieChart></ResponsiveContainer></span>}</button>
      <button type="button" className={`sd-cell${over.length ? ' is-red' : ''}`} title={over.map((x) => `${x.name}, ${QUOTA_NAME[x.kind]}: ${fmtNum(x.over)} over`).join('\n') || undefined} onClick={() => setView('brand')}><span><span>Over quota, {monthText(month)}</span><strong data-fx-count>{d.quota.lines.length ? fmtNum(over.length) : '–'}</strong><small>{over.length ? `${over[0].name} +${fmtNum(over[0].over)}` : d.quota.lines.length ? 'None' : 'No quota is set'}</small></span></button>
      <button type="button" className="sd-cell is-amber" onClick={() => router.push('/merchandising-sample?view=tna')}><span><span>T&A to approve</span><strong data-fx-count>{fmtNum(toApprove)}</strong><small>Sample Planning</small></span></button>
    </div>
    <div className="sd-way" role="group" aria-label="Present status">{way.map((x) => <button key={x.s} type="button" aria-pressed={f.status === x.s} className={[f.status && f.status !== x.s ? 'is-pale' : '', ends.has(x.s) ? 'is-end' : '', x.n ? '' : 'is-zero'].filter(Boolean).join(' ') || undefined} onClick={() => toStatus(x.s)}><b>{fmtNum(x.n)}{x.late > 0 && <em>{fmtNum(x.late)} delayed</em>}</b><span>{x.s}</span></button>)}</div>
    <SampleFilters d={d} filter={f} setFilter={setFilter} short />
    {view === 'samples' ? <DataGrid storageKey="sample-home-2" exportName="samples" rows={rows} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here" toolbarLeft={table}
      columns={[c.buyer, c.styleNo, c.kind, c.colours, c.qty, c.due, c.status, c.merchandiser, c.brand, c.labDip, c.trims, c.yarn, c.hit, c.jobNo, { ...c.start, hiddenByDefault: true }, { ...c.delayReason, hiddenByDefault: true }, { ...c.sent, hiddenByDefault: true }, { ...c.received, hiddenByDefault: true }, { ...c.coll, hiddenByDefault: true }]} />
      : <DataGrid key={view} storageKey={`sample-sum-${view}`} exportName={`samples-by-${view}`} rows={summaryOf(cut('now', by), by, today, d.quota.lines, month, brandBuyer)} rowKey={(r) => r.key} frozenColumns={1} onRowClick={(r) => go(r.key)} emptyText="No sample here" toolbarLeft={table} columns={sumColumns(by, d.quota.lines.length > 0 && by !== 'kind', go)} />}
  </>;
}

/** The columns of a summary table. Every figure opens exactly its samples. */
function sumColumns(by: By, quotas: boolean, go: (key: string, more?: Partial<SampleFilter>) => void): GridColumn<SumRow>[] {
  const open = (r: SumRow, text: React.ReactNode, more: Partial<SampleFilter>, bad?: boolean) => <button type="button" className={`sd-num${bad ? ' mj-bad' : ''}`} onClick={(e) => { e.stopPropagation(); go(r.key, more); }}>{text}</button>;
  const count = (key: 'open' | 'soon' | 'late' | 'done', header: string, now: string, bad?: boolean): GridColumn<SumRow> => ({ key, header, width: 104, numeric: true, total: true, value: (r) => r[key] || null, render: (r) => (r[key] ? open(r, fmtNum(r[key]), { now }, bad) : none) });
  const quota = (q: QuotaCell) => (!q || (!q.used && !q.over) ? '' : `${fmtNum(q.used)}${q.quota !== null ? ` of ${fmtNum(q.quota)}` : ''}${q.over ? ` (+${fmtNum(q.over)})` : ''}`);
  return [
    { key: 'name', header: NAME[by], width: 170, value: (r) => (by === 'kind' ? KIND[r.key] || r.key : r.key) }, count('open', 'Open', 'open'), { key: 'pcs', header: 'Open pcs', width: 96, numeric: true, total: true, unit: 'pcs', value: (r) => r.pcs || null }, count('soon', 'Due in 7 days', 'soon'), count('late', 'Delayed', 'late', true), count('done', 'Finished', 'done'),
    { key: 'hit', header: 'SMS orders', width: 124, value: (r) => (r.hit.made ? `${r.hit.ordered} of ${r.hit.made}` : ''), order: (r) => r.hit.pct ?? -1, render: (r) => (r.hit.made ? open(r, `${fmtNum(r.hit.ordered)} of ${fmtNum(r.hit.made)}, ${fmtNum(r.hit.pct || 0)}%`, { hit: 'ORDERED', now: '' }) : none) },
    ...(quotas ? QUOTA_KINDS.map(([k, header]): GridColumn<SumRow> => ({ key: k, header, width: 116, value: (r) => quota(r.quota[k]), order: (r) => (r.quota[k]?.over || 0) * 1e4 + (r.quota[k]?.used || 0), render: (r) => (quota(r.quota[k]) ? <span title={r.quota[k]!.about} className={r.quota[k]!.over ? 'mj-bad' : undefined}>{quota(r.quota[k])}</span> : none) })) : []),
    ...MATERIALS.map(([k, header]): GridColumn<SumRow> => ({ key: k, header, width: 112, value: (r) => (r.materials[k].told ? `${r.materials[k].fine} of ${r.open}` : 'No update'), order: (r) => (r.open ? r.materials[k].fine / r.open : 0) })),
  ];
}
