'use client';
import React, { useMemo, useState } from 'react';
import { Alert, Badge, Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { giveLoan, isBranded, lendable, lendersOf, loanRows, ownNeed, returnLoan, returnable, settleLoan, type Lender } from '../../lib/trims-loans';
import { partsOf } from '../../lib/trims-name';
import { type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import ItemTarget, { type Target } from './ItemTarget';
import { AskReason, Choice, Facts, SidePanel, countText, dateCell, me, type ViewProps } from './shared';

const q = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
type Shared = Pick<ViewProps, 'data' | 'today' | 'update' | 'notify'>;

/** One item goes from one job to another until it comes back. Written once; both jobs show it. */
export function LoanForm({ job, item, data, update, notify, onClose }: Shared & { job: TrimsJob; item: TrimsItem; onClose: () => void }) {
  const canGive = lendable(item) > 0, lenders = useMemo(() => lendersOf(data.jobs, job, item), [data.jobs, job, item]);
  const [way, setWay] = useState<'GIVE' | 'TAKE'>(canGive && item.balanceQty <= 0 ? 'GIVE' : lenders.length > 0 ? 'TAKE' : 'GIVE');
  const [target, setTarget] = useState<Target | null>(null), [from, setFrom] = useState<Lender | null>(null), [qty, setQty] = useState(''), [saving, setSaving] = useState(false);
  const part = partsOf(item), to = way === 'GIVE' ? target?.job : job;
  const giver = way === 'GIVE' ? { job, item, stock: lendable(item) } : from;
  const need = giver && ownNeed(giver.item), free = giver && need !== null ? Math.max(0, giver.stock - need) : null, amount = Number(qty);
  const choose = (l: Lender) => { setFrom(l); setQty(String(Math.min(l.stock, item.balanceQty > 0 ? item.balanceQty : l.stock))); };
  const pick = (t: Target | null) => { setTarget(t); const it = t?.job.items.find((x) => x.id === t.itemId), short = it ? it.balanceQty : 0; if (t && !qty && short > 0) setQty(String(Math.min(short, lendable(item)))); };
  const ok = Boolean(giver && to) && amount > 0 && amount <= giver!.stock && !saving;
  const save = async () => {
    setSaving(true);
    let done = false;
    const saved = await update((d) => {
      const next = giveLoan(d, { fromJobId: giver!.job.id, fromItemId: giver!.item.id, toJobId: to!.id, toItemId: way === 'GIVE' ? target!.itemId || undefined : item.id, qty: amount, by: me().name || undefined });
      done = next !== null;
      return next ?? d;
    });
    setSaving(false);
    if (saved && !done) return notify('This quantity is no longer in stock', 'err');
    if (saved) { notify(`${q(amount)} ${item.unit} lent by job ${giver!.job.jobNo} to job ${to!.jobNo}`); onClose(); }
  };
  return (
    <SidePanel popup title="Loan" subtitle={`Job ${job.jobNo} · ${[part.name, part.colour, part.measure].filter(Boolean).join(' · ')}`} onClose={onClose}
      footer={<><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" data-enter="save" disabled={!ok} onClick={save}>Save</Button></>}>
      <Choice label="Loan" value={way} onChange={(w) => { setWay(w); setQty(''); setFrom(null); setTarget(null); }} options={[{ key: 'TAKE', label: 'Take from a job', count: lenders.length }, { key: 'GIVE', label: 'Give to a job' }]} />
      {way === 'TAKE' && <div className="ts-scroll is-list">
        <table className="ts-table ts-choose" data-no-export="true">
          <thead><tr><th>Buyer</th><th>Job</th><th>Colour</th><th>Measurement</th><th>Stock</th><th>Own need</th><th>Free</th></tr></thead>
          <tbody>
            {lenders.map((l) => {
              const p = partsOf(l.item), own = ownNeed(l.item), rest = own === null ? null : Math.max(0, l.stock - own), on = from?.job.id === l.job.id && from.item.id === l.item.id;
              return <tr key={`${l.job.id}|${l.item.id}`} tabIndex={0} className={on ? 'is-entered' : ''} aria-selected={on} onClick={() => choose(l)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); choose(l); } }}><td>{l.job.buyer}</td><td><strong>{l.job.jobNo}</strong></td><td>{p.colour}</td><td>{p.measure}</td><td>{q(l.stock)}</td><td>{own === null ? '—' : q(own)}</td><td className={rest ? 'is-done' : 'is-balance'}>{rest === null ? '—' : q(rest)}</td></tr>;
            })}
          </tbody>
        </table>
        {lenders.length === 0 && <p className="ts-none">No other job has this item in stock</p>}
      </div>}
      {way === 'GIVE' && (canGive ? <>
        <Facts items={[['Stock', `${q(giver!.stock)} ${item.unit}`], ['Own need', need === null ? '—' : `${q(need!)} ${item.unit}`], ['Free', free === null ? '—' : `${q(free)} ${item.unit}`]]} />
        <ItemTarget jobs={data.jobs.filter((j) => j.id !== job.id && !j.closedAt && j.checklistStatus === 'ACCEPTED')} item={item} target={target} onChange={pick} />
      </> : <p className="ts-none">{(item.loanQty ?? 0) > 0 ? 'This item is borrowed itself' : 'Nothing in stock'}</p>)}
      {giver && to && <label className="ts-field"><span>Quantity ({item.unit}), up to {q(giver.stock)}</span><input type="number" min={0} max={giver.stock} step="any" inputMode="decimal" aria-invalid={amount > giver.stock} value={qty} onChange={(e) => setQty(e.target.value)} /></label>}
      {giver && free !== null && amount > free && amount <= giver.stock && <Alert tone="warn">Job {giver.job.jobNo} needs {q(amount - free)} {item.unit} of this itself.</Alert>}
      {giver && to && isBranded(giver.item) && giver.job.buyer !== to.buyer && <Alert tone="warn">{giver.job.buyer} goods for {to.buyer}: check the name or logo on them.</Alert>}
    </SidePanel>
  );
}

/** Gives goods of a loan back, or ends it without a return. */
export function LoanPanel({ loanId, data, today, update, notify, canWrite, onClose, openJob }: Shared & { loanId: string; canWrite: boolean; onClose: () => void; openJob?: (id: string) => void }) {
  const row = loanRows({ jobs: data.jobs, loans: data.loans?.filter((l) => l.id === loanId) }, today)[0], most = row ? returnable(data, row.loan) : 0;
  const [qty, setQty] = useState(() => (most > 0 ? String(most) : '')), [asking, setAsking] = useState<'settle' | 'cancel' | null>(null), amount = Number(qty);
  if (!row) return null;
  const { loan, from, to, left, state } = row, unit = from.item.unit, p = partsOf(from.item);
  const run = async (change: (d: StoreData) => StoreData | null, message: string) => {
    let done = false;
    const saved = await update((d) => { const next = change(d); done = next !== null; return next ?? d; });
    if (saved && !done) return notify('The stock has changed. Check it again.', 'err');
    if (saved) { notify(message); onClose(); }
  };
  const jobLink = (j: TrimsJob) => (openJob ? <button type="button" className="ts-link" onClick={() => openJob(j.id)}>{j.jobNo} · {j.buyer}</button> : `${j.jobNo} · ${j.buyer}`);
  return (
    <SidePanel popup title={`Loan · ${p.name}`} subtitle={[p.colour, p.measure, dateCell(loan.day), loan.by].filter(Boolean).join(' · ')} onClose={onClose}
      footer={state === 'OPEN' && canWrite ? <><Button onClick={() => setAsking('settle')}>Settle</Button>{loan.returnedQty === 0 && most >= loan.qty && <Button variant="quiet" onClick={() => setAsking('cancel')}>Cancel loan</Button>}<span className="spacer" /><Button onClick={onClose}>Close</Button><Button variant="primary" data-enter="save" disabled={!(amount > 0) || amount > most} onClick={() => run((d) => returnLoan(d, loan.id, amount), `${q(amount)} ${unit} returned to job ${from.job.jobNo}`)}>Return loan</Button></> : undefined}>
      <Facts items={[['Given by', <>{jobLink(from.job)}<small>{from.merchandiser}</small></>], ['Taken by', <>{jobLink(to.job)}<small>{to.merchandiser}</small></>], ['Age', state === 'OPEN' && (row.days > 0 ? countText(row.days, 'day') : 'Today')], ['Loan', `${q(loan.qty)} ${unit}`], ['Returned', `${q(loan.returnedQty)} ${unit}${loan.returnedDay ? ` · ${dateCell(loan.returnedDay)}` : ''}`], state === 'SETTLED' ? ['Settled', `${q(loan.qty - loan.returnedQty)} ${unit} · ${dateCell(loan.settledDay)}`] : ['Left', `${q(left)} ${unit}`]]} />
      {state !== 'OPEN' && <div className="ts-badges"><Badge tone="done">{state === 'RETURNED' ? 'Returned' : 'Settled'}</Badge></div>}
      {state === 'OPEN' && canWrite && <label className="ts-field"><span>Return ({unit}), up to {q(most)}</span><input type="number" min={0} max={most} step="any" inputMode="decimal" disabled={most <= 0} aria-invalid={amount > most} value={qty} onChange={(e) => setQty(e.target.value)} /></label>}
      {asking === 'cancel' && <AskReason action="Cancel loan" onClose={() => setAsking(null)} onDone={(reason) => run((d) => returnLoan(d, loan.id, loan.qty, `Cancelled: ${reason}`), 'Loan cancelled')} />}
      {asking === 'settle' && <Alert tone="warn" action={<><Button size="sm" onClick={() => setAsking(null)}>Cancel</Button><Button size="sm" variant="primary" onClick={() => run((d) => settleLoan(d, loan.id), 'Loan settled')}>Settle</Button></>}>No return: job {from.job.jobNo} has {q(left)} {unit} to buy again.</Alert>}
    </SidePanel>
  );
}
