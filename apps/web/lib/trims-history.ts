// The history of the Trims Store: the ledger as people ask for it, what came in, what went out, and everything.
import { lotsByItem, OPENING, validMoves } from './trims-lots';
import type { GatePass, Movement, StoreData, TrimsJob } from './trims-store';
import { roundQty } from './trims-workbook-parser';

export type HistoryKind = 'RECEIPT' | 'DELIVERY' | 'ALL';
export interface HistoryRow extends Omit<Movement, 'type'> { type: Movement['type'] | typeof OPENING; /** line and person that took the goods */ receiver: string; /** a wrong entry that was taken back */ cancelled?: boolean }

/** Quantities of one kind of goods, never added over different units: "1,200 PCS · 40 CONES". */
export function qtyText(list: { qty: number; unit: string }[], most = 3): string {
  const sum = new Map<string, number>();
  for (const x of list) sum.set(x.unit, roundQty((sum.get(x.unit) ?? 0) + x.qty));
  const all = [...sum].filter(([, q]) => q !== 0).sort((a, b) => b[1] - a[1]);
  return [...all.slice(0, most).map(([unit, q]) => `${q.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unit}`), ...(all.length > most ? [`+${all.length - most}`] : [])].join(' · ');
}

const receiverOf = (m: Movement, pass?: GatePass) => [m.party, pass?.receivedBy].filter(Boolean).join(' · ');

/**
 * RECEIPT: what suppliers brought, also the receipts of the Excel sheets. DELIVERY: what left for the line; a cancelled gate
 * pass did not happen. Both with plain quantities. ALL: every line of the ledger, with a plus or a minus, and the receipts of the Excel sheets too. Newest first.
 */
export function historyRows(data: StoreData, kind: HistoryKind, from = '', to = ''): HistoryRow[] {
  const passes = new Map(data.gatePasses.map((g) => [g.no, g])), rows = new Map<string, HistoryRow>();
  const valid = new Set(validMoves(data.movements));
  const fits = (day: string) => (!from && !to) || (Boolean(day) && (!from || day >= from) && (!to || day <= to));
  for (const m of data.movements) {
    const pass = m.type === 'ISSUE' || m.type === 'CANCEL' ? passes.get(m.ref) : undefined;
    if (!fits(m.day) || (kind === 'RECEIPT' && !(m.type === 'RECEIVE' && valid.has(m))) || (kind === 'DELIVERY' && !(m.type === 'DELIVERED' || (m.type === 'ISSUE' && !pass?.cancelledAt)))) continue;
    const qty = kind === 'DELIVERY' ? -m.qty : m.qty;
    // Taken from two receipts, but one line on the gate pass.
    const key = pass ? `${m.type}|${m.ref}|${m.jobId}|${m.itemId}` : m.id, had = rows.get(key);
    if (had) had.qty = roundQty(had.qty + qty); else rows.set(key, { ...m, qty, receiver: receiverOf(m, pass), ...((!valid.has(m) && !m.reversesId) || (m.type === 'ISSUE' && pass?.cancelledAt) ? { cancelled: true } : {}) });
  }
  const list = [...rows.values()];
  if (kind !== 'DELIVERY') {
    const lots = lotsByItem(data.jobs, data.movements);
    for (const job of data.jobs) for (const it of job.items) for (const l of lots.get(`${job.id}|${it.id}`) ?? []) {
      if (l.type === OPENING && l.received > 0 && fits(l.day)) list.push({ id: `${job.id}|${it.id}|${l.id}`, at: '', day: l.day, type: OPENING, jobId: job.id, itemId: it.id, jobNo: job.jobNo, buyer: job.buyer, itemName: it.itemName, qty: l.received, unit: it.unit, ref: l.ref, party: it.supplierName, receiver: '' });
    }
  }
  return list.sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
}

export interface Step { key: string; day: string; what: 'REQUISITION' | 'ACCEPTED' | 'ORDERED' | 'CLOSED' | HistoryRow['type']; rows: { itemName: string; itemId?: string; qty?: number; unit: string }[]; ref: string; party: string; by: string; cancelled?: boolean }
/** One job from its checklist to its closing, oldest first. Goods on one challan or gate pass are one step. */
export function jobSteps(data: StoreData, job: TrimsJob, orders: { itemId: string; day: string; supplier: string }[] = []): Step[] {
  const steps = new Map<string, Step>(), all = job.items.map((it) => ({ itemName: it.itemName, itemId: it.id, unit: it.unit }));
  const add = (what: Step['what'], day: string, ref: string, party: string, by: string, rows: Step['rows'], cancelled = false) => {
    const key = [what, day, ref, party, by, ...(cancelled ? ['cancelled'] : [])].join('|'), had = steps.get(key);
    if (had) had.rows.push(...rows); else steps.set(key, { key, day, what, rows: [...rows], ref, party, by, ...(cancelled ? { cancelled } : {}) });
  };
  if (job.requestDate) add('REQUISITION', job.requestDate, '', '', job.merchandiser, all);
  if (job.acceptedAt) add('ACCEPTED', job.acceptedAt, '', '', job.acceptedBy ?? '', all);
  for (const o of orders) { const it = all.find((x) => x.itemId === o.itemId); if (it) add('ORDERED', o.day, '', o.supplier, '', [it]); }
  const own = { ...data, jobs: [job], movements: data.movements.filter((m) => (m.jobId ? m.jobId === job.id : m.jobNo === job.jobNo && m.buyer === job.buyer)) };
  const ledger = historyRows(own, 'ALL').reverse();
  for (const r of ledger) add(r.type, r.day, r.ref, r.type === 'ISSUE' ? r.receiver : r.type === OPENING ? r.party : r.type === 'REVERSAL' ? [r.party, r.note].filter(Boolean).join(' · ') : r.party || r.note || '', r.by ?? '', [{ itemName: r.itemName, itemId: r.itemId, qty: r.qty, unit: r.unit }], r.cancelled);
  if (job.closedAt) add('CLOSED', job.closedAt, '', job.closing?.reason ?? '', job.closedBy ?? '', all);
  const last = (s: Step) => Number(s.what === 'CLOSED'), early = (s: Step) => ['REQUISITION', 'ACCEPTED', 'ORDERED'].indexOf(s.what);
  return [...steps.values()].map((s, i) => ({ s, i })).sort((a, b) => a.s.day.localeCompare(b.s.day) || last(a.s) - last(b.s) || (early(a.s) < 0 ? 9 : early(a.s)) - (early(b.s) < 0 ? 9 : early(b.s)) || a.i - b.i).map((x) => x.s);
}
