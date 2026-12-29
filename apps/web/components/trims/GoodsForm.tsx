'use client';
import { DateInput } from '../ui/DateInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Printer, X } from 'lucide-react';
import { Alert, Badge, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import { applyIssue, applyReceive, checklistDue, inStockQty, issuableQty, type GatePass, type Movement, type ReceiveEntry, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { leftBefore, lotName, lotsOf, movesOf, oldestFirst, type Typed } from '../../lib/trims-lots';
import { partsOf } from '../../lib/trims-name';
import { placeFinder } from '../../lib/trims-places';
import { perText, piecesOf } from '../../lib/trims-need';
import { roundQty, type QualityStatus } from '../../lib/trims-workbook-parser';
import { focusFirst } from '../shell/keyboard';
import { showQty } from './BinCard';
import { loanRows } from '../../lib/trims-loans';
import { LoanPanel } from './LoanForm';
import LoanLines from './LoanLines';
import LotTable from './LotTable';
import { sheetKeys } from './sheetKeys';
import { BackButton, Balance, InHouseBadge, PlaceSelect, ShipBadge, SidePanel, countText, useTicks, type ViewProps } from './shared';

/** Goods that came on one day with one challan. Left out, the date at the top counts. */
interface Line { qty: string; day?: string; challan?: string }
type Draft = Record<string, { qty?: string; challan?: string; /** the item came more than once */ lines?: Line[]; qc?: QualityStatus; remarks?: string; rackNo?: string; shelfNo?: string }>;
const numberOf = (v?: string) => Number(v || 0);
const NO_PLACE = { rackNo: '', shelfNo: '' };

const challanOf = (l: Line) => (l.challan ?? '').trim();

/** One challan brings several items: they are ticked here and the number goes into all their rows. */
function ChallanPicker({ job, linesOf, start, onClose, onOk }: { job: TrimsJob; linesOf: (id: string) => Line[]; start: { itemId: string; challan: string }; onClose: () => void; onOk: (challan: string, picked: Set<string>) => void }) {
  const [no, setNo] = useState(start.challan);
  const [picked, setPicked] = useState(() => new Set(job.items.filter((it) => it.id === start.itemId || (start.challan && linesOf(it.id).some((l) => challanOf(l) === start.challan))).map((it) => it.id)));
  const toggle = (id: string) => setPicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const every = picked.size === job.items.length;
  return (
    <SidePanel popup title="Items of one challan" subtitle={`Job ${job.jobNo}`} onClose={onClose} footer={<><span>{picked.size} {picked.size === 1 ? 'item' : 'items'}</span><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" data-enter="save" disabled={!no.trim() || picked.size === 0} onClick={() => onOk(no.trim(), picked)}>OK</Button></>}>
      <label className="ts-field"><span>Challan No</span><input type="text" maxLength={120} value={no} onChange={(e) => setNo(e.target.value)} /></label>
      <div className="ts-scroll">
        <table className="ts-table ts-pick" data-no-export="true">
          <thead><tr><th><input type="checkbox" aria-label="All items" checked={every} onChange={() => setPicked(new Set(every ? [] : job.items.map((it) => it.id)))} /></th><th>Item</th><th>Colour</th><th>Measurement</th><th>Balance</th><th>Challan No</th></tr></thead>
          <tbody>
            {job.items.map((it) => {
              const part = partsOf(it);
              return (
                <tr key={it.id} className={picked.has(it.id) ? 'is-entered' : ''} onClick={(e) => { if (!(e.target instanceof HTMLInputElement)) toggle(it.id); }}>
                  <td><input type="checkbox" aria-label={`On this challan: ${it.itemName}`} checked={picked.has(it.id)} onChange={() => toggle(it.id)} /></td>
                  <td>{part.name}</td><td>{part.colour}</td><td>{part.measure}</td><td><Balance item={it} /></td><td>{[...new Set(linesOf(it.id).map(challanOf).filter(Boolean))].join(', ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SidePanel>
  );
}

/** Goods of one job in and out. One save does what was typed: receive, issue, or both; what was received is booked first. */
export default function GoodsForm({ job, data, today, issueFirst, update, notify, openJob, printBin, onIssued, onDeliverAll, onBack }: { job: TrimsJob; /** the cursor starts at the issue boxes */ issueFirst: boolean; onBack: () => void; onIssued: (g: GatePass) => void; onDeliverAll: () => Promise<void> } & Pick<ViewProps, 'data' | 'today' | 'update' | 'notify' | 'openJob' | 'printBin'>) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { focusFirst(sheet.current, issueFirst ? '.is-out .is-qty' : '.is-due'); focusFirst(sheet.current, '.is-qty'); }, [issueFirst]);
  const [saving, setSaving] = useState(false);
  const [loanId, setLoanId] = useState<string | null>(null), loans = useMemo(() => loanRows(data, today).filter((r) => r.state === 'OPEN' && (r.from.job.id === job.id || r.to.job.id === job.id)), [data, today, job.id]);
  const [dueOnly, setDueOnly] = useState(false);

  // ---------- receive ----------
  const [draft, setDraft] = useState<Draft>({});
  const [day, setDay] = useState(today);
  const [picking, setPicking] = useState<{ itemId: string; line: number; challan: string } | null>(null);
  const [all, setAll] = useState(NO_PLACE);
  const set = (id: string, patch: Draft[string]) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const linesOf = (id: string): Line[] => draft[id]?.lines ?? (draft[id]?.qty || draft[id]?.challan ? [{ qty: draft[id].qty ?? '', challan: draft[id].challan }] : []);
  const receiptsOf = (id: string) => linesOf(id).map((l) => ({ qty: numberOf(l.qty), day: l.day || day, challan: challanOf(l) }));
  const fixed = useMemo(() => placeFinder(data.places), [data.places]);
  /** Where the row says the goods are: the chosen or saved place, else the item's fixed one. */
  const placeOf = (it: TrimsItem) => { const d = draft[it.id]; return d?.rackNo !== undefined ? { rackNo: d.rackNo, shelfNo: d.shelfNo ?? '' } : it.locationConfirmed ? { rackNo: it.rackNo, shelfNo: it.shelfNo } : fixed(job.buyer, it) ?? NO_PLACE; };
  const entryOf = (it: TrimsItem): ReceiveEntry => {
    const e = draft[it.id] ?? {}, receipts = receiptsOf(it.id);
    return {
      receiveQty: roundQty(receipts.reduce((n, r) => n + r.qty, 0)),
      receipts,
      qualityStatus: e.qc ?? it.qualityStatus,
      failRemarks: e.remarks ?? (it.qualityStatus === 'FAIL' ? it.failRemarks : undefined),
      // Received goods are put where the row says.
      ...(e.rackNo === undefined && (it.locationConfirmed || !placeOf(it).rackNo || !receipts.some((r) => r.qty > 0)) ? {} : placeOf(it)),
    };
  };
  /** One more receipt of the item. What stands in its row becomes the first one. */
  const addLine = (id: string) => { const was = linesOf(id); set(id, { lines: [...(was.length > 0 ? was : [{ qty: '' }]), { qty: '' }], qty: undefined, challan: undefined }); setOpen((o) => new Set(o).add(id)); };
  const setReceipt = (id: string, i: number, patch: Partial<Line>) => set(id, { lines: linesOf(id).map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const setLines = (id: string, lines: Line[]) => set(id, lines.length === 1 && !lines[0].day ? { lines: undefined, ...lines[0] } : { lines: lines.length > 0 ? lines : undefined, qty: undefined, challan: undefined });
  /** Writes one challan into the rows of the ticked items. Goods that came with another challan as well get a receipt more. */
  const spread = (no: string, picked: Set<string>) => {
    const { itemId, line: at, challan: was } = picking!;
    for (const it of job.items) {
      const before = linesOf(it.id), mine = (l: Line, i: number) => (it.id === itemId && i === at) || (was !== '' && challanOf(l) === was);
      if (!picked.has(it.id)) { if (before.some(mine)) setLines(it.id, before.map((l, i) => (mine(l, i) ? { ...l, challan: undefined } : l)).filter((l) => l.qty || l.day || l.challan)); continue; }
      const lines = before.map((l, i) => (mine(l, i) ? { ...l, challan: no } : l));
      if (!lines.some((l) => challanOf(l) === no)) {
        const free = lines.findIndex((l) => !challanOf(l) || !numberOf(l.qty));
        if (free >= 0) lines[free] = { ...lines[free], challan: no }; else lines.push({ qty: '', challan: no });
        if (lines.length > 1) setOpen((o) => new Set(o).add(it.id));
      }
      setLines(it.id, lines);
    }
    setPicking(null);
  };
  const challanBox = (it: TrimsItem, l: Line, i: number, name: string, onChange: (challan: string) => void) => (
    <span className="ts-now">
      <input type="text" maxLength={120} className={`is-challan ${numberOf(l.qty) > 0 && !challanOf(l) ? 'is-missing' : ''}`} aria-label={`Challan No ${name}`} value={l.challan ?? ''} onChange={(ev) => onChange(ev.target.value)} />
      <button type="button" className="ts-icon" aria-label={`Other items on the challan of ${name}`} title="Other items on this challan" onClick={() => setPicking({ itemId: it.id, line: i, challan: challanOf(l) })}><Plus size={15} /></button>
    </span>
  );
  const dropLine = (id: string, i: number) => setLines(id, linesOf(id).filter((_, n) => n !== i));
  const received = job.items.filter((it) => entryOf(it).receiveQty > 0);
  const over = received.filter((it) => it.totalOrderQty > 0 && it.receivedQty + entryOf(it).receiveQty > it.totalOrderQty);

  // ---------- issue ----------
  /** What is typed for each receipt of each item. The item's own quantity is their sum. */
  const [byLot, setByLot] = useState<Record<string, Typed>>({});
  /** A quantity typed for the item that is more than its receipts hold. */
  const [tooMuch, setTooMuch] = useState<Record<string, string>>({});
  const [line, setLine] = useState(job.sewingLine);
  const [by, setBy] = useState('');
  const [outDay, setOutDay] = useState(today);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const lineNames = useMemo(() => [...new Set(data.jobs.map((j) => j.sewingLine).filter(Boolean))].sort(), [data.jobs]);
  const lots = useMemo(() => new Map(job.items.map((it) => [it.id, lotsOf(it, movesOf(data.movements, job, it))])), [job, data.movements]);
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
  const error = job.items.some((it) => receiptsOf(it.id).some((r) => !(r.qty >= 0))) ? 'Quantity cannot be negative'
    : job.items.some((it) => linesOf(it.id).some((l) => challanOf(l) && !numberOf(l.qty))) ? 'Enter the quantity of the challan'
    : received.some((it) => receiptsOf(it.id).some((r) => r.qty > 0 && !r.challan)) ? 'Enter the challan number'
    : received.some((it) => receiptsOf(it.id).some((r) => r.day > today)) || outDay > today ? 'Date cannot be in the future'
    : job.items.some((it) => entryOf(it).qualityStatus === 'FAIL' && !entryOf(it).failRemarks?.trim()) ? 'Give a reason for failed items'
    : job.items.some((it) => entryOf(it).rackNo && !entryOf(it).shelfNo) ? 'Choose a shelf'
    : job.items.some(isMore) ? 'Quantity is more than the stock'
    : issued.some((it) => leftBefore(lots.get(it.id)!, byLot[it.id] ?? {}, outDay)) ? 'Issue date is before the goods came'
    : issued.some((it) => entryOf(it).qualityStatus === 'FAIL') ? 'Failed items cannot be issued' : '';
  const dirty = Object.keys(draft).length > 0 || issued.length > 0 || Object.keys(tooMuch).length > 0;
  const blocked = !dirty || saving || Boolean(error);
  const clear = () => { setDraft({}); setAll(NO_PLACE); setByLot({}); setTooMuch({}); untick(); };
  const items = dueOnly ? job.items.filter((it) => it.balanceQty > 0 || draft[it.id] || total(it.id) > 0) : job.items;
  /** The fill buttons and the bin cards take the ticked items; without a tick the fill buttons take all.
   * An item that is unticked again does not go out. */
  const { ticked, box, untick } = useTicks(items, (gone) => { for (const it of gone) setItem(it, ''); }), chosen = ticked.length > 0 ? ticked : job.items, some = ticked.length > 0 ? ` (${ticked.length})` : '';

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
      if (Object.keys(entries).length > 0) { const r = applyReceive(next, entries, { day, challan: '' }); next = r.job; movements = r.movements; }
      pass = null;
      if (issued.length > 0) { const r = applyIssue(next, qtys, { line: line.trim(), receivedBy: by.trim(), day: outDay }, plan); next = r.job; pass = r.pass; movements = [...r.movements, ...movements]; }
      if (next === current) return d;
      return { ...d, jobs: d.jobs.map((j) => (j === current ? next : j)), gatePasses: pass ? [pass, ...d.gatePasses] : d.gatePasses, movements: [...movements, ...d.movements] };
    });
    setSaving(false);
    if (!ok) return;
    const done = pass as GatePass | null;
    clear();
    if (issued.length > 0 && !done) return notify('Nothing left in stock to issue', 'err');
    notify([got.length > 0 && `${got.length} ${got.length === 1 ? 'item' : 'items'} received`, done && `Gate pass ${done.no}`].filter(Boolean).join(' · ') || `Job ${job.jobNo} saved`);
    if (print) { if (done) onIssued(done); else printBin(got); }
  };

  /** What goes out, in each unit: seen before it is saved. */
  const sums = [...issued.reduce((m, it) => m.set(it.unit, roundQty((m.get(it.unit) ?? 0) + total(it.id))), new Map<string, number>())].map(([unit, qty]) => `${showQty(qty)} ${unit}`).join(', ');
  const doing = received.length > 0 && issued.length > 0 ? 'Receive and issue' : issued.length > 0 ? 'Issue' : received.length > 0 ? 'Receive' : 'Save';
  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo} <InHouseBadge job={job} /> <ShipBadge job={job} today={today} /></span>}>
      {checklistDue(job) && <Alert tone="warn" action={<Button size="sm" onClick={() => openJob(job.id)}>Open job</Button>}>Checklist not accepted.</Alert>}
      {loans.length > 0 && <div className="ts-badges"><LoanLines rows={loans} jobId={job.id} onOpen={setLoanId} /></div>}
      {loanId && <LoanPanel key={loanId} loanId={loanId} data={data} today={today} update={update} notify={notify} canWrite openJob={openJob} onClose={() => setLoanId(null)} />}
      <div className="ts-slips">
        <section className="ts-slip" aria-label="Receive">
          <h3>Receive</h3>
          <label className="ts-field"><span>Date</span><DateInput value={day} max={today} onChange={(e) => setDay(e.target.value || today)} /></label>
          <div className="ts-field"><span>Rack / shelf for all</span><PlaceSelect racks={data.racks} rackNo={all.rackNo} shelfNo={all.shelfNo} onChange={(rackNo, shelfNo) => { setAll({ rackNo, shelfNo }); if (shelfNo) setDraft((d) => ({ ...d, ...Object.fromEntries(items.map((it) => [it.id, { ...d[it.id], rackNo, shelfNo }])) })); }} /></div>
          <Button onClick={() => setDraft((d) => ({ ...d, ...Object.fromEntries(chosen.filter((it) => it.balanceQty > 0).map((it) => [it.id, { ...d[it.id], lines: undefined, qty: String(it.balanceQty) }])) }))}>Fill balance{some}</Button>
        </section>
        <section className="ts-slip is-out" aria-label="Issue">
          <h3>Issue</h3>
          <label className="ts-field"><span>Date</span><DateInput value={outDay} max={today} onChange={(e) => setOutDay(e.target.value || today)} /></label>
          <label className="ts-field"><span>Line</span><input type="text" list="ts-lines" value={line} onChange={(e) => setLine(e.target.value)} /></label>
          <datalist id="ts-lines">{lineNames.map((l) => <option key={l} value={l} />)}</datalist>
          <label className="ts-field"><span>Received by</span><input type="text" value={by} onChange={(e) => setBy(e.target.value)} /></label>
          <Button title={`All stock of the ${ticked.length > 0 ? 'ticked items' : 'job'}, the oldest receipt first`} disabled={!chosen.some((it) => issuableQty(it) > 0)} onClick={() => { for (const it of chosen) if (issuableQty(it) > 0) setItem(it, String(issuableQty(it))); }}>{ticked.length > 0 ? `Fill stock${some}` : 'Issue all'}</Button>
        </section>
      </div>
      <div className="ts-scroll is-tall" ref={sheet} onKeyDown={sheetKeys}>
        <table className="ts-table ts-entry ts-both" data-no-export="true">
          <thead><tr><th className="ts-tick">{box()}</th><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Order qty</th><th>Per piece</th><th>Required</th><th>Received</th><th>Balance</th><th className="is-in">Receive now</th><th className="is-in">Challan No</th><th>Stock</th><th className="is-out">Issue now</th><th>Inspection</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {items.map((it) => {
              const e = entryOf(it), list = lots.get(it.id)!, d = draft[it.id] ?? {}, more = d.lines, isOpen = open.has(it.id) && list.length + (more?.length ?? 0) > 0, stuck = issuableQty(it) <= 0, part = partsOf(it);
              return (
                <React.Fragment key={it.id}>
                  <tr className={e.receiveQty > 0 || total(it.id) > 0 ? 'is-entered' : ''}>
                    <td className="ts-tick">{box(it)}</td>
                    <td>{list.length > 0 || more
                      ? <button type="button" className="ts-unfold" aria-expanded={isOpen} onClick={() => toggle(it.id)}>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span>{part.name}</span>{list.length > 1 && <b>{list.length} lots</b>}</button>
                      : part.name}{it.imported && " "}{it.imported && <Badge tone="info">Import</Badge>}</td>
                    <td className="is-part">{part.colour}</td>
                    <td className="is-part">{part.measure}</td>
                    <td>{it.unit}</td>
                    <td>{piecesOf(it, job.orderQty) > 0 && fmtNum(piecesOf(it, job.orderQty))}</td>
                    <td>{perText(it.perPiece)}</td>
                    <td>{it.totalOrderQty > 0 ? <>{showQty(it.totalOrderQty)}{it.wastagePct > 0 && <small>+{perText(it.wastagePct)}%</small>}</> : <Badge tone="mid">Missing</Badge>}</td>
                    <td>{fmtNum(it.receivedQty)}</td>
                    <td><Balance item={it} /></td>
                    <td><span className="ts-now">
                      {more ? <b className="is-done">{showQty(e.receiveQty)}</b> : <input type="number" min={0} step="any" inputMode="decimal" aria-label={`Receive ${it.itemName}`} className={`is-qty ${it.balanceQty > 0 ? 'is-due' : ''} ${d.challan?.trim() && !numberOf(d.qty) ? 'is-missing' : ''}`} value={d.qty ?? ''} onChange={(ev) => set(it.id, { qty: ev.target.value })} />}
                      <button type="button" className="ts-lot-add" aria-label={`One more receipt of ${it.itemName}`} title="Came more than once: a row for each time" onClick={() => addLine(it.id)}>Lot</button>
                    </span></td>
                    <td>{more ? `${more.length} receipts` : challanBox(it, { qty: d.qty ?? '', challan: d.challan }, 0, it.itemName, (v) => set(it.id, { challan: v }))}</td>
                    <td className="is-done">{showQty(inStockQty(it))}</td>
                    <td className="is-out"><input type="number" min={0} max={issuableQty(it)} step="any" inputMode="decimal" className={`is-qty ${isMore(it) ? 'is-missing' : ''}`} aria-label={`Issue ${it.itemName}`} disabled={stuck} value={shown(it.id)} onChange={(ev) => setItem(it, ev.target.value)} /></td>
                    <td>
                      <select aria-label={`Inspection ${it.itemName}`} data-qc={e.qualityStatus} value={e.qualityStatus} onChange={(ev) => set(it.id, { qc: ev.target.value as QualityStatus })}>
                        <option value="PASS">Pass</option><option value="FAIL">Fail</option>
                      </select>
                      {e.qualityStatus === 'FAIL' && <input type="text" aria-label={`Fail reason ${it.itemName}`} placeholder="Fail reason" className={e.failRemarks?.trim() ? '' : 'is-missing'} value={e.failRemarks ?? ''} onChange={(ev) => set(it.id, { qc: 'FAIL', remarks: ev.target.value })} />}
                    </td>
                    <td><PlaceSelect racks={data.racks} {...placeOf(it)} onChange={(rackNo, shelfNo) => set(it.id, { rackNo, shelfNo })} /></td>
                  </tr>
                  {isOpen && <tr className="ts-lots"><td colSpan={16}><LotTable name={it.itemName} lots={list} typed={byLot[it.id]} disabled={stuck} onType={(typed) => setLots(it.id, typed)}>
                    {more?.map((l, i) => (
                      <tr key={`new-${i}`} className="is-new">
                        <td><b>{lotName(list.length + i + 1)}</b></td>
                        <td><DateInput value={l.day || day} max={today} aria-label={`Received on, ${it.itemName}, ${lotName(list.length + i + 1)}`} onChange={(ev) => setReceipt(it.id, i, { day: ev.target.value || undefined })} /></td>
                        <td>{challanBox(it, l, i, `${it.itemName}, ${lotName(list.length + i + 1)}`, (v) => setReceipt(it.id, i, { challan: v }))}</td>
                        <td><input type="number" min={0} step="any" inputMode="decimal" className={`is-qty is-due ${challanOf(l) && !numberOf(l.qty) ? 'is-missing' : ''}`} aria-label={`Receive ${it.itemName}, ${lotName(list.length + i + 1)}`} value={l.qty} onChange={(ev) => setReceipt(it.id, i, { qty: ev.target.value })} /></td>
                        <td /><td /><td><button type="button" className="ts-icon" aria-label={`Remove receipt ${i + 1} of ${it.itemName}`} title="Remove" onClick={() => dropLine(it.id, i)}><X size={15} /></button></td>
                      </tr>
                    ))}
                  </LotTable></td></tr>}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ts-actions">
        <label className="ts-check"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />Due items only</label>
        <span className={error ? 'is-balance' : over.length ? 'is-mid' : ''}>{error || (over.length ? `${over.length} ${over.length === 1 ? 'item' : 'items'} above required` : [received.length > 0 && `${received.length} to receive`, issued.length > 0 && `${countText(issued.length, 'item')} to issue: ${sums}`].filter(Boolean).join(' · '))}</span>
        <span className="spacer" />
        {ticked.length > 0 && <Button onClick={() => printBin(ticked.map((it) => ({ jobId: job.id, itemId: it.id })))}><Printer size={15} />Bin cards{some}</Button>}
        <Button disabled={!dirty || saving} onClick={clear}>Clear</Button>
        <Button disabled={dirty || saving || !job.items.some((it) => issuableQty(it) > 0)} title="These goods had already left: no gate pass" onClick={onDeliverAll}>Delivery all</Button>
        <Button data-enter="print" disabled={blocked || received.length + issued.length === 0} onClick={() => save(true)}><Printer size={15} />{issued.length > 0 ? 'Save and print gate pass' : 'Save and print bin cards'}</Button>
        <Button variant="primary" data-enter="save" disabled={blocked} onClick={() => save()}>{doing}</Button>
      </div>
      {picking && <ChallanPicker job={job} linesOf={linesOf} start={picking} onClose={() => setPicking(null)} onOk={spread} />}
    </Card>
  );
}
