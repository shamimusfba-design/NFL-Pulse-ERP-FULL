'use client';
import { useScreenState } from '../../lib/screens';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart } from 'recharts';
import { paleOf } from '../../lib/cross-filter';
import { fmtDay, fmtNum } from '../../lib/format';
import { By, cutSamples, hitRate, MATERIALS, NOW, QUOTA_KINDS, QuotaCell, QuotaUse, quotaUse, SampleFilter, soonDay, summaryOf, SumRow } from '../../lib/sample-list';
import { monthText } from '../../lib/week';
import { FX_PIE, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import { Badge, Button, DataGrid, GridColumn } from '../ui';
import { Tabs } from '../fabric/kit';
import { KIND } from './sample';
import { byDue, forView, sampleColumns, SampleFilters, ViewProps } from './SampleTracking';

type View = 'samples' | 'quota' | By;
const SLICE = { ORDERED: '#16a34a', OPEN: '#94a3b8', DROPPED: '#dc2626' }, NAME: Record<By, string> = { buyer: 'Buyer', brand: 'Sub-brand', merchandiser: 'Merchandiser', kind: 'Sample type' }, VIEWS: [View, string][] = [['samples', 'Samples'], ['buyer', 'By buyer'], ['brand', 'By sub-brand'], ['merchandiser', 'By merchandiser'], ['kind', 'By type'], ['quota', 'Quota']], QUOTA_NAME = { dev: 'Offer / Development', sms: 'SMS', other: 'Others' }, SHORT = { dev: 'Dev', sms: 'SMS', other: 'Others' };
const roomText = (x: QuotaUse) => (x.left === null ? 'No quota' : x.left < 0 ? `${fmtNum(-x.left)} over` : x.left ? `${fmtNum(x.left)} left` : 'Full');
const none = <span className="sd-none">–</span>, daysPast = (due: string, today: string) => Math.round((Date.parse(today) - Date.parse(due)) / 864e5);

/** What needs attention, where the samples stand, a line per buyer, and the samples themselves. A click on any part filters the page. */
export function SampleHome({ d, filter: f, setFilter, onOpen }: ViewProps) {
  const { today } = d, router = useRouter(), fx = useFxScope(), [view, setView] = useScreenState<View>('SampleHome.view', 'samples'), [month, setMonth] = useScreenState('SampleHome.month', d.quota.months[0]);
  const cut = (...without: (keyof SampleFilter)[]) => cutSamples(d.rows, f, today, without), now = (k: string) => setFilter({ ...f, now: f.now === k ? '' : k });
  const rows = useMemo(() => cutSamples(d.rows, f, today).sort(byDue), [d.rows, f, today]), c = useMemo(() => sampleColumns(today), [today]), brandBuyer = useMemo(() => new Map(d.rows.map((r) => [r.brand, r.buyer])), [d.rows]);
  const all = cut('now'), open = all.filter((r) => !r.ended), soon = all.filter((r) => NOW.soon(r, today)), late = all.filter((r) => r.delayed), oldest = late.map((r) => r.due!).sort()[0], toApprove = all.filter((r) => r.tnaState === 'TO_APPROVE').length;
  const week = Array.from({ length: 8 }, (_, i) => soonDay(today, i)).map((day) => ({ day, n: soon.filter((r) => r.due === day).length })), top = Math.max(1, ...week.map((x) => x.n));
  // How many became an order is asked of every sample of the style, finished ones too.
  const asked = cut('hit', 'group', 'now', 'status'), hit = hitRate(asked), sms = hitRate(asked, 'SMS'), pp = hitRate(asked, 'PP'), slices = ([['ORDERED', hit.ordered], ['OPEN', hit.open], ['DROPPED', hit.dropped]] as const).filter(([, n]) => n);
  const lines = d.quota.lines.filter((l) => (!f.brand || l.name === f.brand) && (!f.buyer || brandBuyer.get(l.name) === f.buyer) && (!f.merchandiser || (l.people[month] || []).some((p) => p.name === f.merchandiser))), uses = quotaUse(lines, month), over = new Set(uses.filter((x) => x.state === 'over').map((x) => x.line)).size;
  const own = d.view === 'own', mine = d.view !== 'all', quotaLines = [...new Set(uses.map((x) => x.line))], strip = quotaLines.slice(0, 2), months = <select className="sd-pick" aria-label="Month of the quota" value={month} onChange={(e) => setMonth(e.target.value)}>{d.quota.months.map((m) => <option key={m} value={m}>{mine ? '' : 'Quota '}{monthText(m)}</option>)}</select>;
  const ends = new Set(d.rows.filter((r) => r.ended).flatMap((r) => r.now));
  // The way of a sample shows only the steps some sample stands on. Finished ones are outside "Open", so a click on them leaves it.
  const held = cut('status', ...(f.now === 'open' ? ['now' as const] : [])), way = d.status.filter((s) => d.rows.some((r) => r.now.includes(s))).map((s) => { const l = held.filter((r) => r.now.includes(s)); return { s, n: l.length, late: l.filter((r) => r.delayed).length }; });
  const toStatus = (s: string) => setFilter({ ...f, status: f.status === s ? '' : s, now: f.status === s ? 'open' : ends.has(s) && f.now === 'open' ? '' : f.now });
  const by: By = view === 'samples' || view === 'quota' ? 'buyer' : view, go = (key: string, more: Partial<SampleFilter> = {}) => { setFilter({ ...f, ...more, [by]: key }); setView('samples'); };
  const table = <span className="sd-table"><Tabs value={view} onChange={setView} items={VIEWS.filter(([k]) => !(own && k === 'merchandiser'))} />{!mine && view !== 'samples' && view !== 'kind' && d.quota.lines.length > 0 && months}</span>;
  return <>
    <div className={`sd-band${mine ? ' is-five' : ''}`} role="group" aria-label="Samples" {...fx}>
      <button type="button" className="sd-cell" aria-pressed={f.now === 'open'} onClick={() => now('open')}><span><span>Open samples</span><strong data-fx-count>{fmtNum(open.length)}</strong><small>{fmtNum(open.reduce((n, r) => n + r.qty, 0))} pcs</small></span></button>
      <button type="button" className="sd-cell is-amber" aria-pressed={f.now === 'soon'} onClick={() => now('soon')}><span><span>Due in 7 days</span><strong data-fx-count>{fmtNum(soon.length)}</strong><small>{fmtNum(soon.reduce((n, r) => n + r.qty, 0))} pcs</small></span><span className="sd-days" aria-hidden="true">{week.map((x) => <i key={x.day} title={`${fmtDay(x.day)}: ${fmtNum(x.n)}`} style={{ height: `${(x.n / top) * 100}%` }} />)}</span></button>
      <button type="button" className="sd-cell is-red" aria-pressed={f.now === 'late'} onClick={() => now('late')}><span><span>Delayed</span><strong data-fx-count>{fmtNum(late.length)}</strong><small>{oldest ? `up to ${fmtNum(daysPast(oldest, today))} days` : 'None'}</small></span></button>
      <button type="button" className="sd-cell sd-hit" aria-pressed={f.hit === 'ORDERED'} title={`Styles with an SMS or PP sample, and how many of them became an order.\nSMS: ${fmtNum(sms.made)} styles, ${fmtNum(sms.sent)} sent, ${fmtNum(sms.ordered)} ordered\nPP: ${fmtNum(pp.made)} styles, ${fmtNum(pp.sent)} sent, ${fmtNum(pp.ordered)} ordered\nOrder confirmed = a job with the same buyer and style number, or the buyer's yes on the style.`} onClick={() => setFilter({ ...f, group: '', ...(f.hit ? { hit: '', now: 'open' } : { hit: 'ORDERED', now: '' }) })}><span><span>Hit rate</span><strong>{hit.pct === null ? '–' : `${fmtNum(hit.pct)}%`}</strong><small>{hit.made ? [['SMS', sms] as const, ['PP', pp] as const].filter(([, x]) => x.made).map(([k, x]) => <span key={k}>{k} {fmtNum(x.ordered)} of {fmtNum(x.made)}</span>) : 'No SMS or PP sample'}</small></span>{hit.made > 0 && <span className="sd-ring" aria-hidden="true"><ResponsiveContainer width="100%" height={48}><PieChart><Pie {...FX_PIE} data={slices.map(([key, value]) => ({ key, value }))} dataKey="value" innerRadius={14} outerRadius={23} paddingAngle={2}>{slices.map(([key]) => <Cell key={key} fill={SLICE[key]} {...paleOf(f, 'hit', key)} />)}</Pie></PieChart></ResponsiveContainer></span>}</button>
      {!mine && <button type="button" className={`sd-cell${over ? ' is-red' : ''}`} aria-pressed={view === 'quota'} onClick={() => setView('quota')}><span><span>Over quota, {monthText(month)}</span><strong data-fx-count>{d.quota.lines.length ? fmtNum(over) : '–'}</strong><small>{d.quota.lines.length ? `of ${fmtNum(lines.length)} sub-brands` : 'No quota is set'}</small></span></button>}
      <button type="button" className="sd-cell is-amber" onClick={() => router.push('/modules/sample-orders')}><span><span>{mine ? 'T&A with Planning' : 'T&A to approve'}</span><strong data-fx-count>{fmtNum(toApprove)}</strong><small>{mine ? 'to be approved' : 'Planning'}</small></span></button>
    </div>
    {mine && <div className="sd-quota" role="group" aria-label="Quota"><span className="sd-quota-h">{own ? 'My quota' : 'Team quota'}{d.quota.lines.length > 0 && months}</span>
      {quotaLines.length > strip.length && <Button size="sm" variant="quiet" onClick={() => setView('quota')}>All {fmtNum(quotaLines.length)} sub-brands</Button>}
      {strip.map((line) => <button key={line} type="button" title="Open the quota" onClick={() => setView('quota')}><b>{line}</b>{uses.filter((x) => x.line === line && (own || x.used)).map((x) => <span key={x.key} className={`is-${x.state}`}>{SHORT[x.kind]} <strong>{fmtNum(x.used)}</strong>{x.quota !== null && ` of ${fmtNum(x.quota)}`}<em>{roomText(x)}</em></span>)}</button>)}
      {!strip.length && <span className="sd-none">{d.quota.lines.length ? 'No sample on the quota this month' : 'No quota is set'}</span>}</div>}
    {way.length > 0 && <div className="sd-way" role="group" aria-label="Present status">{way.map((x) => <button key={x.s} type="button" aria-pressed={f.status === x.s} className={[f.status && f.status !== x.s ? 'is-pale' : '', ends.has(x.s) ? 'is-end' : '', x.n ? '' : 'is-zero'].filter(Boolean).join(' ') || undefined} onClick={() => toStatus(x.s)}><b>{fmtNum(x.n)}{x.late > 0 && <em>{fmtNum(x.late)} delayed</em>}</b><span>{x.s}</span></button>)}</div>}
    <SampleFilters d={d} filter={f} setFilter={setFilter} short />
    {view === 'samples' ? <DataGrid storageKey="sample-home-3" exportName="samples" rows={rows} rowKey={(r) => r.id} frozenColumns={3} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here" toolbarLeft={<>{d.can.merch && <Link href="/modules/sample-orders/new" className="nos-btn nos-btn-primary nos-btn-sm">Create work order</Link>}{table}</>}
      columns={forView(d, [c.buyer, c.styleNo, c.picture, c.kind, c.colours, c.qty, c.due, c.status, c.merchandiser, c.brand, c.labDip, c.trims, c.yarn, c.hit, c.jobNo, { ...c.start, hiddenByDefault: true }, { ...c.delayReason, hiddenByDefault: true }, { ...c.sent, hiddenByDefault: true }, { ...c.received, hiddenByDefault: true }, { ...c.coll, hiddenByDefault: true }])} />
      : view === 'quota' ? <DataGrid key="quota" storageKey="sample-quota" exportName="sample-quota" rows={uses} rowKey={(r) => r.key} frozenColumns={1} onRowClick={(r) => { setFilter({ ...f, brand: r.line, now: '' }); setView('samples'); }} emptyText="No quota here" toolbarLeft={table} columns={quotaColumns(own)} />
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
    ...(['SMS', 'PP'] as const).map((g): GridColumn<SumRow> => ({ key: `hit${g}`, header: `${g} to order`, width: 124, value: (r) => (r.hit[g].made ? `${r.hit[g].ordered} of ${r.hit[g].made}` : ''), order: (r) => r.hit[g].pct ?? -1, render: (r) => (r.hit[g].made ? <span title={`${fmtNum(r.hit[g].sent)} sent`}>{open(r, `${fmtNum(r.hit[g].ordered)} of ${fmtNum(r.hit[g].made)}, ${fmtNum(r.hit[g].pct || 0)}%`, { hit: 'ORDERED', group: g, now: '' })}</span> : none) })),
    ...(quotas ? QUOTA_KINDS.map(([k, header]): GridColumn<SumRow> => ({ key: k, header, width: 116, value: (r) => quota(r.quota[k]), order: (r) => (r.quota[k]?.over || 0) * 1e4 + (r.quota[k]?.used || 0), render: (r) => (quota(r.quota[k]) ? <span title={r.quota[k]!.about} className={r.quota[k]!.over ? 'mj-bad' : undefined}>{quota(r.quota[k])}</span> : none) })) : []),
    ...MATERIALS.map(([k, header]): GridColumn<SumRow> => ({ key: k, header, width: 112, value: (r) => (r.materials[k].told ? `${r.materials[k].fine} of ${r.open}` : 'No update'), order: (r) => (r.open ? r.materials[k].fine / r.open : 0) })),
  ];
}

const STATE: Record<QuotaUse['state'], 'balance' | 'mid' | 'done' | 'quiet'> = { over: 'balance', full: 'mid', near: 'mid', open: 'done', none: 'quiet' };
/** Quota, used and left of every sub-brand. A merchandiser sees the own part beside the whole, a leader who used it. */
const quotaColumns = (own: boolean): GridColumn<QuotaUse>[] => [
  { key: 'line', header: 'Sub-brand', width: 190, value: (r) => r.line }, { key: 'kind', header: 'Sample type', width: 170, value: (r) => `${QUOTA_NAME[r.kind]}${r.coll ? `, collection ${r.coll}` : ''}` },
  { key: 'quota', header: 'Quota', width: 84, numeric: true, unit: 'styles', value: (r) => r.quota }, { key: 'used', header: 'Used', width: 150, numeric: true, unit: 'styles', value: (r) => r.used, render: (r) => <span className={`sd-use is-${r.state}`}>{r.quota ? <i aria-hidden="true"><i style={{ width: `${Math.min(100, (r.used / r.quota) * 100)}%` }} /></i> : null}{fmtNum(r.used)}</span> },
  { key: 'left', header: 'Left', width: 112, value: roomText, order: (r) => r.left ?? 1e6, render: (r) => <Badge tone={STATE[r.state]}>{roomText(r)}</Badge> },
  own ? { key: 'mine', header: 'Mine', width: 84, numeric: true, unit: 'styles', value: (r) => r.people.reduce((n, p) => n + p.n, 0) } : { key: 'people', header: 'Used by', width: 300, value: (r) => r.people.map((p) => `${p.name} ${fmtNum(p.n)}`).join(', ') },
  ...(own ? [] : [{ key: 'team', header: 'Team', width: 90, value: (r: QuotaUse) => r.team }]),
];
