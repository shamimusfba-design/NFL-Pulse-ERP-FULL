'use client';
import React, { useMemo, useState } from 'react';
import { Badge, DataGrid, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import { inStockQty, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { Place, QC, dateCell, jobColumn, placeText, type ViewProps } from './shared';

export interface StockRow { key: string; job: TrimsJob; item: TrimsItem; stock: number }

const FILTERS = [
  { key: 'STOCK', label: 'In stock', test: (r: StockRow) => r.stock > 0 },
  { key: 'DUE', label: 'Due', test: (r: StockRow) => r.item.balanceQty > 0 },
  { key: 'FAIL', label: 'Inspection fail', test: (r: StockRow) => r.item.qualityStatus === 'FAIL' },
  { key: 'NO_PLACE', label: 'No place', test: (r: StockRow) => r.stock > 0 && !r.item.rackNo },
  { key: 'NO_QTY', label: 'Quantity missing', test: (r: StockRow) => r.item.totalOrderQty <= 0 && r.item.receivedQty <= 0 },
  { key: 'ALL', label: 'All', test: () => true },
] as const;

const qty = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);

export default function StockView({ jobs, openItem }: ViewProps & { openItem: (jobId: string, itemId: string) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('STOCK');
  const all = useMemo(() => jobs.flatMap((job) => job.items.map((item): StockRow => ({ key: `${job.id}|${item.id}`, job, item, stock: inStockQty(item) }))), [jobs]);
  const rows = useMemo(() => all.filter(FILTERS.find((f) => f.key === filter)!.test), [all, filter]);
  // Quantities are never totalled here: the lines are in different units.
  const columns = useMemo((): GridColumn<StockRow>[] => [
    jobColumn((r) => r.job.jobNo),
    { key: 'item', header: 'Item', width: 260, value: (r) => r.item.itemName, render: (r) => <span title={r.item.itemName}>{r.item.itemName}</span> },
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.job.buyer },
    { key: 'category', header: 'Type', width: 110, value: (r) => r.item.category },
    { key: 'place', header: 'Rack / shelf', width: 115, value: (r) => placeText(r.item), render: (r) => <Place item={r.item} /> },
    { key: 'unit', header: 'Unit', width: 80, value: (r) => r.item.unit },
    { key: 'order', header: 'Order', width: 95, numeric: true, value: (r) => r.item.totalOrderQty, render: (r) => qty(r.item.totalOrderQty) },
    { key: 'received', header: 'Received', width: 100, numeric: true, value: (r) => r.item.receivedQty, render: (r) => qty(r.item.receivedQty) },
    { key: 'balance', header: 'Balance', width: 95, numeric: true, value: (r) => r.item.balanceQty, render: (r) => <span className={r.item.balanceQty > 0 ? 'is-balance' : ''}>{qty(r.item.balanceQty)}</span> },
    { key: 'issued', header: 'Issued', width: 90, numeric: true, value: (r) => r.item.deliveredQty, render: (r) => qty(r.item.deliveredQty) },
    { key: 'stock', header: 'In stock', width: 100, numeric: true, value: (r) => r.stock, render: (r) => <span className="is-done">{qty(r.stock)}</span> },
    { key: 'qc', header: 'Inspection', width: 110, value: (r) => QC[r.item.qualityStatus].label, render: (r) => <Badge tone={QC[r.item.qualityStatus].tone}>{QC[r.item.qualityStatus].label}</Badge> },
    { key: 'supplier', header: 'Supplier', width: 170, value: (r) => r.item.supplierName, render: (r) => <span title={r.item.supplierName}>{r.item.supplierName}</span> },
    { key: 'last', header: 'Last received', width: 120, value: (r) => (r.item.receivedQty > 0 ? dateCell(r.item.lastUpdated) : '') },
  ], []);
  return (
    <div className="ts-stack">
      <div className="ts-chips">
        {FILTERS.map((f) => <button key={f.key} type="button" className={f.key === filter ? 'is-on' : ''} aria-pressed={f.key === filter} onClick={() => setFilter(f.key)}>{f.label}<b>{fmtNum(all.filter(f.test).length)}</b></button>)}
      </div>
      <DataGrid columns={columns} rows={rows} rowKey={(r) => r.key} frozenColumns={2} onRowClick={(r) => openItem(r.job.id, r.item.id)} storageKey="trims-stock" exportName="trims-stock" />
    </div>
  );
}
