'use client';
import React, { useMemo, useState } from 'react';
import { ArrowDownUp, Lock, Pencil, Printer } from 'lucide-react';
import { Alert, Badge, Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { partsOf } from '../../lib/trims-name';
import { perText } from '../../lib/trims-need';
import { allocateJobs, inStockQty, personName, setChecklistStatus, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { lotsByItem } from '../../lib/trims-lots';
import { reopenJob } from '../../lib/trims-close';
import { loanRows } from '../../lib/trims-loans';
import CloseJob, { ClosingPrint } from './CloseJob';
import JobSteps from './JobSteps';
import { LoanPanel } from './LoanForm';
import LoanLines from './LoanLines';
import { Balance, CHECKLIST, Facts, InHouseBadge, Place, QcBadge, ShipBadge, SidePanel, dateCell, isStoreHead, useTicks, type ViewProps } from './shared';

interface Props {
  job: TrimsJob;
  /** by the orders of the ERP; unknown for a job they do not have */
  shipped?: boolean;
  data: StoreData;
  today: string;
  update: ViewProps['update'];
  canWrite: boolean;
  notify: ViewProps['notify'];
  onClose: () => void;
  onEdit: () => void;
  onGoods: () => void;
  onItem: (item: TrimsItem) => void;
  openJob: ViewProps['openJob'];
  /** Prints the present stock of the job. */
  onPrint: () => void;
  /** The ticked items, or all of them when none is ticked. */
  onBinCards: (items: TrimsItem[]) => void;
}

export default function JobPanel({ job, shipped, data, today, update, canWrite, notify, onClose, onEdit, onGoods, onItem, openJob, onPrint, onBinCards }: Props) {
  const lots = useMemo(() => lotsByItem([job], data.movements), [job, data.movements]);
  const [asking, setAsking] = useState<'review' | 'delete' | 'reopen' | null>(null);
  const [showing, setShowing] = useState<'close' | 'account' | null>(null), [loanId, setLoanId] = useState<string | null>(null);
  const loans = useMemo(() => loanRows(data, today).filter((r) => r.state === 'OPEN' && (r.from.job.id === job.id || r.to.job.id === job.id)), [data, today, job.id]);
  const [note, setNote] = useState('');
  const { ticked, box } = useTicks(job.items);
  const waiting = job.checklistStatus !== 'ACCEPTED';
  // A list from merchandising is sent back, not deleted.
  const untouched = !job.items.some((it) => it.checklistLineId) && !job.items.some((it) => it.receivedQty > 0) && !data.movements.some((m) => m.jobNo === job.jobNo);

  const setStatus = async (status: 'ACCEPTED' | 'REVIEW_REQUESTED') => {
    if (await update((d) => ({ ...d, jobs: allocateJobs(d.jobs.map((j) => (j.id === job.id ? setChecklistStatus(j, status, today, note.trim()) : j)), d.racks, d.places) }))) {
      notify(status === 'ACCEPTED' ? 'Checklist accepted' : 'Checklist returned');
      setAsking(null);
    }
  };
  const remove = async () => {
    if (await update((d) => ({ ...d, jobs: d.jobs.filter((j) => j.id !== job.id) }))) { notify(`Job ${job.jobNo} deleted`); onClose(); }
  };

  const reopen = async () => {
    if (await update((d) => reopenJob(d, job.id) ?? d)) { notify(`Job ${job.jobNo} reopened`); setAsking(null); }
  };

  const lotCount = (it: TrimsItem) => lots.get(`${job.id}|${it.id}`)?.length ?? 0;
  return (
    <SidePanel
      wide
      title={`Job ${job.jobNo}`}
      subtitle={`${job.buyer} · ${job.styleNo}`}
      onClose={onClose}
      footer={
        <>
          {job.items.length > 0 && <Button onClick={onPrint}><Printer size={15} />Print stock</Button>}
          {job.items.length > 0 && <Button onClick={() => onBinCards(ticked.length > 0 ? ticked : job.items)}><Printer size={15} />Bin cards{ticked.length > 0 && ` (${ticked.length})`}</Button>}
          <span className="spacer" />
          {job.closedAt && <Button onClick={() => setShowing('account')}><Printer size={15} />Final account</Button>}
          {job.closedAt && canWrite && isStoreHead() && <Button onClick={() => setAsking('reopen')}>Reopen</Button>}
          {canWrite && !job.closedAt && <>
          {untouched && <Button variant="quiet" onClick={() => setAsking('delete')}>Delete</Button>}
          <Button onClick={onEdit}><Pencil size={15} />Edit</Button>
          {waiting && job.items.length > 0 && job.checklistStatus === 'PENDING_REVIEW' && <Button onClick={() => setAsking('review')}>Return</Button>}
          {waiting && job.items.length > 0 && <Button variant="primary" onClick={() => setStatus('ACCEPTED')}>Accept checklist</Button>}
          {!waiting && job.items.length > 0 && <Button onClick={() => setShowing('close')}><Lock size={15} />Close job</Button>}
          {!waiting && <Button variant="primary" onClick={onGoods}><ArrowDownUp size={15} />Receive / issue</Button>}
          </>}
        </>
      }
    >
      {asking === 'delete' && <Alert tone="danger" action={<><Button size="sm" onClick={() => setAsking(null)}>Cancel</Button><Button size="sm" variant="danger" onClick={remove}>Delete</Button></>}>Delete job {job.jobNo}?</Alert>}
      {asking === 'reopen' && <Alert tone="warn" action={<><Button size="sm" onClick={() => setAsking(null)}>Cancel</Button><Button size="sm" variant="primary" onClick={reopen}>Reopen</Button></>}>Reopen job {job.jobNo}?</Alert>}
      {asking === 'review' && (
        <div className="ts-inline">
          <input type="text" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason" aria-label="Reason for returning" />
          <Button size="sm" onClick={() => setAsking(null)}>Cancel</Button>
          <Button data-enter="save" size="sm" variant="primary" disabled={!note.trim()} onClick={() => setStatus('REVIEW_REQUESTED')}>Return</Button>
        </div>
      )}
      {job.storeReviewNote && waiting && <Alert tone="warn">{job.storeReviewNote}</Alert>}
      <div className="ts-badges">
        {job.closedAt && <Badge tone="done">Closed {dateCell(job.closedAt)}{job.closedBy && ` · ${job.closedBy}`}</Badge>}
        <InHouseBadge job={job} />
        {!job.closedAt && <ShipBadge job={job} today={today} />}
        <Badge tone={CHECKLIST[job.checklistStatus].tone}>Checklist {CHECKLIST[job.checklistStatus].label.toLowerCase()}</Badge>
        <LoanLines rows={loans} jobId={job.id} onOpen={setLoanId} />
      </div>
      <Facts items={[
        ['Order', `${fmtNum(job.orderQty)} pcs`], ['Merchandiser', personName(job.merchandiser)], ['Ship date', dateCell(job.shipmentDate)],
        ['CCD', dateCell(job.ccd)], ['Line', job.sewingLine], ['Description', job.itemDescription],
      ]} />
      <div className="ts-scroll">
        <table className="ts-table" data-no-export="true">
          <thead><tr><th className="ts-tick">{box()}</th><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Per piece</th><th>Required</th><th>Received</th><th>Stock</th><th>Delivered</th><th>Balance</th><th>Inspection</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {job.items.map((it) => (
              <tr key={it.id}>
                <td className="ts-tick">{box(it)}</td>
                <td><button type="button" className="ts-link" onClick={() => onItem(it)}>{partsOf(it).name}</button> {it.imported && <Badge tone="info">Import</Badge>}{lotCount(it) > 1 && <small>{lotCount(it)} lots</small>}</td>
                <td>{partsOf(it).colour}</td>
                <td>{partsOf(it).measure}</td>
                <td>{it.unit}</td>
                <td>{perText(it.perPiece)}</td>
                <td>{it.totalOrderQty > 0 ? fmtNum(it.totalOrderQty) : <Badge tone="mid">Missing</Badge>}</td>
                <td>{fmtNum(it.receivedQty)}</td>
                <td className="is-done">{fmtNum(inStockQty(it))}<LoanLines rows={loans} jobId={job.id} itemId={it.id} onOpen={setLoanId} /></td>
                <td>{fmtNum(it.deliveredQty)}</td>
                <td><Balance item={it} /></td>
                <td><QcBadge item={it} /></td>
                <td><Place item={it} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {job.items.length === 0 && <p className="ts-none">No items</p>}
      </div>
      <JobSteps job={job} data={data} />
      {showing === 'close' && <CloseJob job={job} shipped={shipped} data={data} today={today} update={update} notify={notify} onClose={() => setShowing(null)} onClosed={() => setShowing('account')} />}
      {showing === 'account' && job.closing && <ClosingPrint job={job} onClose={() => setShowing(null)} />}
      {loanId && <LoanPanel key={loanId} loanId={loanId} data={data} today={today} update={update} notify={notify} canWrite={canWrite} openJob={(id) => { setLoanId(null); openJob(id); }} onClose={() => setLoanId(null)} />}
    </SidePanel>
  );
}
