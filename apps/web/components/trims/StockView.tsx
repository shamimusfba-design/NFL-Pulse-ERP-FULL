'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Badge, Button, DataGrid, type GridColumn, type GridFold, type GridGroup } from '../ui';
import { fmtNum } from '../../lib/format';
import { inStockQty, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { partsOf, type GoodsParts } from '../../lib/trims-name';
import { qtyText } from '../../lib/trims-history';
import { lotsByItem, type Lot } from '../../lib/trims-lots';
import { Balance, Choice, Place, QC, dateCell, countText, foldedPlace, jobColumn, placeText, type ViewProps } from './shared';

export interface StockRow { key: string; job: TrimsJob; item: TrimsItem; part: GoodsParts; stock: number; lots: Lot[] }

const FILTERS = [
  { key: 'STOCK', label: 'In stock', test: (r: StockRow) => r.stock > 0 },
  { key: 'DUE', label: 'Due', test: (r: StockRow) => !r.job.closedAt && r.item.balanceQty > 0 },
  { key: 'FAIL', label: 'Inspection fail', test: (r: StockRow) => r.item.qualityStatus === 'FAIL' },
  { key: 'NO_PLACE', label: 'Place not confirmed', test: (r: StockRow) => r.stock > 0 && !r.item.locationConfirmed },
  { key: 'NO_QTY', label: 'Quantity missing', test: (r: StockRow) => !r.job.closedAt && r.item.totalOrderQty <= 0 && r.item.receivedQty <= 0 },
  { key: 'ALL', label: 'All', test: () => true },
] as const;

type By = 'jobNo' | 'item' | 'buyer' | 'supplier';
const qty = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);

export default function StockView({ data, jobs, openItem, openJob, printBin }: ViewProps & { openItem: (jobId: string, itemId: string) => void }) {
  const [filter, setFilter] = useScreenState<(typeof FILTERS)[number]['key']>('StockView.filter', 'STOCK');
  const [by, setBy] = useScreenState<By>('StockView.by', 'jobNo');
  // What a supplier still has to bring is the question behind that view.
  const groupBy = (next: By) => { setBy(next); if (next === 'supplier' && filter === 'STOCK') setFilter('DUE'); if (by === 'supplier' && next !== by && filter === 'DUE') setFilter('STOCK'); };
  const lots = useMemo(() => lotsByItem(jobs, data.movements), [jobs, data.movements]);
  const all = useMemo(() => jobs.flatMap((job) => job.items.map((item): StockRow => ({ key: `${job.id}|${item.id}`, job, item, part: partsOf(item), stock: inStockQty(item), lots: lots.get(`${job.id}|${item.id}`)! }))), [jobs, lots]);
  const rows = useMemo(() => all.filter(FILTERS.find((f) => f.key === filter)!.test), [all, filter]);
  // Quantities are never totalled here: the lines are in different units.
  const columns = useMemo((): GridColumn<StockRow>[] => [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.job.buyer },
    jobColumn((r) => r.job.jobNo),
    { key: 'item', header: 'Item', width: 220, value: (r) => r.part.name, render: (r) => <span title={r.part.name}>{r.part.name}</span> },
    { key: 'colour', header: 'Colour', width: 140, value: (r) => r.part.colour, render: (r) => <span title={r.part.colour}>{r.part.colour}</span> },
    { key: 'measure', header: 'Measurement', width: 130, value: (r) => r.part.measure, render: (r) => <span title={r.part.measure}>{r.part.measure}</span> },
    { key: 'category', header: 'Type', width: 110, value: (r) => r.item.category },
    { key: 'unit', header: 'Unit', width: 80, value: (r) => r.item.unit },
    { key: 'order', header: 'Required', width: 105, numeric: true, value: (r) => r.item.totalOrderQty, render: (r) => qty(r.item.totalOrderQty) },
    { key: 'received', header: 'Received', width: 115, numeric: true, value: (r) => r.item.receivedQty, render: (r) => qty(r.item.receivedQty) },
    { key: 'lots', header: 'Lots', width: 80, numeric: true, value: (r) => r.lots.length },
    { key: 'stock', header: 'Stock', width: 100, numeric: true, value: (r) => r.stock, render: (r) => <span className="is-done">{qty(r.stock)}</span> },
    { key: 'issued', header: 'Delivered', width: 110, numeric: true, value: (r) => r.item.deliveredQty, render: (r) => qty(r.item.deliveredQty) },
    { key: 'balance', header: 'Balance', width: 105, numeric: true, value: (r) => r.item.balanceQty, render: (r) => <Balance item={r.item} /> },
    { key: 'qc', header: 'Inspection', width: 110, value: (r) => QC[r.item.qualityStatus].label, render: (r) => <Badge tone={QC[r.item.qualityStatus].tone}>{QC[r.item.qualityStatus].label}</Badge> },
    { key: 'remarks', header: 'Fail reason', width: 180, value: (r) => (r.item.qualityStatus === 'FAIL' ? r.item.failRemarks ?? '' : '') },
    { key: 'supplier', header: 'Supplier', width: 170, value: (r) => r.item.supplierName, render: (r) => <span title={r.item.supplierName}>{r.item.supplierName}</span> },
    { key: 'last', header: 'Last received', width: 120, value: (r) => (r.item.receivedQty > 0 ? dateCell(r.item.lastUpdated) : '') },
    { key: 'place', header: 'Rack / shelf', width: 150, value: (r) => placeText(r.item), render: (r) => <Place item={r.item} /> },
  ], []);
  const fold = useMemo((): GridFold<StockRow> => ({
    name: 'jobs', arrow: 'jobNo', once: ['buyer', 'jobNo'], keyOf: (r) => (by === 'supplier' ? `${r.item.supplierName}|${r.job.id}` : r.job.id), onClick: (rows) => openJob(rows[0].job.id),
    cells: {
      item: (rows) => countText(rows.length, 'item'),
      balance: (rows) => { const due = rows.filter((r) => r.item.balanceQty > 0).length; return due > 0 && <span className="is-balance">{due} due</span>; },
      stock: (rows) => { const held = rows.filter((r) => r.stock > 0).length; return held > 0 && <span className="is-done">{countText(held, 'item')}</span>; },
      qc: (rows) => rows.some((r) => r.item.qualityStatus === 'FAIL') && <Badge tone={QC.FAIL.tone}>{QC.FAIL.label}</Badge>,
      place: (rows) => foldedPlace(rows.map((r) => r.item)),
    },
  }), [openJob, by]);
  const group: GridGroup<StockRow> = {
    by: by === 'jobNo' ? '' : by, closed: true,
    say: (list) => {
      const stock = qtyText(list.map((r) => ({ qty: r.stock, unit: r.item.unit }))), late = list.filter((r) => !r.job.closedAt && r.item.balanceQty > 0), due = qtyText(late.map((r) => ({ qty: r.item.balanceQty, unit: r.item.unit })));
      return <>{countText(new Set(list.map((r) => r.job.id)).size, 'job')}, {countText(list.length, 'item')}{stock && <> · Stock <b className="is-done">{stock}</b></>}{due && <> · Due <b className="is-balance">{due}</b></>}</>;
    },
  };
  return (
    <div className="ts-stack">
      <div className="ts-chips">
        {FILTERS.map((f) => <button key={f.key} type="button" className={f.key === filter ? 'is-on' : ''} aria-pressed={f.key === filter} onClick={() => setFilter(f.key)}>{f.label}<b>{fmtNum(all.filter(f.test).length)}</b></button>)}
      </div>
      <DataGrid columns={columns} rows={rows} rowKey={(r) => r.key} fold={by === 'item' ? undefined : fold} group={group} toolbarLeft={<Choice small label="Group by" value={by} onChange={groupBy} options={[{ key: 'jobNo', label: 'Job' }, { key: 'item', label: 'Item' }, { key: 'buyer', label: 'Buyer' }, { key: 'supplier', label: 'Supplier' }]} />} frozenColumns={2} selectable bulkActions={(picked) => <Button size="sm" variant="primary" onClick={() => printBin(picked.map((r) => ({ jobId: r.job.id, itemId: r.item.id })))}><Printer size={15} />Bin cards</Button>} onRowClick={(r) => openItem(r.job.id, r.item.id)} storageKey="trims-stock" exportName="trims-stock" />
    </div>
  );
}
