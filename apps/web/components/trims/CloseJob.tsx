'use client';
import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Alert, Button } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import { REST, closeAccount, closeJob, differs, needsNote, readyToClose } from '../../lib/trims-close';
import { qtyText } from '../../lib/trims-history';
import { loanRows } from '../../lib/trims-loans';
import { deliverAll, issuableQty, merchandiserOf, shortItems, type TrimsJob } from '../../lib/trims-store';
import { roundQty, type CloseLine, type RestTo } from '../../lib/trims-workbook-parser';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView } from '../print/PrintView';
import { SidePanel, countText, me, type ViewProps } from './shared';

const q = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);

/** The final account of a job: what is on the shelf is counted, a difference gets its reason, and the rest goes to Reuse. */
export default function CloseJob({ job, shipped, data, today, update, notify, onClose, onClosed }: Pick<ViewProps, 'data' | 'today' | 'update' | 'notify'> & { job: TrimsJob; /** by the orders of the ERP; unknown for a job they do not have */ shipped?: boolean; onClose: () => void; onClosed: () => void }) {
  const account = useMemo(() => closeAccount(job, data.movements), [job, data.movements]);
  const [typed, setTyped] = useState<Record<string, { counted?: string; note?: string; rest?: RestTo }>>({}), [reason, setReason] = useState(''), [notComing, setNotComing] = useState(false), [saving, setSaving] = useState(false);
  const set = (id: string, patch: (typeof typed)[string]) => setTyped((t) => ({ ...t, [id]: { ...t[id], ...patch } }));
  const lines = account.map((l): CloseLine => { const t = typed[l.itemId] ?? {}; return { ...l, counted: t.counted === undefined ? l.left : t.counted.trim() === '' ? NaN : roundQty(Number(t.counted)), rest: t.rest ?? l.rest, note: t.note }; });
  const failed = new Set(job.items.filter((it) => it.qualityStatus === 'FAIL').map((it) => it.id));
  const early = !readyToClose(job, shipped, today), due = shortItems(job), loans = loanRows(data, today).filter((r) => r.state === 'OPEN' && (r.from.job.id === job.id || r.to.job.id === job.id));
  const sumOf = (mine: 'from' | 'to') => qtyText(loans.filter((r) => r[mine].job.id === job.id).map((r) => ({ qty: r.left, unit: r.from.item.unit })));
  // The Excel sheets never said what went to the line, so a shipped job can still show all its goods in stock.
  const unissued = job.items.filter((it) => it.deliveredQty <= 0 && issuableQty(it) > 0);
  const deliver = async () => { if (await update((d) => deliverAll(d, [{ ...job, items: unissued }]))) { setTyped({}); notify(`Job ${job.jobNo} delivered`); } };
  const ok = !saving && lines.every((l) => l.counted >= 0 && !needsNote(l)) && (!early || reason.trim() !== '') && (due.length === 0 || notComing);
  const save = async () => {
    setSaving(true);
    let problem = '';
    const saved = await update((d) => { const next = closeJob(d, job.id, lines, { reason, day: today, by: me().name || undefined }); problem = typeof next === 'string' ? next : ''; return typeof next === 'string' ? d : next; });
    setSaving(false);
    if (problem) return notify(problem, 'err');
    if (saved) { notify(`Job ${job.jobNo} closed`); onClosed(); }
  };
  return (
    <SidePanel wide title={`Close job ${job.jobNo}`} subtitle={`${job.buyer} · ${job.styleNo}`} onClose={onClose}
      footer={<><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" data-enter="save" disabled={!ok} onClick={save}>Close job</Button></>}>
      {early && <Alert tone="warn">The shipment is not finished.<label className="ts-reason"><input type="text" maxLength={300} className={reason.trim() ? '' : 'is-missing'} value={reason} placeholder="Reason" aria-label="Reason for closing before the shipment" onChange={(e) => setReason(e.target.value)} /></label></Alert>}
      {due.length > 0 && <Alert tone="warn">{countText(due.length, 'item')} still due from suppliers: {qtyText(due.map((it) => ({ qty: it.balanceQty, unit: it.unit })))}.<label className="ts-check"><input type="checkbox" checked={notComing} onChange={(e) => setNotComing(e.target.checked)} />Not coming any more</label></Alert>}
      {loans.length > 0 && <Alert tone="warn">Open loans.{sumOf('from') && ` Lent ${sumOf('from')}.`}{sumOf('to') && ` Borrowed ${sumOf('to')}.`}</Alert>}
      {unissued.length > 0 && !early && <Alert tone="warn" action={<Button size="sm" onClick={deliver}>Delivery all</Button>}>No issue entered for {countText(unissued.length, 'item')}.</Alert>}
      <div className="ts-scroll">
        <table className="ts-table ts-entry ts-close" data-no-export="true">
          <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Required</th><th>Received</th>{lines.some((l) => l.loan) && <th>Loan</th>}<th>Issued</th><th>Line return</th><th>Left</th><th>Counted</th><th>Difference</th><th>Rest to</th><th>Reason</th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const diff = roundQty(l.counted - l.left), off = !(l.counted >= 0) || differs(l), t = typed[l.itemId] ?? {};
              return (
                <tr key={l.itemId}>
                  <td>{l.name}</td><td className="is-part">{l.colour}</td><td className="is-part">{l.measure}</td><td>{l.unit}</td><td>{q(l.required)}</td><td>{q(l.received)}</td>{lines.some((x) => x.loan) && <td>{l.loan ? `${l.loan > 0 ? '+' : ''}${q(l.loan)}` : ''}</td>}<td>{q(l.issued)}</td><td>{l.returned ? q(l.returned) : ''}</td><td><b>{q(l.left)}</b></td>
                  <td><input type="number" min={0} step="any" inputMode="decimal" className="is-qty" aria-label={`Counted ${l.name}`} aria-invalid={!(l.counted >= 0)} value={t.counted ?? String(l.left)} onFocus={(e) => e.target.select()} onChange={(e) => set(l.itemId, { counted: e.target.value })} /></td>
                  <td className={off ? 'is-balance' : ''}>{off && l.counted >= 0 && <b>{diff > 0 ? '+' : ''}{q(diff)}</b>}</td>
                  <td>{l.counted > 0 && <select aria-label={`Rest of ${l.name}`} value={l.rest} onChange={(e) => set(l.itemId, { rest: e.target.value as RestTo })}>{(Object.keys(REST) as RestTo[]).filter((k) => k !== 'LEFTOVER' || !failed.has(l.itemId)).map((k) => <option key={k} value={k}>{REST[k]}</option>)}</select>}</td>
                  <td>{(off || (l.rest === 'DAMAGE' && l.counted > 0)) && <input type="text" maxLength={300} aria-label={`Reason, ${l.name}`} className={needsNote(l) ? 'is-missing' : ''} value={t.note ?? ''} onChange={(e) => set(l.itemId, { note: e.target.value })} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SidePanel>
  );
}

/** The final account as it was confirmed, on one page. */
export function ClosingPrint({ job, onClose }: { job: TrimsJob; onClose: () => void }) {
  const lines = job.closing?.lines ?? [], loan = lines.some((l) => l.loan);
  return (
    <PrintView title={`Final account · Job ${job.jobNo}`} papers={[PAPERS.A4L, PAPERS.A4]} remember="job-closing" onClose={onClose}>
      {() => (
        <PrintSheet title="Trims & accessories final account" no={job.jobNo}>
          <PrintFacts items={[['Buyer', job.buyer], ['Job', job.jobNo], ['Style', job.styleNo], ['Order pcs', fmtNum(job.orderQty)], ['Merchandiser', merchandiserOf(job)], ['Ship date', job.shipmentDate && fmtDate(job.shipmentDate)], ['Closed', job.closedAt && fmtDate(job.closedAt)], ['Closed by', job.closedBy], ...(job.closing?.reason ? [['Reason', job.closing.reason] as [string, string]] : [])]} />
          <table data-no-export="true">
            <thead><tr><th className="n">SL</th><th>Item</th><th>Colour</th><th>Measure</th><th>Unit</th><th className="n">Required</th><th className="n">Received</th>{loan && <th className="n">Loan</th>}<th className="n">Issued</th><th className="n">Returned</th><th className="n">Left</th><th className="n">Counted</th><th className="n">Difference</th><th>Rest to</th><th>Reason</th></tr></thead>
            <tbody>
              {lines.map((l, i) => <tr key={l.itemId}><td className="n">{i + 1}</td><td className="wrap">{l.name}</td><td className="wrap">{l.colour}</td><td className="wrap">{l.measure}</td><td>{l.unit}</td><td className="n">{q(l.required)}</td><td className="n">{q(l.received)}</td>{loan && <td className="n">{l.loan ? q(l.loan) : ''}</td>}<td className="n">{q(l.issued)}</td><td className="n">{l.returned ? q(l.returned) : ''}</td><td className="n">{q(l.left)}</td><td className="n"><b>{q(l.counted)}</b></td><td className="n">{differs(l) && q(roundQty(l.counted - l.left))}</td><td>{l.counted > 0 && REST[l.rest]}</td><td className="wrap">{l.note}</td></tr>)}
            </tbody>
          </table>
          <PrintSigns names={['Store keeper', 'Store manager', 'Merchandiser']} />
        </PrintSheet>
      )}
    </PrintView>
  );
}
