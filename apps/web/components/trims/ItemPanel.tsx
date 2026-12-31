'use client';
import React, { useState } from 'react';
import { ArrowLeftRight, Printer } from 'lucide-react';
import { Badge, Button } from '../ui';
import { DateInput } from '../ui/DateInput';
import { fmtNum } from '../../lib/format';
import { applyIssue, applyReceive, countStock, inStockQty, isSuggested, issuableQty, itemPlace, returnToSupplier, setImported, setOpeningLots, type GatePass, type Movement, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { OPENING, leftBefore, lotsOf, movesOf, type Typed } from '../../lib/trims-lots';
import { partsOf } from '../../lib/trims-name';
import { roundQty, type QualityStatus } from '../../lib/trims-workbook-parser';
import { loanRows } from '../../lib/trims-loans';
import { LoanForm, LoanPanel } from './LoanForm';
import LoanLines from './LoanLines';
import CorrectPanel from './CorrectPanel';
import { EditLines, moveLabel } from './HistoryView';
import { GatePassPrint } from './GoodsView';
import LotTable, { OpeningLotsForm } from './LotTable';
import { canCancel } from '../../lib/trims-correct';
import { Facts, Place, PlaceSelect, QC, SidePanel, dateCell, type ViewProps } from './shared';

export default function ItemPanel({ job, item, data, today, update, canWrite: mayWrite, notify, onClose, onJob, onPrint }: { onPrint: () => void; job: TrimsJob; item: TrimsItem; data: StoreData; today: string; update: ViewProps['update']; canWrite: boolean; notify: ViewProps['notify']; onClose: () => void; onJob: () => void }) {
  const canWrite = mayWrite && !job.closedAt;
  const [lending, setLending] = useState(false), [loanId, setLoanId] = useState<string | null>(null);
  const loans = loanRows(data, today).filter((r) => r.state === 'OPEN' && (r.from.item.id === item.id && r.from.job.id === job.id || r.to.item.id === item.id && r.to.job.id === job.id));
  const stock = inStockQty(item), part = partsOf(item);
  const [rackNo, setRack] = useState(item.locationConfirmed ? item.rackNo : '');
  const [shelfNo, setShelf] = useState(item.locationConfirmed ? item.shelfNo : '');
  const [qc, setQc] = useState<QualityStatus>(item.qualityStatus);
  const [reason, setReason] = useState(item.qualityStatus === 'FAIL' ? item.failRemarks ?? '' : '');
  const [count, setCount] = useState('');
  const [countNote, setCountNote] = useState('');
  const moves = movesOf(data.movements, job, item);
  const lots = lotsOf(item, moves), fromExcel = lots.filter((l) => l.type === OPENING);
  const [typed, setTyped] = useState<Typed>({});
  const [line, setLine] = useState(job.sewingLine);
  const [by, setBy] = useState('');
  const [day, setDay] = useState(today);
  const [dating, setDating] = useState(false);
  const [wrong, setWrong] = useState<Movement | null>(null), backs = new Map(data.movements.flatMap((m) => (m.reversesId ? [[m.reversesId, m] as const] : []))), edits = (data.edits ?? []).filter((e) => e.jobId === job.id && e.itemId === item.id);
  const [pass, setPass] = useState<GatePass | null>(null);
  const plan = lots.map((l) => ({ lotId: l.id, qty: Number(typed[l.id] || 0), left: l.left }));
  const issuing = roundQty(plan.reduce((n, p) => n + p.qty, 0));
  const canIssue = canWrite && issuableQty(item) > 0;
  const canSend = issuing > 0 && plan.every((p) => p.qty >= 0 && p.qty <= p.left) && day <= today && !leftBefore(lots, typed, day);

  const change = (fn: (j: TrimsJob) => { job: TrimsJob; movements: Movement[] }, message: string, done?: () => void, gatePass?: () => GatePass | null) =>
    update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = fn(current);
      const made = gatePass?.();
      return { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), movements: [...r.movements, ...d.movements], ...(made ? { gatePasses: [made, ...d.gatePasses] } : {}) };
    }).then((ok) => { if (ok) { notify(message); done?.(); } });

  const issue = (print: boolean) => {
    let made: GatePass | null = null;
    change((j) => {
      const r = applyIssue(j, { [item.id]: issuing }, { line: line.trim(), receivedBy: by.trim(), day }, { [item.id]: plan });
      made = r.pass;
      return r;
    }, `${fmtNum(issuing, Number.isInteger(issuing) ? 0 : 2)} ${item.unit} issued`, () => { setTyped({}); if (print) setPass(made); }, () => made);
  };

  // Only a confirmed place is filled in: a suggestion must be chosen by a person to become real.
  const placeChanged = rackNo !== (item.locationConfirmed ? item.rackNo : '') || shelfNo !== (item.locationConfirmed ? item.shelfNo : '');
  const qcChanged = qc !== item.qualityStatus || (qc === 'FAIL' && reason !== (item.failRemarks ?? ''));
  const saveDetails = () => change((j) => applyReceive(j, { [item.id]: { receiveQty: 0, qualityStatus: qc, failRemarks: reason, ...(placeChanged ? { rackNo, shelfNo } : {}) } }, { day: today, challan: '' }), 'Item saved');

  return (
    <SidePanel
      title={part.name}
      subtitle={<button type="button" className="ts-link" onClick={onJob}>Job {job.jobNo} · {job.buyer}</button>}
      onClose={onClose}
      footer={<><Button onClick={onPrint}><Printer size={15} />Bin card</Button>{canWrite && job.checklistStatus === 'ACCEPTED' && <Button onClick={() => setLending(true)}><ArrowLeftRight size={15} />Loan</Button>}<span className="spacer" />{canWrite && <Button variant="primary" disabled={!(placeChanged || qcChanged) || (placeChanged && Boolean(rackNo) !== Boolean(shelfNo)) || (qc === 'FAIL' && !reason.trim())} onClick={saveDetails}>Save</Button>}</>}
    >
      <Facts items={[
        ['Colour', part.colour], ['Measurement', part.measure], ['Supplier', item.supplierName],
        ['Required', `${fmtNum(item.totalOrderQty)} ${item.unit}`], ['Received', `${fmtNum(item.receivedQty)} ${item.unit}`], ['Balance', `${fmtNum(item.balanceQty)} ${item.unit}`],
        ['Delivered', `${fmtNum(item.deliveredQty)} ${item.unit}`], ['Stock', `${fmtNum(stock)} ${item.unit}`],
      ]} />
      {loans.length > 0 && <div className="ts-badges"><LoanLines rows={loans} jobId={job.id} itemId={item.id} onOpen={setLoanId} /></div>}
      {lots.length > 0 && <div data-enter-area className="ts-area">
        <div className="ts-panel-head"><h3>Lots</h3>{canWrite && fromExcel.length > 0 && !dating && <Button size="sm" onClick={() => setDating(true)}>Dates</Button>}</div>
        {dating
          ? <OpeningLotsForm lots={fromExcel} today={today} onCancel={() => setDating(false)} onSave={(next) => change((j) => setOpeningLots(j, item.id, next), 'Lots saved', () => setDating(false))} />
          : <div className="ts-scroll ts-lots-box"><LotTable name={item.itemName} lots={lots} typed={typed} onType={canIssue ? setTyped : undefined} /></div>}
        {canIssue && !dating && <div className="ts-inline ts-wrap">
          <DateInput value={day} max={today} aria-label="Issue date" onChange={(e) => setDay(e.target.value || today)} />
          <input type="text" value={line} onChange={(e) => setLine(e.target.value)} placeholder="Line" aria-label="Line" />
          <input type="text" value={by} onChange={(e) => setBy(e.target.value)} placeholder="Received by" aria-label="Received by" />
          <Button size="sm" data-enter="save" disabled={!canSend} onClick={() => issue(false)}>Issue</Button>
          <Button size="sm" variant="primary" data-enter="print" disabled={!canSend} onClick={() => issue(true)}><Printer size={14} />Issue and print</Button>
        </div>}
      </div>}
      {!canWrite && <Facts items={[['Import item', item.imported && 'Yes'], ['Rack / shelf', <Place key="p" item={item} />], ['Inspection', QC[item.qualityStatus].label], ['Fail reason', item.qualityStatus === 'FAIL' && item.failRemarks]]} />}
      {canWrite && <>
      <div className="ts-field"><span>Rack / shelf{isSuggested(item) && ` (suggested ${itemPlace(item)})`}</span><PlaceSelect racks={data.racks} rackNo={rackNo} shelfNo={shelfNo} onChange={(r, s) => { setRack(r); setShelf(s); }} /></div>
      <label className="ts-field"><span>Inspection</span>
        <select value={qc} data-qc={qc} onChange={(e) => setQc(e.target.value as QualityStatus)}>{(Object.keys(QC) as QualityStatus[]).map((k) => <option key={k} value={k}>{QC[k].label}</option>)}</select>
      </label>
      {qc === 'FAIL' && <label className="ts-field"><span>Fail reason *</span><input type="text" className={reason.trim() ? '' : 'is-missing'} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {item.qualityStatus === 'FAIL' && stock > 0 && <Button variant="danger" onClick={() => change((j) => returnToSupplier(j, item.id), `${fmtNum(stock)} ${item.unit} returned to supplier`, onClose)}>Return {fmtNum(stock)} {item.unit} to supplier</Button>}
      <label className="ts-check"><input type="checkbox" checked={Boolean(item.imported)} onChange={(e) => { const on = e.target.checked; change((j) => setImported(j, item.id, on), on ? 'Marked as import item' : 'Import mark removed'); }} />Import item</label>
      <h3>Stock count</h3>
      <div className="ts-inline">
        <input type="number" min={0} step="any" value={count} onChange={(e) => setCount(e.target.value)} placeholder={`Counted ${item.unit}`} aria-label="Counted quantity" />
        <input type="text" value={countNote} onChange={(e) => setCountNote(e.target.value)} placeholder="Reason" aria-label="Reason for difference" />
        <Button size="sm" disabled={count === '' || !(Number(count) >= 0) || Number(count) === stock || !countNote.trim()} onClick={() => change((j) => countStock(j, item.id, Number(count), countNote.trim()), 'Stock corrected', () => { setCount(''); setCountNote(''); })}>Correct</Button>
      </div>
      </>}
      {moves.length > 0 && <h3>History</h3>}
      <ul className="ts-moves">
        {moves.map((m) => {
          const off = backs.has(m.id) || (m.type === 'ISSUE' && data.gatePasses.some((g) => g.no === m.ref && g.cancelledAt));
          return <li key={m.id} className={off ? 'is-off' : ''}><Badge tone={moveLabel(m).tone}>{moveLabel(m).label}</Badge><span>{dateCell(m.day)} {[m.ref, m.type === 'REVERSAL' || !m.ref ? m.note || m.party : ''].filter(Boolean).join(' · ')}{m.by && <small>{m.by}</small>}</span>{off && <Badge tone="balance">Cancelled</Badge>}<b>{m.qty > 0 ? '+' : ''}{fmtNum(m.qty)} {m.unit}</b>
            {canWrite && !off && canCancel(m, data.movements) && <Button size="sm" variant="quiet" onClick={() => setWrong(m)}>Correct</Button>}</li>;
        })}
      </ul>
      <EditLines edits={edits} />
      {wrong && <CorrectPanel moves={[wrong]} data={data} update={update} notify={notify} onClose={() => setWrong(null)} />}
      {lending && <LoanForm job={job} item={item} data={data} today={today} update={update} notify={notify} onClose={() => setLending(false)} />}
      {loanId && <LoanPanel key={loanId} loanId={loanId} data={data} today={today} update={update} notify={notify} canWrite={mayWrite} onClose={() => setLoanId(null)} />}
      {pass && <GatePassPrint jobs={data.jobs} pass={pass} onClose={() => setPass(null)} />}
    </SidePanel>
  );
}
