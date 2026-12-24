// The receipts of an item and what is left of each, oldest first, and the running ledger of a bin card.
// Free of React so that it can be tested on its own.
import { inStockQty, type Movement, type TrimsItem, type TrimsJob } from './trims-store';
import { roundQty } from './trims-workbook-parser';

/** Stock that no ledger line explains: it came with the workbook, which does not say when it was received. */
export const OPENING = 'OPENING';

export interface Lot {
  /** The ledger line that brought the goods, or OPENING. */
  id: string;
  /** YYYY-MM-DD; '' for goods from the workbook. */
  day: string;
  type: Movement['type'] | typeof OPENING;
  /** Challan, or the job that gave the goods. */
  ref: string;
  received: number;
  left: number;
}

/** The ledger lines of one item, newest first as in the store. Lines of the earlier releases have no ids. */
export function movesOf(movements: Movement[], job: TrimsJob, item: TrimsItem): Movement[] {
  return movements.filter((m) => (m.itemId && m.jobId ? m.jobId === job.id && m.itemId === item.id : m.jobNo === job.jobNo && m.itemName === item.itemName));
}

const sum = (list: { qty: number }[]) => roundQty(list.reduce((n, x) => n + x.qty, 0));
const byDay = (a: Lot, b: Lot) => (a.id === OPENING ? -1 : b.id === OPENING ? 1 : a.day.localeCompare(b.day));

/** Every receipt, oldest first. Goods that left without naming their receipt are counted from the oldest. */
export function lotsOf(item: TrimsItem, moves: Movement[]): Lot[] {
  const stock = inStockQty(item);
  const lots: Lot[] = [];
  const add = (lot: Omit<Lot, 'left'>) => { lots.push({ ...lot, left: lot.received }); lots.sort(byDay); };
  const opening = roundQty(stock - sum(moves));
  if (opening > 0) add({ id: OPENING, day: '', type: OPENING, ref: '', received: opening });
  const take = (qty: number, id?: string) => {
    for (const lot of [...lots.filter((l) => l.id === id), ...lots.filter((l) => l.id !== id)]) {
      const n = Math.min(lot.left, qty);
      lot.left = roundQty(lot.left - n);
      qty = roundQty(qty - n);
    }
  };
  /** Goods that came back go to the receipt they were taken from, else to the one used last. */
  const giveBack = (qty: number, id?: string) => {
    for (const lot of [...lots.filter((l) => l.id === id), ...lots.filter((l) => l.id !== id).reverse()]) {
      const n = Math.min(roundQty(lot.received - lot.left), qty);
      lot.left = roundQty(lot.left + n);
      qty = roundQty(qty - n);
    }
    return qty;
  };
  for (const m of [...moves].reverse()) {
    if (m.qty < 0) take(-m.qty, m.lotId);
    else if (m.type === 'RECEIVE' || m.type === 'TRANSFER' || m.type === 'COUNT') add({ id: m.id, day: m.day, type: m.type, ref: m.ref || m.party, received: m.qty });
    else giveBack(m.qty, m.lotId);
  }
  // A workbook may correct a received quantity afterwards; what is on the shelf is always right.
  const gap = roundQty(stock - lots.reduce((n, l) => n + l.left, 0));
  if (gap < 0) take(-gap);
  else if (gap > 0) {
    const rest = giveBack(gap);
    if (rest > 0) add({ id: OPENING, day: '', type: OPENING, ref: '', received: rest });
  }
  return lots;
}

export interface LotQty { lotId: string; qty: number }

/** Shares a quantity over the receipts, the oldest first. */
export function oldestFirst(lots: Lot[], qty: number): LotQty[] {
  const plan: LotQty[] = [];
  for (const lot of lots) {
    const n = roundQty(Math.min(lot.left, qty));
    if (n <= 0) continue;
    plan.push({ lotId: lot.id, qty: n });
    qty = roundQty(qty - n);
  }
  return plan;
}

export interface LedgerLine { id: string; day: string; type: Lot['type']; ref: string; party: string; note: string; inQty: number; outQty: number; balance: number }

/** The bin card: everything that came and went, oldest first, with the stock after each line. */
export function ledgerOf(item: TrimsItem, moves: Movement[]): LedgerLine[] {
  let balance = roundQty(inStockQty(item) - sum(moves));
  const lines: LedgerLine[] = balance !== 0 ? [{ id: OPENING, day: '', type: OPENING, ref: '', party: '', note: '', inQty: Math.max(0, balance), outQty: Math.max(0, -balance), balance }] : [];
  // Goods issued from two receipts on one gate pass are one line.
  for (const m of [...moves].reverse()) {
    balance = roundQty(balance + m.qty);
    const last = lines.at(-1);
    if (last && last.type === m.type && (m.type === 'ISSUE' || m.type === 'CANCEL') && m.ref && last.ref === m.ref) {
      last.inQty = roundQty(last.inQty + Math.max(0, m.qty));
      last.outQty = roundQty(last.outQty + Math.max(0, -m.qty));
      last.balance = balance;
    } else lines.push({ id: m.id, day: m.day, type: m.type, ref: m.ref, party: m.party, note: m.note ?? '', inQty: Math.max(0, m.qty), outQty: Math.max(0, -m.qty), balance });
  }
  return lines;
}

/** The day of the last entry for these goods. The workbook's own date is the day its form was updated. */
export function lastUpdate(items: TrimsItem[], moves: Movement[]): string {
  return [...items.map((it) => it.lastUpdated ?? ''), ...moves.map((m) => m.day)].sort().at(-1) ?? '';
}
