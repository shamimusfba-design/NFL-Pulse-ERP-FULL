'use client';
import React, { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { isPale, paleOf, rowOf, toggle } from '../../lib/cross-filter';
import { fmtNum } from '../../lib/format';
import { barsBy, cutSamples, hitRate, materialBars, QuotaKind, quotaBars, SampleFilter, SHOW_HIT, TODO } from '../../lib/sample-list';
import { monthText } from '../../lib/week';
import { PickList, Tabs } from '../fabric/kit';
import { FX_PIE, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import { BarKey, BarList, Card, DataGrid, Info } from '../ui';
import { KIND } from './sample';
import { byDue, NowTiles, sampleColumns, SampleFilters, TYPE_QUICK, ViewProps } from './SampleTracking';

const SLICE: Record<string, string> = { ORDERED: '#16a34a', OPEN: '#94a3b8', DROPPED: '#dc2626' };

/** Where the samples stand, how many became an order, and who is over the quota. A click on any part filters the page. */
export function SampleHome({ d, filter: f, setFilter, onOpen }: ViewProps) {
  const { today } = d, cut = (...without: (keyof SampleFilter)[]) => cutSamples(d.rows, f, today, without), pick = (k: keyof SampleFilter) => (v: string) => setFilter(toggle(f, k, v));
  const rows = useMemo(() => cutSamples(d.rows, f, today).sort(byDue), [d.rows, f, today]), c = useMemo(() => sampleColumns(today), [today]), fx = useFxScope();
  // How many became an order is asked of every sample of the style, finished ones too.
  const hit = hitRate(cut('hit', 'now', 'status')), slices = (['ORDERED', 'OPEN', 'DROPPED'] as const).map((k) => ({ key: k, name: SHOW_HIT[k], value: k === 'ORDERED' ? hit.ordered : k === 'OPEN' ? hit.open : hit.dropped })).filter((x) => x.value);
  const [month, setMonth] = useState(d.quota.months[0]), [kind, setKind] = useState<QuotaKind>('sms'), [by, setBy] = useState<'brand' | 'merchandiser'>('brand'), quota = quotaBars(d.quota.lines, month, kind, by, { brand: by === 'brand' ? '' : f.brand, merchandiser: by === 'merchandiser' ? '' : f.merchandiser });
  const key = <BarKey items={[['blue', 'In time'], ['red', 'Delayed']]} />;
  return <>
    <NowTiles d={d} filter={f} setFilter={setFilter} />
    <div className="sl-cards" {...fx}>
      <Card title="Present status" action={key}><BarList items={barsBy(cut('status'), (r) => r.status, d.status)} picked={f.status} onPick={pick('status')} empty="No sample here" /></Card>
      <Card title="SMS hit rate" action={<Info text="Styles sampled as SMS, and how many of them became an order. Order confirmed = a job with the same buyer and style number, or the buyer's yes on the style." />}>
        {hit.made ? <div className="mh-share"><div className="sl-ring"><ResponsiveContainer width="100%" height={210}><PieChart><Pie {...FX_PIE} data={slices} dataKey="value" nameKey="name" innerRadius={62} outerRadius={90} paddingAngle={1} onClick={(x: any) => pick('hit')(rowOf(x).key)}>{slices.map((x) => <Cell key={x.key} fill={SLICE[x.key]} {...paleOf(f, 'hit', x.key)} />)}</Pie><Tooltip formatter={(v) => `${fmtNum(Number(v))} styles`} /></PieChart></ResponsiveContainer><p><strong data-fx-count>{fmtNum(hit.pct || 0)}%</strong><span>{fmtNum(hit.ordered)} of {fmtNum(hit.made)}</span></p></div>
          <ul>{slices.map((x) => <li key={x.key}><i style={{ background: SLICE[x.key] }} /><button type="button" aria-pressed={f.hit === x.key} className={isPale(f, 'hit', x.key) ? 'mh-pale' : undefined} onClick={() => pick('hit')(x.key)}>{x.name}</button><b>{fmtNum(x.value)}</b><em>{fmtNum(Math.round((x.value / hit.made) * 100))}%</em></li>)}<li className="is-sum"><i /><span>SMS styles made</span><b>{fmtNum(hit.made)}</b><em /></li></ul></div> : <p className="mh-none">No SMS sample here</p>}
      </Card>
      <Card title="Samples against quota" action={<PickList aria-label="Month of the quota" value={month} onText={setMonth} options={d.quota.months.map((m) => [m, monthText(m)])} />}>
        <div className="sl-tabs"><Tabs value={kind} onChange={setKind} items={[['dev', 'Offer / Development'], ['sms', 'SMS'], ['other', 'Others']]} /><Tabs value={by} onChange={setBy} items={[['brand', 'Sub-brand'], ['merchandiser', 'Merchandiser']]} /></div>
        <BarList items={quota} picked={f[by]} onPick={pick(by)} empty={d.quota.lines.length ? 'No sample in this month' : 'No quota is set'} />
      </Card>
      <Card title="Lab dip, trims and yarn" action={<BarKey items={[['green', 'Done'], ['blue', 'With buyer'], ['amber', 'Pending'], ['grey', 'No update']]} />}><BarList items={materialBars(cut('labDip', 'trims', 'yarn'))} picked={(['labDip', 'trims', 'yarn'] as const).find((k) => f[k] === TODO)} onPick={(k) => setFilter({ ...toggle({ ...f, labDip: '', trims: '', yarn: '', [k]: f[k as 'trims'] }, k as 'trims', TODO) })} /></Card>
      <Card title="Buyers" action={key}><BarList items={barsBy(cut('buyer'), (r) => r.buyer).slice(0, 10)} picked={f.buyer} onPick={pick('buyer')} empty="No sample here" /></Card>
      <Card title="Sample types" action={key}><BarList items={barsBy(cut('kind'), (r) => r.kind).slice(0, 10).map((x) => ({ ...x, name: KIND[x.name] || x.name }))} picked={f.kind} onPick={pick('kind')} empty="No sample here" /></Card>
    </div>
    <SampleFilters d={d} filter={f} setFilter={setFilter} />
    <DataGrid storageKey="sample-home" exportName="samples" rows={rows} rowKey={(r) => r.id} frozenColumns={2} quick={TYPE_QUICK.filter((q) => d.rows.some(q.test))} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here"
      columns={[c.buyer, c.styleNo, c.kind, c.brand, c.merchandiser, c.colours, c.qty, c.due, c.status, c.labDip, c.trims, c.yarn, c.hit, c.jobNo, { ...c.start, hiddenByDefault: true }, { ...c.delayReason, hiddenByDefault: true }, { ...c.sent, hiddenByDefault: true }, { ...c.received, hiddenByDefault: true }, { ...c.coll, hiddenByDefault: true }]} />
  </>;
}
