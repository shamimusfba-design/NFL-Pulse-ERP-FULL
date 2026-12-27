'use client';
import React, { useCallback, useState } from 'react';
import { toggle } from '../../lib/cross-filter';
import { fmtNum } from '../../lib/format';
import { group } from '../../lib/ie';
import type { QualityFilter } from '../../lib/quality';
import type { Quick } from '../../lib/quick';
import { countRows, CountRow, KnitRow, Lot, sum, YarnCut } from '../../lib/yarn';
import { Kpis, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarItem, BarKey, BarList, Card, DataGrid, GridColumn, useCross } from '../ui';
import '../merch/merch.css';

const AGE: [Lot['idleClass'], string, BarItem['parts'][number][1]][] = [['ACTIVE', 'Up to 90 days', 'green'], ['SLOW', '91 to 180 days', 'amber'], ['DEAD', 'Over 180 days', 'red'], ['NO_DATE', 'No receive date', 'blue']];
const LEVEL: StatusMap = { PIPELINE_LOW: ['Below minimum', 'red'], BELOW_MOQ_COVERED: ['On the way', 'amber'], OK: ['Sufficient', 'green'], NO_MOQ: ['No minimum set', null], NO_COUNT: ['Count missing', 'amber'] };
const n = (v: number) => fmtNum(Math.round(v)), lotsText = (v: number) => `${n(v)} ${v === 1 ? 'lot' : 'lots'}`;
const kgCol = (key: keyof CountRow, header: string, width = 105): GridColumn<CountRow> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(Number(r[key])) || null, render: (r) => (Number(r[key]) ? n(Number(r[key])) : '') });
const COLS: GridColumn<CountRow>[] = [
  { key: 'code', header: 'Yarn count', width: 135, value: (r) => r.code, render: (r) => <strong>{r.code}</strong> }, kgCol('stock', 'Stock'), kgCol('reserved', 'Reserved'), kgCol('free', 'Free'), { key: 'status', header: 'Status', width: 135, value: (r) => statusText(LEVEL, r.status), render: (r) => <Status map={LEVEL} value={r.status} /> },
  kgCol('minimum', 'Minimum stock', 120), kgCol('onOrder', 'On order'), kgCol('need', 'Jobs need'), kgCol('hold', 'QC not passed', 115), kgCol('dead', 'Over 180 days', 115), { key: 'lots', header: 'Lots', width: 70, numeric: true, total: true, value: (r) => r.lots }, { key: 'composition', header: 'Composition', width: 130, value: (r) => r.composition }, { key: 'shade', header: 'Shade', width: 90, value: (r) => r.shade },
];
const QUICK: Quick<CountRow>[] = [{ key: 'low', label: 'Below minimum', tone: 'red', test: (r) => r.status === 'PIPELINE_LOW' }, { key: 'free', label: 'Free yarn', tone: 'green', test: (r) => r.free > 0 }];

/** The yarn store: what lies there, what knitting takes next, what may not be given; how old the stock is and the largest counts; then every count, or every lot. */
export default function YarnStock({ cut, wide, issue, filter, setFilter, quick, lots: lotList }: { cut: YarnCut; /** without the chosen count, for the chart of the counts */ wide: YarnCut; issue: KnitRow[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; /** the buttons of the lots; the cards use QC and DEAD */ quick: Quick<Lot>[]; lots: (table: ReturnType<ReturnType<typeof useCross<Lot>>['table']>) => React.ReactNode }) {
  const [by, setBy] = useState<'count' | 'lot'>('count'), fx = useFxScope(), x = useCross<Lot>(quick, { age: { of: (l) => l.idleClass, name: (id) => AGE.find(([k]) => k === id)?.[1] || id } }), y = useCross<CountRow>(QUICK);
  // two lists behind one set of cards: a choice in the counts narrows the lots, and the other way round
  const counted = (l: Lot[], c: YarnCut) => countRows(l, c.counts, l === c.lots), all = counted(cut.lots, cut), some = y.rows(all), codes = some === all ? null : new Set(some.map((r) => r.code)), inCounts = useCallback((l: Lot[]) => (codes ? l.filter((r) => codes.has(r.countCode || 'No count written')) : l), [codes]);
  const lots = inCounts(x.rows(cut.lots)), seen = inCounts(x.rows(cut.lots, 'cards')), rows = counted(x.rows(cut.lots), cut), top = y.rows(countRows(x.rows(wide.lots), wide.counts, false)).filter((r) => r.stock).filter((r, i) => i < 6 || r.id === filter.floor);
  const ages = group(inCounts(x.rows(cut.lots, 'age')), (l) => l.idleClass), held = seen.filter((l) => l.qcStatus !== 'PASSED'), dead = seen.filter((l) => l.idleClass === 'DEAD'), kg = (l: Lot[]) => sum(l, (r) => r.balanceKg), on = quick.find((q) => q.key === x.cards.picked);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'Stock', value: kg(seen), unit: `kg · ${lotsText(seen.length)}`, tone: 'green' }, { label: 'To issue to knitting', value: sum(issue, (l) => l.yarnNeedKg), unit: `kg · ${n(issue.length)} programs`, tone: 'blue' },
      { label: 'QC not passed', value: kg(held), unit: `kg · ${lotsText(held.length)}`, tone: 'amber', pick: 'QC' }, { label: 'Over 180 days', value: kg(dead), unit: `kg · ${lotsText(dead.length)}`, tone: 'red', pick: 'DEAD' },
    ]} />
    {cut.lots.length > 0 && <div className="mh-two" {...fx}>
      <Card title="Age of the stock"><BarList items={AGE.flatMap(([id, name, tone]) => { const l = ages.get(id); return l ? [{ id, name, parts: [[kg(l), tone]] as BarItem['parts'], value: `${n(kg(l))} kg`, sub: lotsText(l.length) }] : []; })} {...x.chart('age')} /></Card>
      <Card title="Largest counts in stock" action={<BarKey items={[['blue', 'Reserved'], ['green', 'Free']]} />}><BarList items={top.map((r) => { const part = Math.min(r.stock, r.reserved); return { id: r.id, name: r.code, parts: [[part, 'blue'], [r.stock - part, 'green']], value: `${n(r.stock)} kg`, sub: lotsText(r.lots) }; })} picked={filter.floor} onPick={(id) => id !== 'none' && setFilter(toggle(filter, 'floor', id))} /></Card>
    </div>}
    <Tools><Tabs value={by} onChange={setBy} items={[['count', 'By count'], ['lot', 'By lot']]} /></Tools>
    {by === 'lot' ? lotList({ ...x.table(cut.lots), rows: lots.length === cut.lots.length ? cut.lots : inCounts(x.table(cut.lots).rows) }) : <DataGrid storageKey="yarn-counts" exportName="yarn-stock-by-count" {...y.table(rows)} chips={[...(on ? [{ text: on.label, onClear: () => x.cards.onPick(on.key) }] : []), ...x.chips]} columns={COLS} rowKey={(r) => r.id} frozenColumns={1} emptyText="No yarn here" onRowClick={(r) => { if (r.id !== 'none') setFilter({ ...filter, floor: r.id }); setBy('lot'); }} />}
  </>;
}
