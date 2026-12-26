'use client';
import { DateInput } from '../ui/DateInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { Alert, Badge, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import { applyIssue, applyReceive, checklistDue, inStockQty, issuableQty, type GatePass, type Movement, type ReceiveEntry, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { lotsOf, movesOf, oldestFirst, type Typed } from '../../lib/trims-lots';
import { roundQty, type QualityStatus } from '../../lib/trims-workbook-parser';
import { focusFirst } from '../shell/keyboard';
import { showQty } from './BinCard';
import LotTable from './LotTable';
import { BackButton, InHouseBadge, PlaceSelect, ShipBadge, type ViewProps } from './shared';

type Draft = Record<string, { qty?: string; challan?: string; qc?: QualityStatus; remarks?: string; rackNo?: string; shelfNo?: string }>;
const numberOf = (v?: string) => Number(v || 0);
const NO_PLACE = { rackNo: '', shelfNo: '' };

/** Goods of one job in and out. One save does what was typed: receive, issue, or both; what was received is booked first. */
export default function GoodsForm({ job, data, today, issueFirst, update, notify, openJob, printBin, onIssued, onDeliverAll, onBack }: { job: TrimsJob; /** the cursor starts at the issue boxes */ issueFirst: boolean; onBack: () => void; onIssued: (g: GatePass) => void; onDeliverAll: () => Promise<void> } & Pick<ViewProps, 'data' | 'today' | 'update' | 'notify' | 'openJob' | 'printBin'>) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { focusFirst(sheet.current, issueFirst ? '.is-out .is-qty' : '.is-due'); focusFirst(sheet.current, '.is-qty'); }, [issueFirst]);
  const [saving, setSaving] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);

  // ---------- receive ----------
  const [draft, setDraft] = useState<Draft>({});
  const [day, setDay] = useState(today);
  const [challan, setChallan] = useState('');
  const [all, setAll] = useState(NO_PLACE);
  const set = (id: string, patch: Draft[string]) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const entryOf = (it: TrimsItem): ReceiveEntry => {
    const e = draft[it.id] ?? {};
    return {
      receiveQty: numberOf(e.qty),
      ...(e.challan?.trim() ? { challan: e.challan.trim() } : {}),
      qualityStatus: e.qc ?? it.qualityStatus,
      failRemarks: e.remarks ?? (it.qualityStatus === 'FAIL' ? it.failRemarks : undefined),
      ...(e.rackNo === undefined ? {} : { rackNo: e.rackNo, shelfNo: e.shelfNo ?? '' }),
    };
  };
  const received = job.items.filter((it) => entryOf(it).receiveQty > 0);
  const over = received.filter((it) => it.totalOrderQty > 0 && it.receivedQty + entryOf(it).receiveQty > it.totalOrderQty);

  // ---------- issue ----------
  /** What is typed for each receipt of each item. The item's own quantity is their sum. */
  const [byLot, setByLot] = useState<Record<string, Typed>>({});
  /** A quantity typed for the item that is more than its receipts hold. */
  const [tooMuch, setTooMuch] = useState<Record<string, string>>({});
  const [line, setLine] = useState(job.sewingLine);
  const [by, setBy] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const lineNames = useMemo(() => [...new Set(data.jobs.map((j) => j.sewingLine).filter(Boolean))].sort(), [data.jobs]);
  const lots = useMemo(() => new Map(job.items.map((it) => [it.id, inStockQty(it) > 0 ? lotsOf(it, movesOf(data.movements, job, it)).filter((l) => l.left > 0) : []])), [job, data.movements]);
  const total = (id: string) => roundQty(Object.values(byLot[id] ?? {}).reduce((n, v) => n + (Number(v) || 0), 0));
  const shown = (id: string) => tooMuch[id] ?? (Object.values(byLot[id] ?? {}).some((v) => v !== '') ? String(total(id)) : '');
  const isMore = (it: TrimsItem) => tooMuch[it.id] !== undefined || lots.get(it.id)!.some((l) => { const q = numberOf(byLot[it.id]?.[l.id]); return !(q >= 0) || q > l.left; }) || total(it.id) > issuableQty(it);
  const issued = job.items.filter((it) => total(it.id) > 0);
  /** A quantity for the whole item is taken from the oldest receipts. */
  const setItem = (it: TrimsItem, text: string) => {
    const qty = Number(text), fits = qty >= 0 && qty <= issuableQty(it);
    setTooMuch(({ [it.id]: _gone, ...rest }) => (text !== '' && !fits ? { ...rest, [it.id]: text } : rest));
    setByLot((was) => ({ ...was, [it.id]: text === '' || !fits ? {} : Object.fromEntries(oldestFirst(lots.get(it.id)!, qty).map((p) => [p.lotId, String(p.qty)])) }));
  };
  const setLots = (id: string, typed: Typed) => {
    setTooMuch(({ [id]: _gone, ...rest }) => rest);
    setByLot((was) => ({ ...was, [id]: typed }));
  };
  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });

  // ---------- save ----------
  const error = job.items.some((it) => !(entryOf(it).receiveQty >= 0)) ? 'Quantity cannot be negative'
    : job.items.some((it) => draft[it.id]?.challan?.trim() && !entryOf(it).receiveQty) ? 'Enter the quantity of the challan'
    : job.items.some((it) => entryOf(it).qualityStatus === 'FAIL' && !entryOf(it).failRemarks?.trim()) ? 'Give a reason for failed items'
    : job.items.some((it) => entryOf(it).rackNo && !entryOf(it).shelfNo) ? 'Choose a shelf'
    : job.items.some(isMore) ? 'Quantity is more than the stock'
    : issued.some((it) => entryOf(it).qualityStatus === 'FAIL') ? 'Failed items cannot be issued' : '';
  const dirty = Object.keys(draft).length > 0 || issued.length > 0 || Object.keys(tooMuch).length > 0;
  const blocked = !dirty || saving || Boolean(error);
  const clear = () => { setDraft({}); setAll(NO_PLACE); setByLot({}); setTooMuch({}); };
  const items = dueOnly ? job.items.filter((it) => it.balanceQty > 0 || draft[it.id] || total(it.id) > 0) : job.items;

  const save = async (print = false) => {
    setSaving(true);
    let pass: GatePass | null = null;
    const got = received.map((it) => ({ jobId: job.id, itemId: it.id }));
    const entries = Object.fromEntries(job.items.filter((it) => draft[it.id]).map((it) => [it.id, entryOf(it)]));
    const qtys = Object.fromEntries(issued.map((it) => [it.id, total(it.id)]));
    const plan = Object.fromEntries(issued.map((it) => [it.id, lots.get(it.id)!.flatMap((l) => { const qty = numberOf(byLot[it.id]?.[l.id]); return qty > 0 ? [{ lotId: l.id, qty }] : []; })]));
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      let next = current, movements: Movement[] = [];
      if (Object.keys(entries).length > 0) { const r = applyReceive(next, entries, { day, challan: challan.trim() }); next = r.job; movements = r.movements; }
      pass = null;
      if (issued.length > 0) { const r = applyIssue(next, qtys, { line: line.trim(), receivedBy: by.trim() }, plan); next = r.job; pass = r.pass; movements = [...r.movements, ...movements]; }
      if (next === current) return d;
      return { ...d, jobs: d.jobs.map((j) => (j === current ? next : j)), gatePasses: pass ? [pass, ...d.gatePasses] : d.gatePasses, movements: [...movements, ...d.movements] };
    });
    setSaving(false);
    if (!ok) return;
    const done = pass as GatePass | null;
    clear();
    if (got.length > 0) setChallan('');
    if (issued.length > 0 && !done) return notify('Nothing left in stock to issue', 'err');
    notify([got.length > 0 && `${got.length} ${got.length === 1 ? 'item' : 'items'} received`, done && `Gate pass ${done.no}`].filter(Boolean).join(' · ') || `Job ${job.jobNo} saved`);
    if (print) { if (done) onIssued(done); else printBin(got); }
  };

  const doing = received.length > 0 && issued.length > 0 ? 'Receive and issue' : issued.length > 0 ? 'Issue' : received.length > 0 ? 'Receive' : 'Save';
  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo} <InHouseBadge job={job} /> <ShipBadge job={job} today={today} /></span>}>
      {checklistDue(job) && <Alert tone="warn" action={<Button size="sm" onClick={() => openJob(job.id)}>Open job</Button>}>Checklist not accepted.</Alert>}
      <div className="ts-slips">
        <section className="ts-slip" aria-label="Receive">
          <h3>Receive</h3>
          <label className="ts-field"><span>Date</span><DateInput value={day} max={today} onChange={(e) => setDay(e.target.value || today)} /></label>
          <label className="ts-field"><span>Challan No for all</span><input type="text" value={challan} onChange={(e) => setChallan(e.target.value)} /></label>
          <div className="ts-field"><span>Rack / shelf for all</span><PlaceSelect racks={data.racks} rackNo={all.rackNo} shelfNo={all.shelfNo} onChange={(rackNo, shelfNo) => { setAll({ rackNo, shelfNo }); if (shelfNo) setDraft((d) => ({ ...d, ...Object.fromEntries(items.map((it) => [it.id, { ...d[it.id], rackNo, shelfNo }])) })); }} /></div>
          <Button onClick={() => setDraft((d) => ({ ...d, ...Object.fromEntries(job.items.filter((it) => it.balanceQty > 0).map((it) => [it.id, { ...d[it.id], qty: String(it.balanceQty) }])) }))}>Fill balance</Button>
        </section>
        <section className="ts-slip is-out" aria-label="Issue">
          <h3>Issue</h3>
          <label className="ts-field"><span>Line</span><input type="text" list="ts-lines" value={line} onChange={(e) => setLine(e.target.value)} /></label>
          <datalist id="ts-lines">{lineNames.map((l) => <option key={l} value={l} />)}</datalist>
          <label className="ts-field"><span>Received by</span><input type="text" value={by} onChange={(e) => setBy(e.target.value)} /></label>
          <Button onClick={() => { for (const it of job.items) if (issuableQty(it) > 0) setItem(it, String(issuableQty(it))); }}>Fill stock</Button>
        </section>
      </div>
      <div className="ts-scroll is-tall" ref={sheet}>
        <table className="ts-table ts-entry ts-both" data-no-export="true">
          <thead><tr><th>Item</th><th>Unit</th><th>Required</th><th>Received</th><th>Balance</th><th className="is-in">Receive now</th><th className="is-in">Challan No</th><th>Stock</th><th className="is-out">Issue now</th><th>Inspection</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {items.map((it) => {
              const e = entryOf(it), list = lots.get(it.id)!, isOpen = open.has(it.id) && list.length > 0, stuck = issuableQty(it) <= 0;
              return (
                <React.Fragment key={it.id}>
                  <tr className={e.receiveQty > 0 || total(it.id) > 0 ? 'is-entered' : ''}>
                    <td>{list.length > 1
                      ? <button type="button" className="ts-unfold" aria-expanded={isOpen} onClick={() => toggle(it.id)}>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span>{it.itemName}</span><b>{list.length} lots</b></button>
                      : it.itemName}</td>
                    <td>{it.unit}</td>
                    <td>{it.totalOrderQty > 0 ? fmtNum(it.totalOrderQty) : <Badge tone="mid">Missing</Badge>}</td>
                    <td>{fmtNum(it.receivedQty)}</td>
                    <td className={it.balanceQty > 0 ? 'is-balance' : ''}>{fmtNum(it.balanceQty)}</td>
                    <td><input type="number" min={0} step="any" inputMode="decimal" aria-label={`Receive ${it.itemName}`} className={`is-qty ${it.balanceQty > 0 ? 'is-due' : ''}`} value={draft[it.id]?.qty ?? ''} onChange={(ev) => set(it.id, { qty: ev.target.value })} /></td>
                    <td><input type="text" className="is-challan" aria-label={`Challan No ${it.itemName}`} title="Only when this item came with another challan" placeholder={e.receiveQty > 0 ? challan : ''} value={draft[it.id]?.challan ?? ''} onChange={(ev) => set(it.id, { challan: ev.target.value })} /></td>
                    <td className="is-done">{showQty(inStockQty(it))}</td>
                    <td className="is-out"><input type="number" min={0} max={issuableQty(it)} step="any" inputMode="decimal" className={`is-qty ${isMore(it) ? 'is-missing' : ''}`} aria-label={`Issue ${it.itemName}`} disabled={stuck} value={shown(it.id)} onChange={(ev) => setItem(it, ev.target.value)} /></td>
                    <td>
                      <select aria-label={`Inspection ${it.itemName}`} data-qc={e.qualityStatus} value={e.qualityStatus} onChange={(ev) => set(it.id, { qc: ev.target.value as QualityStatus })}>
                        <option value="PASS">Pass</option><option value="FAIL">Fail</option>
                      </select>
                      {e.qualityStatus === 'FAIL' && <input type="text" aria-label={`Fail reason ${it.itemName}`} placeholder="Fail reason" className={e.failRemarks?.trim() ? '' : 'is-missing'} value={e.failRemarks ?? ''} onChange={(ev) => set(it.id, { qc: 'FAIL', remarks: ev.target.value })} />}
                    </td>
                    <td><PlaceSelect racks={data.racks} rackNo={e.rackNo ?? (it.locationConfirmed ? it.rackNo : '')} shelfNo={e.shelfNo ?? (it.locationConfirmed ? it.shelfNo : '')} onChange={(rackNo, shelfNo) => set(it.id, { rackNo, shelfNo })} /></td>
                  </tr>
                  {isOpen && <tr className="ts-lots"><td colSpan={11}><LotTable name={it.itemName} lots={list} typed={byLot[it.id]} disabled={stuck} onType={(typed) => setLots(it.id, typed)} /></td></tr>}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ts-actions">
        <label className="ts-check"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />Due items only</label>
        <span className={error ? 'is-balance' : over.length ? 'is-mid' : ''}>{error || (over.length ? `${over.length} items above order quantity` : [received.length > 0 && `${received.length} to receive`, issued.length > 0 && `${issued.length} to issue`].filter(Boolean).join(' · '))}</span>
        <span className="spacer" />
        <Button disabled={!dirty || saving} onClick={clear}>Clear</Button>
        <Button disabled={dirty || saving || !job.items.some((it) => issuableQty(it) > 0)} title="These goods had already left: no gate pass" onClick={onDeliverAll}>Delivery all</Button>
        <Button data-enter="print" disabled={blocked || received.length + issued.length === 0} onClick={() => save(true)}><Printer size={15} />{issued.length > 0 ? 'Save and print gate pass' : 'Save and print bin cards'}</Button>
        <Button variant="primary" data-enter="save" disabled={blocked} onClick={() => save()}>{doing}</Button>
      </div>
    </Card>
  );
}
