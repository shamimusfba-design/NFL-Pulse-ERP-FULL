// The receipts of an item and what is left of each, oldest first, and the running ledger of a bin card.
// Free of React so that it can be tested on its own.
import { inStockQty, type Movement, type TrimsItem, type TrimsJob } from './trims-store';
import { roundQty } from './trims-workbook-parser';

/** Stock that no ledger line explains: it came with the workbook. Its second lot is OPENING-2, and so on. */
export const OPENING = 'OPENING';

const isOpening = (id?: string) => id === OPENING || Boolean(id?.startsWith(`${OPENING}-`));

export interface Lot {
  /** 1 for the first lot of the item. */
  no: number;
  /** The ledger line that brought the goods, or OPENING. */
  id: string;
  /** YYYY-MM-DD; '' when the workbook does not say it. */
  day: string;
  type: Movement['type'] | typeof OPENING;
  /** Challan, or the job that gave the goods. A supplier's name is no challan and is left out. */
  ref: string;
  received: number;
  left: number;
}

/** The ledger lines of one item, newest first as in the store. Lines of the earlier releases have no ids. */
export function movesOf(movements: Movement[], job: TrimsJob, item: TrimsItem): Movement[] {
  return movements.filter((m) => (m.itemId && m.jobId ? m.jobId === job.id && m.itemId === item.id : m.jobNo === job.jobNo && m.itemName === item.itemName));
}

/** Entries of a bin card that stand on its first page and on each next one, counted on printed cards. A sticker is always one page. */
const PAGE_LINES: Record<string, [first: number, next: number]> = { A4: [27, 39], A5: [15, 25], A6: [8, 16] };
/** Pages of one bin card with so many entries. */
export function binPages(paper: string, lines: number): number {
  const [first, next] = PAGE_LINES[paper] ?? [Infinity, 1];
  return lines <= first ? 1 : 1 + Math.ceil((lines - first) / next);
}

/** The ledger without wrong lines and the lines that took them back. */
export function validMoves(moves: Movement[]): Movement[] {
  const wrong = new Set(moves.flatMap((m) => m.reversesId ?? []));
  return wrong.size === 0 ? moves : moves.filter((m) => !m.reversesId && !wrong.has(m.id));
}

const sum = (list: { qty: number }[]) => roundQty(list.reduce((n, x) => n + x.qty, 0));

/** The lots of the workbook stock. More receipts in the file than stock to explain were entered in the ERP as well. */
function openingOf(item: TrimsItem, qty: number): { day: string; ref: string; received: number }[] {
  const lots: { day: string; ref: string; received: number }[] = [];
  for (const l of item.openingLots ?? []) {
    const received = roundQty(Math.min(l.qty, qty));
    if (received <= 0) break;
    lots.push({ day: l.day ?? '', ref: l.ref ?? '', received });
    qty = roundQty(qty - received);
  }
  if (qty > 0) lots.push({ day: '', ref: '', received: qty });
  return lots;
}

/** Every receipt, oldest first. Goods that left without naming their receipt are counted from the oldest. */
export function lotsOf(item: TrimsItem, all: Movement[]): Lot[] {
  const moves = validMoves(all);
  const stock = inStockQty(item);
  const lots: (Lot & { at: string })[] = [];
  /** A lot without a date stands after the lot that was written before it. */
  const add = (lot: Omit<Lot, 'left' | 'no'>, at = lot.day) => { lots.push({ no: 0, ...lot, left: lot.received, at }); lots.sort((a, b) => a.at.localeCompare(b.at)); };
  let at = '';
  openingOf(item, roundQty(stock - sum(moves))).forEach((l, i) => add({ id: i ? `${OPENING}-${i + 1}` : OPENING, type: OPENING, ...l }, (at = l.day || at)));
  // The lots of the workbook stock may be written anew after goods left, so they count together, the oldest first.
  const from = (l: Lot, id?: string) => (isOpening(id) ? isOpening(l.id) : l.id === id);
  const take = (qty: number, id?: string) => {
    for (const lot of [...lots.filter((l) => from(l, id)), ...lots.filter((l) => !from(l, id))]) {
      const n = Math.min(lot.left, qty);
      lot.left = roundQty(lot.left - n);
      qty = roundQty(qty - n);
    }
  };
  /** Goods that came back go to the receipt they were taken from, else to the one used last. */
  const giveBack = (qty: number, id?: string) => {
    for (const lot of [...lots.filter((l) => from(l, id)).reverse(), ...lots.filter((l) => !from(l, id)).reverse()]) {
      const n = Math.min(roundQty(lot.received - lot.left), qty);
      lot.left = roundQty(lot.left + n);
      qty = roundQty(qty - n);
    }
    return qty;
  };
  for (const m of [...moves].reverse()) {
    if (m.qty < 0) take(-m.qty, m.lotId);
    else if (m.type === 'RECEIVE' || m.type === 'TRANSFER' || m.type === 'COUNT' || m.type === 'LOAN') add({ id: m.id, day: m.day, type: m.type, ref: m.ref || (m.type === 'RECEIVE' ? '' : m.party), received: m.qty });
    else giveBack(m.qty, m.lotId);
  }
  // A workbook may correct a received quantity afterwards; what is on the shelf is always right.
  const gap = roundQty(stock - lots.reduce((n, l) => n + l.left, 0));
  if (gap < 0) take(-gap);
  else if (gap > 0) {
    const rest = giveBack(gap);
    if (rest > 0) add({ id: OPENING, day: '', type: OPENING, ref: '', received: rest });
  }
  return lots.map(({ at: _at, ...l }, i) => ({ ...l, no: i + 1 }));
}

/** 1st lot, 2nd lot, 3rd lot. */
export function lotName(no: number): string {
  const end = no % 100 >= 11 && no % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][no % 10] ?? 'th';
  return `${no}${end} lot`;
}

/** The lots of every item, by job and item. */
export function lotsByItem(jobs: TrimsJob[], movements: Movement[]): Map<string, Lot[]> {
  const moves = new Map<string, Movement[]>();
  for (const m of movements) {
    const key = m.itemId && m.jobId ? `${m.jobId}|${m.itemId}` : `${m.jobNo}|${m.itemName}|`;
    const list = moves.get(key);
    if (list) list.push(m); else moves.set(key, [m]);
  }
  return new Map(jobs.flatMap((j) => j.items.map((it): [string, Lot[]] => {
    const own = moves.get(`${j.id}|${it.id}`) ?? [], early = moves.get(`${j.jobNo}|${it.itemName}|`) ?? [];
    return [`${j.id}|${it.id}`, lotsOf(it, [...own, ...early])];
  })));
}

/** Typed quantities by lot. */
export type Typed = Record<string, string>;
const typedOf = (typed: Typed, lot: Lot) => Number(typed[lot.id] || 0);

/** First in, first out: a lot opens when everything of the older ones is taken. */
export const isLocked = (lots: Lot[], typed: Typed, lot: Lot) => lots.slice(0, lots.indexOf(lot)).some((o) => typedOf(typed, o) < o.left);

/** Writes the quantity of one lot. Taking less than all of it empties the newer ones. */
export function typeLot(lots: Lot[], typed: Typed, lot: Lot, text: string): Typed {
  const next: Typed = { ...typed, [lot.id]: text };
  if (typedOf(next, lot) < lot.left) for (const newer of lots.slice(lots.indexOf(lot) + 1)) delete next[newer.id];
  return next;
}

/** Goods cannot leave before the day they came. The days of the workbook are only the days of its forms, so they do not count. */
export const leftBefore = (lots: Lot[], typed: Typed, day: string) => lots.some((l) => typedOf(typed, l) > 0 && l.type !== OPENING && l.day > day);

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
  const start = { type: OPENING, party: '', note: '' } as const;
  let held = 0;
  const lines: LedgerLine[] = balance < 0 ? [{ id: OPENING, day: '', ref: '', ...start, inQty: 0, outQty: -balance, balance }]
    : openingOf(item, balance).map((l, i) => ({ id: i ? `${OPENING}-${i + 1}` : OPENING, day: l.day, ref: l.ref, ...start, inQty: l.received, outQty: 0, balance: (held = roundQty(held + l.received)) }));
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
