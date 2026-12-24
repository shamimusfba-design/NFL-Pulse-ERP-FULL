'use client';
import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { Badge, Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { applyReceive, countStock, inStockQty, isSuggested, itemPlace, returnToSupplier, type Movement, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { movesOf } from '../../lib/trims-lots';
import type { QualityStatus } from '../../lib/trims-workbook-parser';
import { moveLabel } from './HistoryView';
import { Facts, Place, PlaceSelect, QC, SidePanel, dateCell, type ViewProps } from './shared';

export default function ItemPanel({ job, item, data, today, update, canWrite, notify, onClose, onJob, onPrint }: { onPrint: () => void; job: TrimsJob; item: TrimsItem; data: StoreData; today: string; update: ViewProps['update']; canWrite: boolean; notify: ViewProps['notify']; onClose: () => void; onJob: () => void }) {
  const stock = inStockQty(item);
  const [rackNo, setRack] = useState(item.locationConfirmed ? item.rackNo : '');
  const [shelfNo, setShelf] = useState(item.locationConfirmed ? item.shelfNo : '');
  const [qc, setQc] = useState<QualityStatus>(item.qualityStatus);
  const [reason, setReason] = useState(item.qualityStatus === 'FAIL' ? item.failRemarks ?? '' : '');
  const [count, setCount] = useState('');
  const [countNote, setCountNote] = useState('');
  const moves = movesOf(data.movements, job, item);

  const change = (fn: (j: TrimsJob) => { job: TrimsJob; movements: Movement[] }, message: string, done?: () => void) =>
    update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = fn(current);
      return { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), movements: [...r.movements, ...d.movements] };
    }).then((ok) => { if (ok) { notify(message); done?.(); } });

  // Only a confirmed place is filled in: a suggestion must be chosen by a person to become real.
  const placeChanged = rackNo !== (item.locationConfirmed ? item.rackNo : '') || shelfNo !== (item.locationConfirmed ? item.shelfNo : '');
  const qcChanged = qc !== item.qualityStatus || (qc === 'FAIL' && reason !== (item.failRemarks ?? ''));
  const saveDetails = () => change((j) => applyReceive(j, { [item.id]: { receiveQty: 0, qualityStatus: qc, failRemarks: reason, ...(placeChanged ? { rackNo, shelfNo } : {}) } }, { day: today, challan: '' }), 'Item saved');

  return (
    <SidePanel
      title={item.itemName}
      subtitle={<button type="button" className="ts-link" onClick={onJob}>Job {job.jobNo} · {job.buyer}</button>}
      onClose={onClose}
      footer={<><Button onClick={onPrint}><Printer size={15} />Bin card</Button><span className="spacer" />{canWrite && <Button variant="primary" disabled={!(placeChanged || qcChanged) || (placeChanged && Boolean(rackNo) !== Boolean(shelfNo)) || (qc === 'FAIL' && !reason.trim())} onClick={saveDetails}>Save</Button>}</>}
    >
      <Facts items={[
        ['Required', `${fmtNum(item.totalOrderQty)} ${item.unit}`], ['Received', `${fmtNum(item.receivedQty)} ${item.unit}`], ['Balance', `${fmtNum(item.balanceQty)} ${item.unit}`],
        ['Delivered', `${fmtNum(item.deliveredQty)} ${item.unit}`], ['Stock', `${fmtNum(stock)} ${item.unit}`], ['Supplier', item.supplierName],
      ]} />
      {!canWrite && <Facts items={[['Rack / shelf', <Place key="p" item={item} />], ['Inspection', QC[item.qualityStatus].label], ['Fail reason', item.qualityStatus === 'FAIL' && item.failRemarks]]} />}
      {canWrite && <>
      <div className="ts-field"><span>Rack / shelf{isSuggested(item) && ` (suggested ${itemPlace(item)})`}</span><PlaceSelect racks={data.racks} rackNo={rackNo} shelfNo={shelfNo} onChange={(r, s) => { setRack(r); setShelf(s); }} /></div>
      <label className="ts-field"><span>Inspection</span>
        <select value={qc} data-qc={qc} onChange={(e) => setQc(e.target.value as QualityStatus)}>{(Object.keys(QC) as QualityStatus[]).map((k) => <option key={k} value={k}>{QC[k].label}</option>)}</select>
      </label>
      {qc === 'FAIL' && <label className="ts-field"><span>Fail reason *</span><input type="text" className={reason.trim() ? '' : 'is-missing'} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {item.qualityStatus === 'FAIL' && stock > 0 && <Button variant="danger" onClick={() => change((j) => returnToSupplier(j, item.id), `${fmtNum(stock)} ${item.unit} returned to supplier`, onClose)}>Return {fmtNum(stock)} {item.unit} to supplier</Button>}
      <h3>Stock count</h3>
      <div className="ts-inline">
        <input type="number" min={0} step="any" value={count} onChange={(e) => setCount(e.target.value)} placeholder={`Counted ${item.unit}`} aria-label="Counted quantity" />
        <input type="text" value={countNote} onChange={(e) => setCountNote(e.target.value)} placeholder="Reason" aria-label="Reason for difference" />
        <Button size="sm" disabled={count === '' || !(Number(count) >= 0) || Number(count) === stock || !countNote.trim()} onClick={() => change((j) => countStock(j, item.id, Number(count), countNote.trim()), 'Stock corrected', () => { setCount(''); setCountNote(''); })}>Correct</Button>
      </div>
      </>}
      {moves.length > 0 && <h3>History</h3>}
      <ul className="ts-moves">
        {moves.map((m) => <li key={m.id}><Badge tone={moveLabel(m).tone}>{moveLabel(m).label}</Badge><span>{dateCell(m.day)} {m.ref || m.note || m.party}</span><b>{m.qty > 0 ? '+' : ''}{fmtNum(m.qty)} {m.unit}</b></li>)}
      </ul>
    </SidePanel>
  );
}
