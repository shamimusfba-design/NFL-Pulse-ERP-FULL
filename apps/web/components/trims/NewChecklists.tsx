'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Button, DataGrid, KpiCard, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { allocateJobs, daysToShip, personName, quantityMissing, setChecklistStatus, type TrimsJob } from '../../lib/trims-store';
import { ShipBadge, countText, dateCell, jobColumn, shipText, type ViewProps } from './shared';

const noQty = (j: TrimsJob) => j.items.filter(quantityMissing).length;
const imported = (j: TrimsJob) => j.items.filter((it) => it.imported).length;
type Show = 'PENDING' | 'NEAR' | 'NO_QTY' | 'IMPORTED' | 'RETURNED';

/** The checklists that Planning approved and the store has not taken in: `jobs` holds only these. The cards and the buyers filter the list. */
export default function NewChecklists({ jobs, today, update, canWrite, openJob, notify }: ViewProps) {
  const [show, setShow] = useScreenState<Show>('NewChecklists.show', 'PENDING'), [buyer, setBuyer] = useScreenState('NewChecklists.buyer', '');
  const inShow = (j: TrimsJob, s: Show) => (s === 'RETURNED') === (j.checklistStatus === 'REVIEW_REQUESTED') && (s === 'NEAR' ? (daysToShip(j, today) ?? 999) <= LIMIT.nearDays : s === 'NO_QTY' ? noQty(j) > 0 : s === 'IMPORTED' ? imported(j) > 0 : true);
  const ofBuyer = jobs.filter((j) => !buyer || j.buyer === buyer), inList = jobs.filter((j) => inShow(j, show));
  const buyers = [...inList.reduce((m, j) => m.set(j.buyer, (m.get(j.buyer) ?? 0) + 1), new Map<string, number>(buyer ? [[buyer, 0]] : []))].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const rows = inList.filter((j) => !buyer || j.buyer === buyer).sort((a, b) => (a.shipmentDate || '9').localeCompare(b.shipmentDate || '9'));
  const card = (key: Show, label: string, tone?: 'balance' | 'mid' | 'plan') => {
    const n = ofBuyer.filter((j) => inShow(j, key)).length;
    return <div className={show === key ? 'is-on' : ''}><KpiCard label={label} value={fmtNum(n)} unit={n === 1 ? 'job' : 'jobs'} tone={n > 0 ? tone : undefined} onClick={() => setShow(show === key ? 'PENDING' : key)} /></div>;
  };
  const columns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 120 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 140 },
    { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (j) => personName(j.merchandiser) },
    { key: 'items', header: 'Items', width: 80, numeric: true, total: true, value: (j) => j.items.length },
    { key: 'shipmentDate', header: 'Ship date', width: 105, value: (j) => (j.shipmentDate ? dateCell(j.shipmentDate) : ''), order: (j) => j.shipmentDate },
    { key: 'tna', header: 'Days', width: 115, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
    { key: 'approved', header: 'Approved', width: 105, value: (j) => dateCell(j.requestDate), order: (j) => j.requestDate },
    { key: 'noQty', header: 'Qty missing', width: 110, numeric: true, total: true, value: (j) => noQty(j) || null },
    { key: 'imported', header: 'Imported', width: 100, numeric: true, total: true, value: (j) => imported(j) || null },
    { key: 'orderQty', header: 'Order pcs', width: 105, numeric: true, total: true, render: (j) => fmtNum(j.orderQty) },
    ...(show === 'RETURNED' ? [{ key: 'note', header: 'Reason', width: 240, value: (j: TrimsJob) => j.storeReviewNote ?? '' }] : []),
  ], [today, show]);

  const accept = async (picked: TrimsJob[]) => {
    const ids = new Set(picked.map((j) => j.id));
    if (await update((d) => ({ ...d, jobs: allocateJobs(d.jobs.map((j) => (ids.has(j.id) ? setChecklistStatus(j, 'ACCEPTED', today) : j)), d.racks, d.places) }))) notify(`${countText(ids.size, 'checklist')} accepted`);
  };

  return (
    <div className="ts-stack">
      <div className="ts-kpis ts-new">
        {card('PENDING', 'Pending', 'plan')}{card('NEAR', `Ship date in ${LIMIT.nearDays} days`, 'balance')}{card('NO_QTY', 'Quantity missing', 'mid')}{card('IMPORTED', 'Imported items')}{card('RETURNED', 'Returned', 'balance')}
      </div>
      {buyers.length > 0 && <div className="ts-chips" role="group" aria-label="Buyer">{buyers.map(([name, n]) => <button key={name} type="button" className={buyer === name ? 'is-on' : ''} aria-pressed={buyer === name} onClick={() => setBuyer(buyer === name ? '' : name)}>{name}<b>{fmtNum(n)}</b></button>)}</div>}
      <DataGrid
        columns={columns}
        rows={rows}
        rowKey={(j) => j.id}
        frozenColumns={2}
        onRowClick={(j) => openJob(j.id)}
        selectable={canWrite}
        bulkActions={(picked) => <Button size="sm" variant="primary" onClick={() => accept(picked)}>Accept</Button>}
        emptyText="No checklists"
        storageKey="trims-new-checklists"
        exportName="trims-new-checklists"
      />
    </div>
  );
}
