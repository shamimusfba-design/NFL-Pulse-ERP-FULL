'use client';
import React, { useMemo, useState } from 'react';
import { Plus, Printer, Upload } from 'lucide-react';
import { Badge, Button, DataGrid, type GridColumn } from '../ui';
import { allocateJobs, checklistDue, inHouseState, personName, quantityMissing, setChecklistStatus, shortItems, tnaState, type TrimsJob } from '../../lib/trims-store';
import { readyToClose } from '../../lib/trims-close';
import type { JobPreset } from './Dashboard';
import MissingQty, { type TypedLines } from './MissingQty';
import { CHECKLIST, InHouseBadge, Progress, QC, STATE, ShipBadge, dateCell, jobColumn, shipText, goodsOf, type ViewProps } from './shared';

export const PRESETS: { key: JobPreset; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'TO_CLOSE', label: 'Ready to close' },
  { key: 'NO_QTY', label: 'Quantity missing' },
  { key: 'IN_HOUSE', label: 'In-house' },
  { key: 'PARTIAL', label: 'Partial in-house' },
  { key: 'NOT_RECEIVED', label: 'Not in-house' },
  { key: 'LATE', label: 'T&A late' },
  { key: 'DUE_7', label: 'Due in 7 days' },
  { key: 'IMPORTED', label: 'Imported' },
  { key: 'TO_ACCEPT', label: 'To accept' },
  { key: 'CHECKLIST', label: 'Checklist due' },
  { key: 'NO_DATE', label: 'No ship date' },
  { key: 'QC_FAIL', label: 'Inspection fail' },
  { key: 'CLOSED', label: 'Closed' },
];

const noQty = (j: TrimsJob) => j.items.filter(quantityMissing).length;

/** A job is passed until one of its goods fails. */
const jobQc = (j: TrimsJob) => QC[j.items.some((it) => it.qualityStatus === 'FAIL') ? 'FAIL' : 'PASS'];

export function inPreset(job: TrimsJob, preset: JobPreset, today: string, shipped?: boolean): boolean {
  if (job.closedAt || preset === 'CLOSED') return Boolean(job.closedAt) && preset === 'CLOSED';
  switch (preset) {
    case 'TO_CLOSE': return readyToClose(job, shipped, today);
    case 'ALL': return true;
    case 'LATE': case 'DUE_7': case 'NO_DATE': return tnaState(job, today) === preset;
    case 'IMPORTED': return job.items.some((it) => it.imported);
    case 'TO_ACCEPT': return job.checklistStatus === 'PENDING_REVIEW' && job.items.length > 0;
    case 'CHECKLIST': return checklistDue(job);
    case 'NO_QTY': return !checklistDue(job) && noQty(job) > 0;
    case 'QC_FAIL': return job.items.some((it) => it.qualityStatus === 'FAIL');
    default: return inHouseState(job) === preset;
  }
}

interface Props extends ViewProps {
  preset: JobPreset;
  setPreset: (p: JobPreset) => void;
  /** quantities typed in the list of missing ones and not saved yet */
  typed: TypedLines;
  setTyped: React.Dispatch<React.SetStateAction<TypedLines>>;
  /** by the orders of the ERP; unknown for a job they do not have */
  shippedOf: (job: TrimsJob) => boolean | undefined;
  newJob: () => void;
  importFile: () => void;
}

export default function JobsView({ jobs, today, update, canWrite, openJob, printBin, notify, preset, setPreset, typed, setTyped, shippedOf, newJob, importFile }: Props) {
  const counts = useMemo(() => new Map(PRESETS.map((p) => [p.key, jobs.filter((j) => inPreset(j, p.key, today, shippedOf(j))).length])), [jobs, today, shippedOf]);
  const [picked, setTicked] = useState<TrimsJob[]>([]), ticked = preset === 'NO_QTY' ? [] : picked;
  const rows = useMemo(() => jobs.filter((j) => inPreset(j, preset, today, shippedOf(j))), [jobs, preset, today, shippedOf]);
  const columns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 120 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 130 },
    { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (j) => personName(j.merchandiser) },
    { key: 'orderQty', header: 'Order pcs', width: 110, numeric: true, total: true, render: (j) => j.orderQty.toLocaleString('en-US') },
    { key: 'shipmentDate', header: 'Ship date', width: 105, value: (j) => (j.shipmentDate ? dateCell(j.shipmentDate) : '') },
    { key: 'ccd', header: 'CCD', width: 95, value: (j) => (j.ccd ? dateCell(j.ccd) : '') },
    { key: 'tna', header: 'T&A', width: 125, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
    { key: 'items', header: 'Items', width: 80, numeric: true, total: true, value: (j) => j.items.length },
    { key: 'due', header: 'Items due', width: 100, numeric: true, total: true, value: (j) => shortItems(j).length },
    { key: 'imported', header: 'Imported due', width: 115, numeric: true, total: true, value: (j) => j.items.filter((it) => it.imported && it.balanceQty > 0).length },
    { key: 'noQty', header: 'Qty missing', width: 110, numeric: true, total: true, value: noQty },
    { key: 'pct', header: 'Received', width: 125, filterable: false, value: (j) => Math.round((1 - shortItems(j).length / Math.max(1, j.items.length)) * 100), render: (j) => <Progress done={j.items.filter((it) => it.receivedQty > 0 && it.receivedQty >= it.totalOrderQty).length} total={j.items.length} /> },
    { key: 'state', header: 'Trims', width: 125, value: (j) => STATE[inHouseState(j)].label, render: (j) => <InHouseBadge job={j} /> },
    { key: 'qc', header: 'Inspection', width: 110, value: (j) => jobQc(j).label, render: (j) => <Badge tone={jobQc(j).tone}>{jobQc(j).label}</Badge> },
    { key: 'checklist', header: 'Checklist', width: 110, value: (j) => CHECKLIST[j.checklistStatus].label, render: (j) => <Badge tone={CHECKLIST[j.checklistStatus].tone}>{CHECKLIST[j.checklistStatus].label}</Badge> },
    ...(preset === 'CLOSED' ? [{ key: 'closedAt', header: 'Closed', width: 105, value: (j: TrimsJob) => dateCell(j.closedAt) }, { key: 'closedBy', header: 'Closed by', width: 140 }] : []),
    { key: 'sewingLine', header: 'Line', width: 90, hiddenByDefault: true },
    { key: 'itemDescription', header: 'Description', width: 200, hiddenByDefault: true },
  ], [today, preset]);

  const accept = async (picked: TrimsJob[]) => {
    const ids = new Set(picked.filter((j) => j.items.length > 0 && j.checklistStatus !== 'ACCEPTED').map((j) => j.id));
    if (ids.size === 0) return notify('No selected job has a checklist waiting', 'info');
    if (await update((d) => ({ ...d, jobs: allocateJobs(d.jobs.map((j) => (ids.has(j.id) ? setChecklistStatus(j, 'ACCEPTED', today) : j)), d.racks, d.places) }))) notify(`${ids.size} checklists accepted`);
  };

  return (
    <div className="ts-stack">
      <div className="ts-bar">
        <div className="ts-chips">
          {PRESETS.filter((p) => p.key === 'ALL' || p.key === 'IMPORTED' || p.key === 'TO_CLOSE' || p.key === preset || counts.get(p.key)! > 0).map((p) => (
            <button key={p.key} type="button" className={preset === p.key ? 'is-on' : p.key === 'NO_QTY' ? 'is-mid' : ''} aria-pressed={preset === p.key} onClick={() => setPreset(p.key)}>{p.label}<b>{counts.get(p.key)}</b></button>
          ))}
        </div>
        <Button disabled={rows.length === 0} onClick={() => (ticked.length > 0 ? printBin(goodsOf(ticked)) : printBin(goodsOf(rows), true))}><Printer size={15} />Print bin cards{ticked.length > 0 && ` (${ticked.length})`}</Button>
        {canWrite && <Button onClick={importFile}><Upload size={15} />Import Excel</Button>}
        {canWrite && <Button variant="primary" onClick={newJob}><Plus size={15} />New job</Button>}
      </div>
      {preset === 'NO_QTY' && canWrite ? <MissingQty jobs={rows} today={today} update={update} notify={notify} openJob={openJob} typed={typed} setTyped={setTyped} /> : <DataGrid
        columns={columns}
        rows={rows}
        rowKey={(j) => j.id}
        frozenColumns={2}
        onRowClick={(j) => openJob(j.id)}
        selectable
        onSelect={setTicked}
        bulkActions={(picked) => canWrite && picked.some((j) => j.checklistStatus !== 'ACCEPTED') && <Button size="sm" onClick={() => accept(picked)}>Accept checklists</Button>}
        storageKey="trims-jobs"
        exportName="trims-jobs"
      />}
    </div>
  );
}
