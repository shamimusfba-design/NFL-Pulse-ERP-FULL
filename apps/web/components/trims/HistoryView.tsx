'use client';
import React, { useMemo } from 'react';
import { Badge, DataGrid, type GridColumn, type GridFold } from '../ui';
import { fmtNum } from '../../lib/format';
import { linePartsIn } from '../../lib/trims-name';
import type { Movement, MovementType } from '../../lib/trims-store';
import { countText, dateCell, jobColumn, type ViewProps } from './shared';

const MOVE_LABEL: Record<MovementType, { label: string; tone: 'done' | 'info' | 'balance' | 'mid' | 'quiet' }> = {
  RECEIVE: { label: 'Received', tone: 'done' },
  ISSUE: { label: 'Issued', tone: 'info' },
  DELIVERED: { label: 'Delivery all', tone: 'info' },
  LINE_RETURN: { label: 'Back from line', tone: 'done' },
  CANCEL: { label: 'Pass cancelled', tone: 'quiet' },
  RETURN: { label: 'To supplier', tone: 'balance' },
  TRANSFER: { label: 'Transfer', tone: 'mid' },
  COUNT: { label: 'Stock count', tone: 'quiet' },
};

const showQty = (m: Movement) => <span className={m.qty < 0 ? 'is-balance' : 'is-done'}>{m.qty > 0 ? '+' : ''}{fmtNum(m.qty, Number.isInteger(m.qty) ? 0 : 2)}</span>;

/** Said on the entry when all its lines say the same. */
const shared = (list: Movement[], of: (m: Movement) => string | undefined) => (list.every((m) => of(m) === of(list[0])) ? of(list[0]) : null);

/** The name of a stock movement; goods brought back by undoing "Delivery all" say so. */
export const moveLabel = (m: Pick<Movement, 'type' | 'qty'>) => (m.type === 'DELIVERED' && m.qty > 0 ? { label: 'Delivery undone', tone: 'quiet' as const } : MOVE_LABEL[m.type]);

export default function HistoryView({ data, shows, openJob }: ViewProps) {
  const rows = useMemo(() => data.movements.filter((m) => shows(m, [m.itemId])), [data.movements, shows]);
  const parts = useMemo(() => { const of = linePartsIn(data.jobs), seen = new Map(data.movements.map((m) => [m, of(m)])); return (m: Movement) => seen.get(m) ?? of(m); }, [data.jobs, data.movements]);
  const columns = useMemo((): GridColumn<Movement>[] => [
    { key: 'buyer', header: 'Buyer', width: 120 },
    jobColumn((m) => m.jobNo),
    { key: 'day', header: 'Date', width: 100, value: (m) => dateCell(m.day) },
    { key: 'time', header: 'Time', width: 75, filterable: false, value: (m) => new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) },
    { key: 'itemName', header: 'Item', width: 220, value: (m) => parts(m).name },
    { key: 'colour', header: 'Colour', width: 140, value: (m) => parts(m).colour },
    { key: 'measure', header: 'Measurement', width: 130, value: (m) => parts(m).measure },
    { key: 'type', header: 'Type', width: 145, value: (m) => moveLabel(m).label, render: (m) => <Badge tone={moveLabel(m).tone}>{moveLabel(m).label}</Badge> },
    { key: 'qty', header: 'Quantity', width: 110, numeric: true, value: (m) => m.qty, render: showQty },
    { key: 'unit', header: 'Unit', width: 80 },
    { key: 'ref', header: 'Challan / gate pass', width: 210 },
    { key: 'party', header: 'From / to', width: 180 },
    { key: 'note', header: 'Reason', width: 180 },
    { key: 'by', header: 'Entered by', width: 140 },
  ], [parts]);
  // One row per entry: everything received on one challan, or issued on one gate pass, stands together.
  const fold = useMemo((): GridFold<Movement> => ({
    name: 'entries', arrow: 'jobNo', once: ['day', 'time', 'buyer', 'jobNo', 'type', 'ref', 'by'],
    keyOf: (m) => [m.day, m.at.slice(0, 16), m.type, m.jobId ?? `${m.buyer} ${m.jobNo}`, m.ref, m.qty > 0].join('|'),
    onClick: (list) => { const j = data.jobs.find((x) => x.id === list[0].jobId) ?? data.jobs.find((x) => x.jobNo === list[0].jobNo && x.buyer === list[0].buyer); if (j) openJob(j.id); },
    cells: { itemName: (list) => (list.length === 1 ? parts(list[0]).name : countText(list.length, 'item')), colour: (list) => list.length === 1 && parts(list[0]).colour, measure: (list) => list.length === 1 && parts(list[0]).measure, qty: (list) => list.length === 1 && showQty(list[0]), unit: (list) => list.length === 1 && list[0].unit, party: (list) => shared(list, (m) => m.party), note: (list) => shared(list, (m) => m.note) },
  }), [data.jobs, openJob, parts]);
  return <DataGrid fold={fold} columns={columns} rows={rows} rowKey={(m) => m.id} frozenColumns={2} onRowClick={(m) => { const j = data.jobs.find((x) => x.jobNo === m.jobNo && x.buyer === m.buyer); if (j) openJob(j.id); }} storageKey="trims-history" exportName="trims-history" emptyText="No stock movements yet" />;
}
