'use client';
import React, { useMemo } from 'react';
import { sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { PrintRow, waitsApproval } from '../../lib/print-desk';
import { Kpis, Status, statusText } from '../fabric/kit';
import { Badge, DataGrid, GridColumn } from '../ui';
import { PRINT_STATE } from './states';

const Approval = ({ day }: { day: string | null }) => (day ? <Badge tone="done">{fmtDate(day)}</Badge> : <Badge tone="mid">Due</Badge>);

const washText = (r: PrintRow) => (r.washPassed === null ? 'Due' : r.washPassed ? 'Pass' : 'Fail');

/** Every printed part of every job. */
export function PrintPrograms({ rows, onPart }: { rows: PrintRow[]; onPart: (id: string) => void }) {
  const columns = useMemo<GridColumn<PrintRow>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'state', header: 'Status', width: 155, value: (r) => statusText(PRINT_STATE, r.state), render: (r) => <Status map={PRINT_STATE} value={r.state} /> },
    { key: 'color', header: 'Colour', width: 120, value: (r) => r.color }, { key: 'part', header: 'Part', width: 100, value: (r) => r.part }, { key: 'places', header: 'Table / machine', width: 135, value: (r) => r.places.join(' + ') },
    { key: 'panels', header: 'Panels', width: 90, numeric: true, total: true, value: (r) => r.panels }, { key: 'came', header: 'From cutting', width: 110, numeric: true, total: true, value: (r) => r.came }, { key: 'printed', header: 'Printed', width: 90, numeric: true, total: true, value: (r) => r.printed }, { key: 'reject', header: 'Reject', width: 80, numeric: true, total: true, value: (r) => r.reject || '' },
    { key: 'left', header: 'Left', width: 85, numeric: true, total: true, value: (r) => r.left, render: (r) => <b style={r.left ? { color: 'var(--nos-mid)' } : { opacity: 0.5 }}>{fmtNum(r.left)}</b> }, { key: 'target', header: 'Target / hour', width: 115, numeric: true, value: (r) => r.target ?? '' }, { key: 'hours', header: 'Hours left', width: 100, numeric: true, total: true, value: (r) => r.hours ?? '' },
    { key: 'bulk', header: 'Bulk approval', width: 120, value: (r) => (r.bulkOk ? fmtDate(r.bulkOk) : 'Due'), render: (r) => <Approval day={r.bulkOk} /> }, { key: 'buyerOk', header: 'Buyer approval', width: 125, value: (r) => (r.buyerOk ? fmtDate(r.buyerOk) : 'Due'), render: (r) => <Approval day={r.buyerOk} /> },
    { key: 'wash', header: 'Wash test', width: 110, value: (r) => washText(r), render: (r) => <Badge tone={r.washPassed ? 'done' : r.washPassed === false ? 'balance' : 'mid'}>{washText(r)}</Badge> }, { key: 'neededBy', header: 'Needed by', width: 105, value: (r) => fmtDate(r.neededBy) }, { key: 'sewingStart', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.sewingStart) }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'last', header: 'Last printed', width: 110, value: (r) => fmtDate(r.last) }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' },
  ], []), open = rows.filter((r) => r.state !== 'DONE');
  return <>
    <Kpis items={[{ label: 'Panels', value: sum(rows, (r) => r.panels), unit: `${fmtNum(rows.length)} parts`, tone: 'blue' }, { label: 'Printed', value: sum(rows, (r) => r.printed), unit: 'panels', tone: 'green' }, { label: 'Left', value: sum(rows, (r) => r.left), unit: `${fmtNum(open.length)} parts`, tone: 'amber' }, { label: 'In hand', value: sum(rows, (r) => r.now), unit: 'panels to print now', tone: 'amber' }, { label: 'Approval or wash test', value: rows.filter(waitsApproval).length, unit: 'parts due', tone: 'red' }]} />
    <DataGrid storageKey="print-programs" exportName="print-program" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onPart(r.id)} emptyText="No printed part yet" />
  </>;
}
