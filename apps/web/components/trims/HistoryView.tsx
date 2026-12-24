'use client';
import React, { useMemo } from 'react';
import { Badge, DataGrid, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import type { Movement, MovementType } from '../../lib/trims-store';
import { dateCell, jobColumn, type ViewProps } from './shared';

export const MOVE_LABEL: Record<MovementType, { label: string; tone: 'done' | 'info' | 'balance' | 'mid' | 'quiet' }> = {
  RECEIVE: { label: 'Received', tone: 'done' },
  ISSUE: { label: 'Issued', tone: 'info' },
  LINE_RETURN: { label: 'Back from line', tone: 'done' },
  CANCEL: { label: 'Pass cancelled', tone: 'quiet' },
  RETURN: { label: 'To supplier', tone: 'balance' },
  TRANSFER: { label: 'Transfer', tone: 'mid' },
  COUNT: { label: 'Stock count', tone: 'quiet' },
};

export default function HistoryView({ data, jobs, openJob }: ViewProps) {
  const rows = useMemo(() => { const nos = new Set(jobs.map((j) => j.jobNo)); return data.movements.filter((m) => nos.has(m.jobNo)); }, [data.movements, jobs]);
  const columns = useMemo((): GridColumn<Movement>[] => [
    { key: 'day', header: 'Date', width: 100, value: (m) => dateCell(m.day) },
    { key: 'time', header: 'Time', width: 75, filterable: false, value: (m) => new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) },
    { key: 'type', header: 'Type', width: 120, value: (m) => MOVE_LABEL[m.type].label, render: (m) => <Badge tone={MOVE_LABEL[m.type].tone}>{MOVE_LABEL[m.type].label}</Badge> },
    jobColumn((m) => m.jobNo),
    { key: 'buyer', header: 'Buyer', width: 120 },
    { key: 'itemName', header: 'Item', width: 280 },
    { key: 'qty', header: 'Quantity', width: 110, numeric: true, value: (m) => m.qty, render: (m) => <span className={m.qty < 0 ? 'is-balance' : 'is-done'}>{m.qty > 0 ? '+' : ''}{fmtNum(m.qty, Number.isInteger(m.qty) ? 0 : 2)}</span> },
    { key: 'unit', header: 'Unit', width: 80 },
    { key: 'ref', header: 'Challan / gate pass', width: 210 },
    { key: 'party', header: 'From / to', width: 180 },
    { key: 'note', header: 'Reason', width: 180 },
    { key: 'by', header: 'Entered by', width: 140 },
  ], []);
  return <DataGrid columns={columns} rows={rows} rowKey={(m) => m.id} onRowClick={(m) => { const j = data.jobs.find((x) => x.jobNo === m.jobNo && x.buyer === m.buyer); if (j) openJob(j.id); }} storageKey="trims-history" exportName="trims-history" emptyText="No stock movements yet" />;
}
