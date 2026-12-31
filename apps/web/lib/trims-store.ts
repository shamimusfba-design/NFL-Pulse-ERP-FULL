// Trims & Accessories Store rules, kept free of React so they can be tested on their own.
import { monthOf, monthText, weekOf, weekText } from './week';
import { nameKey, type BuyerItems, type CommonItem } from './trims-common-items';
import { placeFinder, type BuyerPlaces } from './trims-places';
import { partsKey, partsOf } from './trims-name';
import { countsPerPiece, needOf, usualExtraPct, withNeed } from './trims-need';
import { SHELVES_PER_RACK, doesBuyerMatchRack, getRackSide, getRackZone, masterRacks } from '../data/trims-master-racks';
import {
  classifyTrimsCategory,
  composeItemName,
  roundQty,
  storeBuyer,
  withPlay,
  type ParsedTrimsChecklistRecord,
  type OpeningLot,
  type ParsedTrimsItem,
  type PresentJobStatus,
  type QualityStatus,
  type TrimsCategory,
  type TrimsUnit,
} from './trims-workbook-parser';

export type TrimsItem = ParsedTrimsItem;
export type TrimsJob = ParsedTrimsChecklistRecord;

export interface StoreShelf {
  shelfNo: number;
}

export interface StoreRack {
  rackId: string;
  side: 'A' | 'B';
  dedicatedBuyer: string;
  zone: string;
  shelves: StoreShelf[];
}

/** One line of what is physically on (or expected on) a shelf. Always derived from the jobs, never stored. */
export interface ShelfLine {
  jobId: string;
  jobNo: string;
  buyer: string;
  item: TrimsItem;
  inStock: number;
}

export interface ShelfContent {
  stored: ShelfLine[];
  due: ShelfLine[];
}

export interface GatePass {
  no: string;
  jobNo: string;
  buyer: string;
  styleNo: string;
  sewingLine: string;
  issuedAt: string; // ISO timestamp
  receivedBy?: string;
  lines: { itemId: string; itemName: string; qty: number; unit: string; location: string }[];
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
}

/** DELIVERED: goods that had left before issues were entered here. It has no gate pass; a positive line undoes it.
 * REVERSAL: takes back one wrong line, named in `reversesId`. Both lines stay. */
export type MovementType = 'REVERSAL' | 'RECEIVE' | 'ISSUE' | 'DELIVERED' | 'RETURN' | 'LINE_RETURN' | 'CANCEL' | 'TRANSFER' | 'COUNT' | 'DAMAGE' | 'LOAN' | 'LOAN_RETURN';

/** One line of the store ledger. `qty` is signed: what the movement added to or took from stock. */
export interface Movement {
  id: string;
  at: string; // ISO timestamp of the entry
  day: string; // the day the goods moved, YYYY-MM-DD
  type: MovementType;
  /** Missing on entries of the earlier releases. */
  jobId?: string;
  itemId?: string;
  jobNo: string;
  buyer: string;
  itemName: string;
  qty: number;
  unit: string;
  ref: string; // challan or gate pass number
  party: string; // supplier, line or other job
  note?: string;
  /** The receipt these goods were taken from: the id of its ledger line, or OPENING for stock of the workbook. */
  lotId?: string;
  /** The wrong line that this one takes back. */
  reversesId?: string;
  /** Who entered it. Set by the server. */
  by?: string;
}

/** One corrected figure or name: what it was and what it is now. An import is one line without a job. */
export interface StoreEdit {
  id: string;
  at: string;
  jobId?: string;
  itemId?: string;
  jobNo: string;
  buyer: string;
  itemName: string;
  field: string;
  from: string;
  to: string;
  reason?: string;
  by?: string;
}

/** An Excel import, with the jobs as they were before and after it, so that it can be taken back. */
export interface StoreImport {
  id: string;
  at: string;
  file: string;
  newJobs: number;
  changedJobs: number;
  /** Only here where the store works without a server; else asked for when it is needed. */
  jobs?: ImportedJob[];
  by?: string;
  takenBackAt?: string;
  takenBackBy?: string;
  reason?: string;
  /** Items that stayed because somebody had worked on them since. */
  kept?: string[];
}
export interface ImportedJob { was: TrimsJob | null; now: TrimsJob }

/** Goods that one job gave to another until its own arrive. Returned in one or more parts, or settled: then nothing comes back. */
export interface Loan {
  id: string;
  day: string;
  fromJobId: string;
  fromItemId: string;
  toJobId: string;
  toItemId: string;
  qty: number;
  returnedQty: number;
  /** The day of the last return. */
  returnedDay?: string;
  settledDay?: string;
  by?: string;
}

/** Everything the module stores. */
export interface StoreData {
  jobs: TrimsJob[];
  racks: StoreRack[];
  gatePasses: GatePass[];
  movements: Movement[];
  /** Lists of common items that the store changed, one per buyer. */
  buyerItems?: BuyerItems[];
  /** The fixed rack and shelf of items, per buyer. */
  places?: BuyerPlaces[];
  loans?: Loan[];
  edits?: StoreEdit[];
  imports?: StoreImport[];
  /** Demo mode: the day up to which the store was filled (trims-demo.ts). */
  demoDay?: string;
}

export const EMPTY_SHELF: ShelfContent = { stored: [], due: [] };

/** Local calendar day as YYYY-MM-DD (toISOString would give the previous day before 6 AM in Dhaka). */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function inStockQty(it: TrimsItem): number {
  return roundQty(Math.max(0, (it.receivedQty || 0) + (it.loanQty || 0) - (it.deliveredQty || 0)));
}

/** "05A / 3": rack and shelf number as they stand on the rack. Empty without a place. */
export function itemPlace(it: Pick<TrimsItem, 'rackNo' | 'shelfNo'>): string {
  return it.rackNo && it.shelfNo ? `${it.rackNo.replace('RACK-', '')} / ${shelfNumber(it.shelfNo)}` : '';
}

/** A place worked out by the system that nobody has confirmed yet. */
export const isSuggested = (it: TrimsItem): boolean => Boolean(it.rackNo && it.shelfNo && !it.locationConfirmed);

export function shelfNumber(shelfNo: string): number {
  return parseInt(String(shelfNo || '').replace(/\D+/g, ''), 10) || 0;
}

export function shelfKey(rackId: string, shelfNo: string | number): string {
  return `${rackId.toUpperCase()}#${typeof shelfNo === 'number' ? shelfNo : shelfNumber(shelfNo)}`;
}

export function computeJobStatus(job: TrimsJob): PresentJobStatus {
  if (job.checklistStatus !== 'ACCEPTED') return 'Checklist Due';
  if (job.items.some((it) => it.qualityStatus === 'FAIL')) return 'Inspection Fail';
  const received = job.items.reduce((s, it) => s + (it.receivedQty || 0), 0);
  const delivered = job.items.reduce((s, it) => s + (it.deliveredQty || 0), 0);
  if (received <= 0) return 'Ordering Due';
  const allIn = job.items.every((it) => it.receivedQty >= it.totalOrderQty);
  if (allIn && delivered >= received) return 'Delivery Done';
  if (delivered > 0) return 'Delivery Running';
  return allIn ? 'Receive OK' : 'Partial Received Due';
}

export function findJob<T extends { jobNo: string }>(jobs: T[], query: string): T | null {
  const q = query.replace(/#/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!q) return null;
  const exact = jobs.find((j) => j.jobNo.toUpperCase() === q);
  if (exact) return exact;
  // Repeat lots are written "48552 1st": typing the number alone is enough when only one lot exists.
  const lots = jobs.filter((j) => j.jobNo.toUpperCase().startsWith(`${q} `));
  return lots.length === 1 ? lots[0] : null;
}

// ---------------------------------------------------------------------------
// Rack layout
// ---------------------------------------------------------------------------

export function defaultRacks(): StoreRack[] {
  return masterRacks.map(([rackId, dedicatedBuyer]) => ({
    rackId,
    side: getRackSide(rackId),
    dedicatedBuyer: storeBuyer(dedicatedBuyer),
    zone: getRackZone(rackId),
    shelves: Array.from({ length: SHELVES_PER_RACK }, (_, i) => ({ shelfNo: i + 1 })),
  }));
}

/** Cartons stand on the floor in bulk, so no shelf is suggested for them. */
const isCarton = (itemName: string) => /carton(?!.*sticker)|\bctn\b|shipping mark/i.test(itemName);

/**
 * Suggests a shelf for every item without a place: the fixed one the store set for it, else a job's goods are kept
 * together on the emptiest shelf of its buyer's racks. A suggestion is never a real place until a person confirms it
 * (`locationConfirmed`); a confirmed place is never changed. A buyer without a rack gets no suggestion.
 */
export function allocateJobs(jobs: TrimsJob[], racks: StoreRack[], places?: BuyerPlaces[]): TrimsJob[] {
  const fixed = placeFinder(places);
  const load = new Map<string, number>();
  const rackLoad = new Map<string, number>();
  const jobPlace = new Map<string, { rackNo: string; shelfNo: string }>();
  const buyerRacks = new Map<string, StoreRack[]>();
  const racksFor = (buyer: string): StoreRack[] => {
    if (!buyerRacks.has(buyer)) buyerRacks.set(buyer, racks.filter((r) => doesBuyerMatchRack(buyer, r.dedicatedBuyer)));
    return buyerRacks.get(buyer)!;
  };
  const isKept = (job: TrimsJob, it: TrimsItem): boolean => {
    if (!it.rackNo || !it.shelfNo) return false;
    if (it.locationConfirmed) return true;
    const no = shelfNumber(it.shelfNo), set = fixed(job.buyer, it);
    if (set) return set.rackNo === it.rackNo && shelfNumber(set.shelfNo) === no;
    return !isCarton(it.itemName) && racksFor(job.buyer).some((r) => r.rackId === it.rackNo && r.shelves.some((s) => s.shelfNo === no));
  };

  for (const job of jobs) {
    const kept = job.items.filter((it) => isKept(job, it));
    for (const key of new Set(kept.map((it) => shelfKey(it.rackNo, it.shelfNo)))) load.set(key, (load.get(key) || 0) + 1);
    for (const rackNo of new Set(kept.map((it) => it.rackNo))) rackLoad.set(rackNo, (rackLoad.get(rackNo) || 0) + 1);
    // New goods go where the job already is, best where a person has put it. A fixed place is for its own item only.
    const free = kept.filter((it) => !fixed(job.buyer, it)), at = free.find((it) => it.locationConfirmed) ?? free[0];
    if (at) jobPlace.set(job.id, { rackNo: at.rackNo, shelfNo: at.shelfNo });
  }

  const suggest = (job: TrimsJob): { rackNo: string; shelfNo: string } | null => {
    if (!jobPlace.has(job.id)) {
      const shelves = racksFor(job.buyer).flatMap((r) => r.shelves.map((s) => ({
        rackNo: r.rackId,
        shelfNo: s.shelfNo,
        cost: (load.get(shelfKey(r.rackId, s.shelfNo)) || 0) * 1000 + (rackLoad.get(r.rackId) || 0),
      })));
      if (shelves.length === 0) return null;
      const best = shelves.reduce((a, b) => (b.cost < a.cost ? b : a));
      const key = shelfKey(best.rackNo, best.shelfNo);
      load.set(key, (load.get(key) || 0) + 1);
      rackLoad.set(best.rackNo, (rackLoad.get(best.rackNo) || 0) + 1);
      jobPlace.set(job.id, { rackNo: best.rackNo, shelfNo: `S-${String(best.shelfNo).padStart(2, '0')}` });
    }
    return jobPlace.get(job.id)!;
  };

  return jobs.map((job) => ({
    ...job,
    items: job.items.map((it) => {
      if (isKept(job, it)) return it;
      return { ...it, ...(fixed(job.buyer, it) || (!isCarton(it.itemName) && suggest(job)) || { rackNo: '', shelfNo: '' }), locationConfirmed: false };
    }),
  }));
}

/** A person has seen the goods of this shelf there: its suggested places become real ones. */
export function confirmShelf(jobs: TrimsJob[], rackId: string, shelfNo: number): TrimsJob[] {
  const here = (it: TrimsItem) => !it.locationConfirmed && inStockQty(it) > 0 && it.rackNo === rackId && shelfNumber(it.shelfNo) === shelfNo;
  return jobs.map((j) => (j.items.some(here) ? { ...j, items: j.items.map((it) => (here(it) ? { ...it, locationConfirmed: true } : it)) } : j));
}

/** Movements and gate passes under the present number and buyer of their job, for when a job was corrected after them. */
export function withPresentJobs(data: StoreData): StoreData {
  const byId = new Map(data.jobs.map((j) => [j.id, j]));
  const passJob = new Map(data.movements.flatMap((m) => (m.type === 'ISSUE' && m.ref && m.jobId ? [[m.ref, m.jobId] as const] : [])));
  const present = <T extends { jobNo: string; buyer: string }>(line: T, jobId?: string): T => {
    const job = jobId ? byId.get(jobId) : undefined;
    return job && (job.jobNo !== line.jobNo || job.buyer !== line.buyer) ? { ...line, jobNo: job.jobNo, buyer: job.buyer } : line;
  };
  return { ...data, gatePasses: data.gatePasses.map((g) => present(g, passJob.get(g.no))), movements: data.movements.map((m) => present(m, m.jobId)) };
}

/** Goods still to come; without a quantity nothing is awaited, and for a closed job neither. */
export const isAwaited = (job: TrimsJob, it: TrimsItem) => !job.closedAt && it.receivedQty <= 0 && it.totalOrderQty > 0;

/** What sits on each shelf right now, keyed by shelfKey(). */
export function buildShelfContents(jobs: TrimsJob[]): Map<string, ShelfContent> {
  const map = new Map<string, ShelfContent>();
  for (const job of jobs) {
    for (const item of job.items) {
      if (!item.rackNo || !item.shelfNo) continue;
      const inStock = inStockQty(item);
      const isDue = isAwaited(job, item);
      if (inStock <= 0 && !isDue) continue; // fully issued to the floor
      const key = shelfKey(item.rackNo, item.shelfNo);
      let content = map.get(key);
      if (!content) map.set(key, (content = { stored: [], due: [] }));
      (inStock > 0 ? content.stored : content.due).push({ jobId: job.id, jobNo: job.jobNo, buyer: job.buyer, item, inStock });
    }
  }
  return map;
}

/** The goods of one rack by shelf, each job's goods together: what is there and what is still to come. */
export function rackGoods(rack: StoreRack, contents: Map<string, ShelfContent>): { shelfNo: number; lines: ShelfLine[] }[] {
  return rack.shelves.flatMap(({ shelfNo }) => {
    const c = contents.get(shelfKey(rack.rackId, shelfNo));
    const lines = c ? [...c.stored, ...c.due].sort((a, b) => a.buyer.localeCompare(b.buyer) || a.jobNo.localeCompare(b.jobNo) || a.jobId.localeCompare(b.jobId)) : [];
    return lines.length > 0 ? [{ shelfNo, lines }] : [];
  });
}

// ---------------------------------------------------------------------------
// Receive, issue, reuse
// ---------------------------------------------------------------------------

let movementSeq = 0;
export function movement(type: MovementType, job: TrimsJob, it: TrimsItem, qty: number, over: Partial<Movement> = {}): Movement {
  const now = new Date();
  return {
    id: `${now.getTime().toString(36)}-${(++movementSeq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at: now.toISOString(),
    day: localDay(now),
    type,
    jobId: job.id,
    itemId: it.id,
    jobNo: job.jobNo,
    buyer: job.buyer,
    itemName: it.itemName,
    qty: roundQty(qty),
    unit: it.unit,
    ref: '',
    party: '',
    ...over,
  };
}

export function withItems(job: TrimsJob, items: TrimsItem[]): TrimsJob {
  const next = { ...job, items };
  return { ...next, presentStatus: computeJobStatus(next) };
}

export function withQty(it: TrimsItem, receivedQty: number, deliveredQty = it.deliveredQty): TrimsItem {
  return {
    ...it,
    receivedQty: roundQty(receivedQty),
    deliveredQty: roundQty(deliveredQty),
    balanceQty: roundQty(Math.max(0, it.totalOrderQty - receivedQty)),
    deliveryBalance: roundQty(Math.max(0, receivedQty + (it.loanQty ?? 0) - deliveredQty)),
  };
}

/** Goods of one item that came on one day with one challan. */
export interface Receipt { qty: number; day: string; challan: string }

export interface ReceiveEntry {
  receiveQty: number;
  /** An item that came more than once: every receipt with its own day and challan, in place of `receiveQty`. */
  receipts?: Receipt[];
  /** The item's own challan. Left out, the challan of the slip counts. */
  challan?: string;
  qualityStatus: QualityStatus;
  failRemarks?: string;
  /** The place a person chose. Left out, the item stays where it was. */
  rackNo?: string;
  shelfNo?: string;
}

export function applyReceive(
  job: TrimsJob,
  entries: Record<string, ReceiveEntry>,
  slip: { day: string; challan: string }
): { job: TrimsJob; movements: Movement[]; failed: string[] } {
  const movements: Movement[] = [];
  const failed: string[] = [];
  const items = job.items.map((it) => {
    const e = entries[it.id];
    if (!e) return it;
    const receipts = (e.receipts ?? [{ qty: Number(e.receiveQty), day: slip.day, challan: e.challan?.trim() || slip.challan }]).filter((r) => r.qty > 0).sort((a, b) => a.day.localeCompare(b.day));
    const added = roundQty(receipts.reduce((n, r) => n + r.qty, 0)), last = receipts.at(-1)?.day ?? '';
    const chosen = e.rackNo !== undefined;
    const placed = Boolean(e.rackNo && e.shelfNo);
    const rackNo = !chosen ? it.rackNo : placed ? e.rackNo! : '';
    const shelfNo = !chosen ? it.shelfNo : placed ? e.shelfNo! : '';
    const locationConfirmed = chosen ? placed : Boolean(it.locationConfirmed);
    const moved = rackNo !== it.rackNo || shelfNo !== it.shelfNo || locationConfirmed !== Boolean(it.locationConfirmed);
    // A note from the workbook is no reason: a new fail carries only what the person wrote.
    const remarks = e.qualityStatus === 'FAIL' ? e.failRemarks?.trim() || (it.qualityStatus === 'FAIL' ? it.failRemarks : undefined) : it.qualityStatus === 'FAIL' ? undefined : it.failRemarks;
    if (added === 0 && !moved && e.qualityStatus === it.qualityStatus && remarks === it.failRemarks) return it;
    // The ledger holds the newest line first.
    for (const r of [...receipts].reverse()) movements.push(movement('RECEIVE', job, it, r.qty, { day: r.day, ref: r.challan, party: it.supplierName }));
    if (e.qualityStatus === 'FAIL') failed.push(it.itemName);
    return {
      ...withQty(it, it.receivedQty + added),
      qualityStatus: e.qualityStatus,
      failRemarks: remarks,
      rackNo,
      shelfNo,
      locationConfirmed,
      lastUpdated: added > 0 ? last : it.lastUpdated,
      stockEntry: added > 0 ? it.stockEntry ?? ('RECEIVED' as const) : it.stockEntry,
    };
  });
  const changed = items.some((it, i) => it !== job.items[i]);
  return { job: changed ? withItems(job, items) : job, movements, failed };
}

/** Quantity that may leave the store: failed goods stay until they pass inspection or go back to the supplier. */
export function issuableQty(it: TrimsItem): number {
  return it.qualityStatus === 'FAIL' ? 0 : inStockQty(it);
}

export function applyIssue(
  job: TrimsJob,
  qtys: Record<string, number>,
  slip: { line: string; receivedBy: string; /** the day the goods left; today when left out */ day?: string; now?: Date },
  /** From which receipts each item is taken. */
  lots: Record<string, { lotId: string; qty: number }[]> = {}
): { job: TrimsJob; pass: GatePass | null; movements: Movement[] } {
  const p = (n: number) => String(n).padStart(2, '0');
  const now = new Date(slip.now ?? Date.now());
  if (slip.day && slip.day !== localDay(now)) { const [y, m, d] = slip.day.split('-').map(Number); now.setFullYear(y, m - 1, d); }
  const no = `GP-${job.jobNo.replace(/\s+/g, '-')}-${localDay(now).slice(2).replace(/-/g, '')}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const lines: GatePass['lines'] = [];
  const movements: Movement[] = [];
  const items = job.items.map((it) => {
    const qty = roundQty(Math.min(issuableQty(it), Math.max(0, Number(qtys[it.id]) || 0)));
    if (qty <= 0) return it;
    lines.push({ itemId: it.id, itemName: it.itemName, qty, unit: it.unit, location: it.locationConfirmed ? itemPlace(it) : '' });
    const from = (n: number, lotId?: string) => movements.push(movement('ISSUE', job, it, -n, { day: localDay(now), ref: no, party: slip.line, lotId }));
    let rest = qty;
    for (const lot of lots[it.id] ?? []) {
      const n = roundQty(Math.min(rest, Math.max(0, lot.qty)));
      if (n > 0) from(n, lot.lotId);
      rest = roundQty(rest - n);
    }
    if (rest > 0) from(rest);
    const next = withQty(it, it.receivedQty, it.deliveredQty + qty);
    return { ...next, leftoverQty: Math.min(it.leftoverQty ?? 0, inStockQty(next)) };
  });
  if (lines.length === 0) return { job, pass: null, movements };
  return {
    job: withItems(slip.line ? { ...job, sewingLine: slip.line } : job, items),
    movements,
    pass: {
      no,
      jobNo: job.jobNo,
      buyer: job.buyer,
      styleNo: job.styleNo,
      sewingLine: slip.line,
      receivedBy: slip.receivedBy || undefined,
      issuedAt: now.toISOString(),
      lines,
    },
  };
}

/** Picks out goods of a list on the screen. With an item filter on, a job shows only some of its goods. */
const goodsOf = (picked: TrimsJob[]) => new Set(picked.flatMap((j) => j.items.map((it) => `${j.id}|${it.id}`)));

/**
 * Delivery all: everything in stock of these goods had already left. It is no issue of today and makes no gate pass.
 * Failed goods stay: they go back to the supplier.
 */
export function deliverAll(data: StoreData, picked: TrimsJob[]): StoreData {
  const goods = goodsOf(picked);
  const movements: Movement[] = [];
  const jobs = data.jobs.map((job) => {
    const items = job.items.map((it) => {
      const qty = goods.has(`${job.id}|${it.id}`) ? issuableQty(it) : 0;
      if (qty <= 0) return it;
      movements.push(movement('DELIVERED', job, it, -qty));
      return { ...withQty(it, it.receivedQty, it.deliveredQty + qty), leftoverQty: 0 };
    });
    return items.some((it, i) => it !== job.items[i]) ? withItems(job, items) : job;
  });
  return movements.length > 0 ? { ...data, jobs, movements: [...movements, ...data.movements] } : data;
}

/** What "Delivery all" took out of stock and was not undone, by job and item. */
export function deliveredBefore(movements: Movement[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of movements) if (m.type === 'DELIVERED') map.set(`${m.jobId}|${m.itemId}`, roundQty((map.get(`${m.jobId}|${m.itemId}`) ?? 0) - m.qty));
  for (const [key, qty] of map) if (qty <= 0) map.delete(key);
  return map;
}

/** Takes "Delivery all" back: the goods are in stock again. Later issues and returns stay. */
export function undoDelivery(data: StoreData, picked: TrimsJob[], reason: string): StoreData {
  const goods = goodsOf(picked);
  const before = deliveredBefore(data.movements);
  const movements: Movement[] = [];
  const jobs = data.jobs.map((job) => {
    const items = job.items.map((it) => {
      const key = `${job.id}|${it.id}`;
      const qty = goods.has(key) ? Math.min(before.get(key) ?? 0, it.deliveredQty) : 0;
      if (qty <= 0) return it;
      movements.push(movement('DELIVERED', job, it, qty, { note: reason }));
      return withQty(it, it.receivedQty, it.deliveredQty - qty);
    });
    return items.some((it, i) => it !== job.items[i]) ? withItems(job, items) : job;
  });
  return movements.length > 0 ? { ...data, jobs, movements: [...movements, ...data.movements] } : data;
}

/** Goods the line did not use come back to their shelf. */
export function applyLineReturn(job: TrimsJob, qtys: Record<string, number>, slip: { line: string; note: string }): { job: TrimsJob; movements: Movement[] } {
  const movements: Movement[] = [];
  const items = job.items.map((it) => {
    const qty = roundQty(Math.min(it.deliveredQty, Math.max(0, Number(qtys[it.id]) || 0)));
    if (qty <= 0) return it;
    movements.push(movement('LINE_RETURN', job, it, qty, { party: slip.line, note: slip.note || undefined }));
    return { ...withQty(it, it.receivedQty, it.deliveredQty - qty), leftoverQty: roundQty((it.leftoverQty ?? 0) + qty) };
  });
  return { job: movements.length > 0 ? withItems(job, items) : job, movements };
}

/** The job a gate pass was made for, also after its number was corrected. */
export function jobOfPass(data: StoreData, pass: GatePass): TrimsJob | undefined {
  const id = data.movements.find((m) => m.type === 'ISSUE' && m.ref === pass.no)?.jobId;
  return data.jobs.find((j) => (id ? j.id === id : j.jobNo === pass.jobNo && j.buyer === pass.buyer));
}

/** Undoes a wrong gate pass: all its goods are back in stock and the pass stays in the list as cancelled. null when some already came back. */
export function cancelGatePass(data: StoreData, no: string, reason: string): StoreData | null {
  const pass = data.gatePasses.find((g) => g.no === no);
  const job = pass && !pass.cancelledAt ? jobOfPass(data, pass) : undefined;
  if (!pass || !job) return null;
  const back = new Map(pass.lines.map((l) => [l.itemId, l.qty]));
  if (pass.lines.some((l) => (job.items.find((it) => it.id === l.itemId)?.deliveredQty ?? 0) < l.qty)) return null;
  // The goods go back to the receipts they were taken from.
  const movements = job.items.filter((it) => back.has(it.id)).flatMap((it) => {
    const issued = data.movements.filter((m) => m.type === 'ISSUE' && m.ref === no && m.itemId === it.id);
    const whole = roundQty(issued.reduce((n, m) => n - m.qty, 0)) === back.get(it.id);
    return (whole ? issued.map((m) => ({ qty: -m.qty, lotId: m.lotId })) : [{ qty: back.get(it.id)!, lotId: undefined }])
      .map(({ qty, lotId }) => movement('CANCEL', job, it, qty, { ref: no, party: pass.sewingLine, note: reason, lotId }));
  });
  const next = withItems(job, job.items.map((it) => (back.has(it.id) ? withQty(it, it.receivedQty, it.deliveredQty - back.get(it.id)!) : it)));
  return {
    ...data,
    jobs: data.jobs.map((j) => (j === job ? next : j)),
    gatePasses: data.gatePasses.map((g) => (g === pass ? { ...g, cancelledAt: new Date().toISOString(), cancelReason: reason } : g)),
    movements: [...movements, ...data.movements],
  };
}

/** Failed goods go back to the supplier: the quantity leaves stock and is due again. */
export function returnToSupplier(job: TrimsJob, itemId: string): { job: TrimsJob; movements: Movement[] } {
  const movements: Movement[] = [];
  const items = job.items.map((it) => {
    const qty = inStockQty(it);
    if (it.id !== itemId || it.qualityStatus !== 'FAIL' || qty <= 0) return it;
    movements.push(movement('RETURN', job, it, -qty, { party: it.supplierName, note: it.failRemarks }));
    return { ...withQty(it, it.receivedQty - qty), qualityStatus: 'PASS' as const, failRemarks: undefined, stockEntry: 'CORRECTED' as const };
  });
  return { job: movements.length > 0 ? withItems(job, items) : job, movements };
}

/** Sets the stock of a line to what was physically counted on the shelf. */
export function countStock(job: TrimsJob, itemId: string, counted: number, reason: string): { job: TrimsJob; movements: Movement[] } {
  const movements: Movement[] = [];
  const items = job.items.map((it) => {
    const diff = roundQty(Math.max(0, counted) - inStockQty(it));
    if (it.id !== itemId || diff === 0) return it;
    movements.push(movement('COUNT', job, it, diff, { note: reason }));
    return { ...withQty(it, it.receivedQty + diff), stockEntry: 'CORRECTED' as const };
  });
  return { job: movements.length > 0 ? withItems(job, items) : job, movements };
}

export interface SurplusLine {
  id: string;
  /** The job is still running, so its line may need the goods after all. */
  running: boolean;
  /** Why the goods are free: the job was closed, they came back from the line, or more came than was required. */
  source: string;
  jobId: string;
  originJobNo: string;
  buyer: string;
  item: TrimsItem;
  availableQty: number;
}

/** Received above the order quantity. What is lent to another job has already left it. */
export const excessQty = (it: TrimsItem) => (it.totalOrderQty > 0 ? Math.max(0, it.receivedQty + Math.min(0, it.loanQty ?? 0) - it.totalOrderQty) : 0);

/** Passed goods in the store that their job does not need: received above the order, or left over from the line. */
export function surplusLines(jobs: TrimsJob[]): SurplusLine[] {
  return jobs.flatMap((job) =>
    job.items.flatMap((item) => {
      if (item.qualityStatus !== 'PASS') return [];
      const availableQty = roundQty(Math.min(excessQty(item) + (item.leftoverQty ?? 0), inStockQty(item)));
      return availableQty > 0
        ? [{ id: `${job.id}|${item.id}`, jobId: job.id, originJobNo: job.jobNo, buyer: job.buyer, item, availableQty, running: !job.closedAt, source: job.closedAt ? 'Closing' : [(item.leftoverQty ?? 0) > 0 && 'Return', excessQty(item) > 0 && 'Extra'].filter(Boolean).join(', ') }]
        : [];
    })
  );
}

/** Moves surplus from one job to another, onto one of its items or as a new one; the goods stay on the same shelf. */
export function moveSurplus(jobs: TrimsJob[], line: SurplusLine, targetJobId: string, qty: number, targetItemId?: string): { jobs: TrimsJob[]; movements: Movement[] } {
  const target = jobs.find((j) => j.id === targetJobId);
  const origin = jobs.find((j) => j.id === line.jobId);
  if (!target || !origin || target === origin || target.closedAt || !(qty > 0) || qty > line.availableQty) return { jobs, movements: [] };
  const onto = target.items.find((it) => it.id === targetItemId && it.unit === line.item.unit);
  if (targetItemId && !onto) return { jobs, movements: [] };
  const itemId = onto?.id ?? newItemId(target);
  // What came back from the line counts as used by its own job, so that job does not look short again.
  const leftover = roundQty(Math.max(0, qty - excessQty(line.item)));
  const movements = [
    movement('TRANSFER', origin, line.item, -qty, { party: `Job ${target.jobNo}` }),
    movement('TRANSFER', target, onto ?? line.item, qty, { itemId, party: `Job ${origin.jobNo}` }),
  ];
  return {
    movements,
    jobs: jobs.map((job) => {
      if (job === origin) return withItems(job, job.items.map((it) => (it.id === line.item.id ? { ...withQty(it, it.receivedQty - (qty - leftover), it.deliveredQty + leftover), leftoverQty: roundQty((it.leftoverQty ?? 0) - leftover), stockEntry: 'CORRECTED' as const } : it)));
      if (job !== target) return job;
      if (onto) return withItems(job, job.items.map((it) => (it === onto ? { ...withQty(it, it.receivedQty + qty), stockEntry: 'CORRECTED' as const, lastUpdated: localDay() } : it)));
      const added = withQty({ ...line.item, id: itemId, requiredQty: 0, totalOrderQty: 0, leftoverQty: 0, loanQty: undefined, checklistLineId: undefined, openingLots: undefined }, qty, 0);
      return withItems(job, [...job.items, { ...added, stockEntry: 'CORRECTED' as const, failRemarks: `Reused from Job ${origin.jobNo}`, lastUpdated: localDay() }]);
    }),
  };
}

// ---------------------------------------------------------------------------
// Job entry by the store
// ---------------------------------------------------------------------------

export function newItemId(job: { id: string; items: { id: string }[] }, extra = 0): string {
  const used = new Set(job.items.map((it) => it.id));
  let n = job.items.length + 1 + extra;
  while (used.has(`T-${job.id}-${n}`)) n++;
  return `T-${job.id}-${n}`;
}

export interface JobFormLine {
  id?: string;
  baseName: string;
  colour: string;
  size: string;
  unit: TrimsUnit;
  /** Garments the item is for; empty for the whole order. */
  pieces: string;
  perPiece: string;
  requiredQty: string;
  wastagePct: string;
  /** Where the extra % is from: the factory's usual figure, or a person, whose figure stays. */
  extra?: 'USUAL' | 'TYPED';
  supplierName: string;
  /** Comes from abroad. */
  imported?: boolean;
  /** Filled in from the buyer's list. */
  common?: boolean;
}

export interface JobForm {
  id?: string;
  jobNo: string;
  buyer: string;
  styleNo: string;
  itemDescription: string;
  orderQty: string;
  merchandiser: string;
  shipmentDate: string;
  ccd: string;
  sewingLine: string;
  checklistReceived: boolean;
  lines: JobFormLine[];
}

export const emptyLine = (): JobFormLine => ({ baseName: '', colour: '', size: '', unit: 'PCS', pieces: '', perPiece: '', requiredQty: '', wastagePct: '', supplierName: '' });

/** The name cells of a line: item, colour and measurement apart, wherever the sheet had them. */
const namesOf = (it: TrimsItem) => { const { name, colour, measure } = partsOf(it); return { baseName: name, colour, size: measure }; };

export function formFromJob(job: TrimsJob | null): JobForm {
  const n = (v: number) => (v ? String(v) : '');
  return {
    id: job?.id,
    jobNo: job?.jobNo ?? '',
    buyer: job?.buyer ?? '',
    styleNo: job?.styleNo === '—' ? '' : job?.styleNo ?? '',
    itemDescription: job?.itemDescription ?? '',
    orderQty: n(job?.orderQty ?? 0),
    merchandiser: job?.merchandiser ?? '',
    shipmentDate: job?.shipmentDate ?? '',
    ccd: job?.ccd ?? '',
    sewingLine: job?.sewingLine ?? '',
    checklistReceived: job ? job.checklistStatus === 'ACCEPTED' : true,
    lines: job?.items.length
      ? job.items.map((it) => ({
          id: it.id,
          ...namesOf(it),
          unit: it.unit,
          pieces: n(it.pieces ?? 0),
          perPiece: n(it.perPiece ?? 0),
          // Challan-only workbook lines have a total but no required quantity.
          requiredQty: n(it.requiredQty || it.totalOrderQty),
          wastagePct: n(it.wastagePct),
          extra: it.perPiece ? 'TYPED' as const : undefined,
          supplierName: it.supplierName,
          imported: Boolean(it.imported),
        }))
      : [emptyLine()],
  };
}

const formNumber = (v: string): number => (v.trim() === '' ? 0 : Number(v.replace(/,/g, '')));

/** The quantity of a line before and with the extra %. With a number per piece it is worked out, else it is what was entered. */
export function lineNeed(l: JobFormLine, orderQty: string): { calculated: boolean; quantity: number; required: number } {
  const perPiece = countsPerPiece(l.unit) ? formNumber(l.perPiece) : 0, extraPct = formNumber(l.wastagePct);
  if (perPiece > 0) return { calculated: true, ...needOf({ pieces: formNumber(l.pieces) || formNumber(orderQty), perPiece, extraPct, unit: l.unit }) };
  const quantity = formNumber(l.requiredQty);
  return { calculated: false, quantity, required: roundQty(quantity * (1 + extraPct / 100)) };
}

/** The need of a line of a job that is there already: a quantity nobody touched stays to the last piece, also when its extra % was rounded. */
export function needWith(l: JobFormLine, orderQty: string, prev?: TrimsItem) {
  const need = lineNeed(l, orderQty);
  const same = Boolean(prev && !need.calculated && !prev.perPiece && prev.unit === l.unit && need.quantity === (prev.requiredQty || prev.totalOrderQty) && formNumber(l.wastagePct) === (prev.wastagePct || 0));
  return { ...need, same, required: same ? prev!.totalOrderQty : need.required };
}

/** A line with a number per piece and an empty extra % gets the factory's usual one, which follows the quantity until a person types over it.
 * The factory's sheet counts the pieces of ONE colour, so an item of the whole order is worked out by the order divided by its colours. */
export function withUsualExtra(l: JobFormLine, orderQty: string, colours = ''): JobFormLine {
  if (l.extra === 'TYPED' || (!l.extra && l.wastagePct.trim())) return l;
  const pieces = formNumber(l.pieces) || formNumber(orderQty) / Math.max(1, formNumber(colours) || 1);
  const pct = lineNeed(l, orderQty).calculated && pieces > 0 ? usualExtraPct(l.baseName, pieces) : undefined;
  const wastagePct = pct === undefined ? '' : String(pct), extra = pct === undefined ? undefined : 'USUAL' as const;
  return wastagePct === l.wastagePct && extra === l.extra ? l : { ...l, wastagePct, extra };
}

export function validateJobForm(form: JobForm, jobs: TrimsJob[]): string[] {
  const errors: string[] = [];
  const jobNo = form.jobNo.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!jobNo) errors.push('Job No is required.');
  if (!form.buyer.trim()) errors.push('Buyer is required.');
  if (jobNo && jobs.some((j) => j.id !== form.id && j.jobNo.toUpperCase() === jobNo)) errors.push(`Job ${jobNo} already exists. Open it and edit it.`);
  if (!(formNumber(form.orderQty) >= 0)) errors.push('Order quantity must be a number.');
  const lines = form.lines.filter((l) => l.baseName.trim());
  form.lines.forEach((l, i) => {
    if (!l.baseName.trim() && (l.requiredQty.trim() || l.colour.trim() || l.size.trim())) errors.push(`Line ${i + 1}: item name is missing.`);
    if (!(formNumber(l.requiredQty) >= 0)) errors.push(`Line ${i + 1}: required quantity must be a number.`);
    if (!(formNumber(l.perPiece) >= 0)) errors.push(`Line ${i + 1}: per piece must be a number.`);
    if (!(formNumber(l.pieces) >= 0) || !Number.isInteger(formNumber(l.pieces))) errors.push(`Line ${i + 1}: order quantity must be a whole number.`);
    if (lineNeed(l, form.orderQty).calculated && !(formNumber(l.pieces) || formNumber(form.orderQty))) errors.push(`Line ${i + 1}: per piece needs the order quantity of the job.`);
    if (!(formNumber(l.wastagePct) >= 0)) errors.push(`Line ${i + 1}: extra % must be a number.`);
  });
  const old = jobs.find((j) => j.id === form.id);
  if (form.checklistReceived && lines.length === 0) errors.push('Add at least one item, or mark the checklist as not received.');
  else if (form.checklistReceived && old?.checklistStatus !== 'ACCEPTED' && !lines.some((l) => lineNeed(l, form.orderQty).quantity !== 0)) errors.push('Enter the quantity of at least one item, or mark the checklist as not received.');
  if (old?.closedAt) errors.push(`Job ${old.jobNo} is closed.`);
  const keptIds = new Set(lines.map((l) => l.id));
  old?.items.forEach((it) => {
    if (!keptIds.has(it.id) && (it.receivedQty > 0 || it.loanQty)) errors.push(`${it.itemName} has been received and cannot be removed.`);
  });
  return errors;
}

/** Fills the form from a checklist: `job` is what the checklist makes of it. What a person typed stays where the sheet says nothing. */
export function formWithChecklist(form: JobForm, job: TrimsJob, stored: TrimsJob | null): JobForm {
  const next = formFromJob(job), typed = form.lines.filter((l) => !l.id && !isOpen(l) && !isBlankLine(l));
  const head = Object.fromEntries((['buyer', 'jobNo', 'styleNo', 'itemDescription', 'orderQty', 'merchandiser', 'shipmentDate', 'ccd', 'sewingLine'] as const).map((k) => [k, next[k] || form[k]]));
  return { ...next, ...head, id: stored?.id, checklistReceived: true, lines: [...next.lines, ...typed] };
}

/** Turns a checked form into a job, keeping stock, inspection results and shelf places of existing lines. */
/** `draft` is the job as a checklist made it: its lines keep their names, so that a corrected checklist finds them again. */
export function jobFromForm(form: JobForm, old: TrimsJob | null, today: string, draft: TrimsJob | null = null): TrimsJob {
  const id = old?.id ?? draft?.id ?? `JOB-${form.jobNo.trim().replace(/[^a-zA-Z0-9]+/g, '-')}-${Date.now().toString(36)}`;
  const base = { id, items: [...(old?.items ?? []), ...(draft?.items ?? [])] }, from = draft ?? old;
  let added = 0;
  const items = form.lines.filter((l) => l.baseName.trim()).map((l): TrimsItem => {
    const prev = l.id ? base.items.find((it) => it.id === l.id) : undefined;
    const { calculated, quantity: required, required: total, same } = needWith(l, form.orderQty, prev);
    const wastagePct = formNumber(l.wastagePct), perPiece = calculated ? formNumber(l.perPiece) : undefined, pieces = formNumber(l.pieces) || undefined;
    // A name nobody touched stays as it was saved: the next import finds the item by it.
    const was = prev && namesOf(prev), typed = { baseName: l.baseName.trim(), colour: l.colour.trim(), size: l.size.trim() };
    const names = prev && was && was.baseName === typed.baseName && was.colour === typed.colour && was.size === typed.size
      ? { itemName: prev.itemName, baseName: prev.baseName, colour: prev.colour, size: prev.size, category: prev.category }
      : { itemName: composeItemName(typed.baseName, typed.colour, typed.size), baseName: typed.baseName, colour: typed.colour || undefined, size: typed.size || undefined, category: classifyTrimsCategory(l.baseName) };
    const orderQty = formNumber(form.orderQty);
    return withQty(
      {
        ...(prev ?? { id: newItemId(base, added++), receivedQty: 0, deliveredQty: 0, qualityStatus: 'PASS' as const, consumptionSource: 'MERCHANDISER' as const, balanceQty: 0, deliveryBalance: 0 }),
        ...names,
        ...(prev && prev.totalOrderQty <= 0 && total > 0 ? { consumptionSource: 'STORE' as const } : {}),
        unit: l.unit,
        consumption: perPiece ?? (orderQty > 0 && required > 0 ? roundQty(required / orderQty) : prev?.consumption ?? 1),
        consumptionUnit: l.unit === 'CONES' ? 'cone/order' : 'pc/garment',
        requiredQty: required,
        wastagePct,
        perPiece,
        pieces,
        totalOrderQty: total,
        supplierName: l.supplierName.trim(),
        imported: l.imported || undefined,
        rackNo: prev?.rackNo ?? '',
        shelfNo: prev?.shelfNo ?? '',
      },
      prev?.receivedQty ?? 0,
      prev?.deliveredQty ?? 0
    );
  });
  const accepted = form.checklistReceived && items.length > 0;
  const job: TrimsJob = {
    id,
    jobNo: form.jobNo.replace(/\s+/g, ' ').trim(),
    buyer: storeBuyer(form.buyer),
    styleNo: form.styleNo.trim() || '—',
    itemDescription: withPlay(form.buyer, form.itemDescription.trim()),
    orderQty: formNumber(form.orderQty),
    merchandiser: form.merchandiser.trim(),
    shipmentDate: form.shipmentDate,
    ccd: form.ccd || undefined,
    tnaSlot: from?.tnaSlot ?? '',
    sewingLine: form.sewingLine.trim(),
    requestDate: from?.requestDate ?? today,
    checklistStatus: accepted ? 'ACCEPTED' : old?.checklistStatus === 'REVIEW_REQUESTED' ? 'REVIEW_REQUESTED' : 'PENDING_REVIEW',
    acceptedAt: accepted ? from?.acceptedAt ?? today : undefined,
    acceptedBy: accepted ? from?.acceptedBy ?? 'Trims Store' : undefined,
    storeReviewNote: accepted ? undefined : old?.storeReviewNote,
    reviewRequestedAt: accepted ? undefined : old?.reviewRequestedAt,
    presentStatus: 'Checklist Due',
    items,
  };
  return { ...job, presentStatus: computeJobStatus(job) };
}

export const TRIMS_UNITS: TrimsUnit[] = ['PCS', 'METER', 'YARDS', 'CM', 'CONES', 'GROSS', 'ROLL', 'KG'];

const isBlankLine = (l: JobFormLine) => !l.id && !l.baseName.trim() && !l.colour.trim() && !l.size.trim() && !l.pieces.trim() && !l.perPiece.trim() && !l.requiredQty.trim() && !l.wastagePct.trim() && !l.supplierName.trim();

/** Puts pasted rows at row `at`, or at the first blank row without it. Only fully blank rows give way. */
export function insertLines(lines: JobFormLine[], pasted: JobFormLine[], at?: number): JobFormLine[] {
  const blank = lines.findIndex(isBlankLine);
  const i = at ?? (blank === -1 ? lines.length : blank);
  return [...lines.slice(0, i), ...pasted, ...lines.slice(i).filter((l) => !isBlankLine(l))];
}

/** A line that came from the buyer's list and has nothing entered yet. */
const isOpen = (l: JobFormLine) => Boolean(l.common) && !l.id && ![l.colour, l.size, l.pieces, l.perPiece, l.requiredQty, l.wastagePct, l.supplierName].some((v) => v.trim());

/** The lines with the buyer's common items in them. What was entered stays; open lines of another buyer's list go. */
export function withCommonItems(lines: JobFormLine[], items: CommonItem[]): JobFormLine[] {
  const kept = lines.filter((l) => !isOpen(l) && !isBlankLine(l));
  const first = items.flatMap((it) => {
    const own = kept.filter((l) => nameKey(l.baseName) === nameKey(it.name));
    return own.length > 0 ? own : [{ ...emptyLine(), baseName: it.name, unit: it.unit, common: true }];
  });
  const all = [...first, ...kept.filter((l) => !first.includes(l))];
  return all.length > 0 ? all : [emptyLine()];
}

/** Pasted rows take the place of the open common items that they name. */
export function pasteLines(lines: JobFormLine[], pasted: JobFormLine[], at?: number): JobFormLine[] {
  const named = new Set(pasted.map((l) => nameKey(l.baseName)));
  return insertLines(lines, pasted, at).filter((l) => !(isOpen(l) && named.has(nameKey(l.baseName))));
}

/** The columns of the item table, left to right. Required is worked out and takes nothing. */
const LINE_CELLS = ['baseName', 'colour', 'size', 'unit', 'pieces', 'perPiece', 'requiredQty', 'wastagePct', '', 'supplierName'] as const;
const plainNumber = (v: string) => v.replace(/[,%\s]/g, '');
/** Cells copied from Excel go down and to the right from the cell they are pasted in, as in Excel. */
export function fillCells(lines: JobFormLine[], text: string, row: number, column: number, toUnit: (raw: string) => TrimsUnit): JobFormLine[] {
  const next = [...lines];
  text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, r) => {
    const cells = line.split('\t').slice(0, LINE_CELLS.length - column).flatMap((value, c) => {
      const key = LINE_CELLS[column + c], v = value.trim();
      return key === '' ? [] : [[key, key === 'unit' ? toUnit(v) : ['pieces', 'perPiece', 'requiredQty', 'wastagePct'].includes(key) ? plainNumber(v) : v]];
    });
    next[row + r] = { ...(next[row + r] ?? emptyLine()), ...Object.fromEntries(cells), ...(cells.some(([key]) => key === 'wastagePct') ? { extra: 'TYPED' as const } : {}) };
  });
  return next;
}

/** Rows copied from Excel in the order Item, Colour, Size, Unit, Quantity, Extra %, Supplier, or with all columns of the item table. */
export function linesFromPaste(text: string, toUnit: (raw: string) => TrimsUnit): JobFormLine[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((row) => row.split('\t').map((c) => c.trim()))
    .filter((c) => c.some(Boolean) && !/^(name of )?item( name)?$/i.test(c[0]))
    .map((c) => (c.length > 7 ? c : [...c.slice(0, 4), ...Array(Math.max(0, 4 - c.length)).fill(''), '', '', c[4], c[5], '', c[6]]))
    .map(([baseName = '', colour = '', size = '', unit = '', pieces = '', perPiece = '', requiredQty = '', wastagePct = '', , supplierName = '']) => ({
      baseName,
      colour,
      size,
      unit: TRIMS_UNITS.includes(unit.toUpperCase() as TrimsUnit) ? (unit.toUpperCase() as TrimsUnit) : toUnit(unit),
      pieces: plainNumber(pieces),
      perPiece: plainNumber(perPiece),
      requiredQty: plainNumber(requiredQty),
      wastagePct: plainNumber(wastagePct),
      supplierName,
    }));
}

// ---------------------------------------------------------------------------
// Workbook import and saved browser data
// ---------------------------------------------------------------------------

const jobKey = (j: { buyer: string; jobNo: string }) => `${j.buyer.toUpperCase()}|${j.jobNo.toUpperCase()}`;

/**
 * Finds the store's line for each line of a workbook: by name first, then a line whose colour or size was corrected in
 * the workbook, when only one of that item is left on both sides.
 */
function matchItems(old: TrimsItem[], inc: TrimsItem[]): Map<TrimsItem, TrimsItem> {
  const match = new Map<TrimsItem, TrimsItem>();
  const taken = new Set<TrimsItem>();
  const pair = (keyOf: (it: TrimsItem) => string, onlyOne: boolean) => {
    const group = (list: TrimsItem[]) => {
      const m = new Map<string, TrimsItem[]>();
      list.forEach((it) => m.set(keyOf(it), [...(m.get(keyOf(it)) ?? []), it]));
      return m;
    };
    const left = group(old.filter((it) => !taken.has(it)));
    for (const [key, lines] of group(inc.filter((it) => !match.has(it)))) {
      const free = left.get(key) ?? [];
      if (onlyOne && (lines.length !== 1 || free.length !== 1)) continue;
      lines.forEach((it, i) => { if (free[i]) { match.set(it, free[i]); taken.add(free[i]); } });
    }
  };
  pair((it) => nameKey(it.itemName), false);
  // The colour or measurement may stand in the name on one side and in its own column on the other.
  pair(partsKey, false);
  pair((it) => nameKey(it.baseName ?? it.itemName), true);
  return match;
}

/**
 * Brings a workbook into the store. It can be done again and again with newer copies of the same file: every job stands
 * once, its lines follow the file, and what was entered in the ERP (receipts, issues, inspection, places) stays.
 */
/**
 * The dates written in the ERP stay when the workbook is read again; what the file has on top of them came last.
 */
function mergeOpening(prev: OpeningLot[] | undefined, inc: TrimsItem): OpeningLot[] | undefined {
  if (!prev?.some((l) => l.day || l.ref)) return inc.openingLots;
  const file = inc.openingLots ?? [{ qty: inc.receivedQty }];
  if (file.length >= prev.length && prev.every((l, i) => l.qty === file[i].qty)) return file.map((l, i) => ({ ...l, ...prev[i] }));
  const rest = roundQty(inc.receivedQty - prev.reduce((n, l) => n + l.qty, 0));
  if (rest <= 0) return prev;
  const day = file.length === 1 && (file[0].day ?? '') > (prev.at(-1)!.day ?? '') ? file[0].day : undefined;
  return [...prev, { ...(day ? { day } : {}), qty: rest }];
}

/** The store writes when the goods of the workbook came, and in how many lots. */
export function setOpeningLots(job: TrimsJob, itemId: string, lots: OpeningLot[]): { job: TrimsJob; movements: Movement[] } {
  const openingLots = [...lots].sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''));
  return { job: { ...job, items: job.items.map((it) => (it.id === itemId ? { ...it, openingLots } : it)) }, movements: [] };
}

export function mergeJobs(existing: TrimsJob[], imported: TrimsJob[]): TrimsJob[] {
  const merged = new Map(existing.map((j) => [jobKey(j), j]));
  const jobIds = new Set(existing.map((j) => j.id));
  for (const inc of imported) {
    const old = merged.get(jobKey(inc));
    if (!old) {
      // A workbook id comes from the job number, so a job that was renamed since may still hold it.
      let id = inc.id;
      for (let n = 2; jobIds.has(id); n++) id = `${inc.id}-${n}`;
      jobIds.add(id);
      merged.set(jobKey(inc), id === inc.id ? inc : { ...inc, id });
      continue;
    }
    if (old.closedAt) continue; // its account is final
    const match = matchItems(old.items, inc.items);
    const items = inc.items.map((it) => {
      const prev = match.get(it);
      if (!prev) return it;
      // Without an entry in the ERP the file is right, also when a quantity in it was corrected downwards.
      // A blank in the sheet never takes away a quantity that was entered here.
      const need = it.totalOrderQty <= 0 && prev.totalOrderQty > 0 ? prev : it;
      const receivedQty = prev.stockEntry === 'CORRECTED' ? prev.receivedQty : Math.max(it.receivedQty, prev.stockEntry ? prev.receivedQty : roundQty(prev.deliveredQty - (prev.loanQty ?? 0)));
      return {
        ...it,
        id: prev.id,
        ...(need === prev ? { unit: prev.unit, requiredQty: prev.requiredQty, wastagePct: prev.wastagePct, totalOrderQty: prev.totalOrderQty, consumption: prev.consumption, consumptionUnit: prev.consumptionUnit, consumptionSource: prev.consumptionSource } : {}),
        receivedQty,
        balanceQty: roundQty(Math.max(0, need.totalOrderQty - receivedQty)),
        deliveredQty: prev.deliveredQty,
        deliveryBalance: roundQty(Math.max(0, receivedQty + (prev.loanQty ?? 0) - prev.deliveredQty)),
        loanQty: prev.loanQty,
        qualityStatus: prev.qualityStatus,
        stockEntry: prev.stockEntry,
        lastUpdated: prev.stockEntry && (prev.lastUpdated ?? '') > (it.lastUpdated ?? '') ? prev.lastUpdated : it.lastUpdated,
        leftoverQty: prev.leftoverQty,
        openingLots: prev.stockEntry === 'CORRECTED' ? prev.openingLots : mergeOpening(prev.openingLots, it),
        checklistLineId: prev.checklistLineId,
        // The sheets have no number per piece: one entered here stays, with its extra %, and gives the quantity.
        imported: prev.imported || it.imported,
        ...(prev.pieces ? { pieces: prev.pieces } : {}),
        ...(prev.perPiece ? { perPiece: prev.perPiece, wastagePct: prev.wastagePct, unit: prev.unit } : {}),
        failRemarks: prev.qualityStatus === 'FAIL' ? prev.failRemarks : it.failRemarks,
        ...(it.locationConfirmed ? {} : { rackNo: prev.rackNo, shelfNo: prev.shelfNo, locationConfirmed: prev.locationConfirmed }),
      };
    });
    const ids = new Set(items.map((it) => it.id));
    // Lines no longer in the workbook are dropped unless the store has already worked on them.
    const matched = new Set(match.values());
    const kept = old.items.filter((it) => !matched.has(it) && (it.deliveredQty > 0 || it.stockEntry || it.loanQty || it.consumptionSource === 'STORE'));
    let n = items.length;
    const unique = [...items, ...kept].map((it, i) => {
      const clash = i < items.length ? items.findIndex((x) => x.id === it.id) !== i : ids.has(it.id);
      return clash ? { ...it, id: `${it.id}-${++n}` } : it;
    });
    merged.set(jobKey(inc), {
      ...inc,
      id: old.id,
      sewingLine: old.sewingLine || inc.sewingLine,
      shipmentDate: inc.shipmentDate || old.shipmentDate,
      ccd: inc.ccd || old.ccd,
      checklistStatus: old.checklistStatus,
      acceptedAt: old.acceptedAt,
      acceptedBy: old.acceptedBy,
      storeReviewNote: old.storeReviewNote,
      reviewRequestedAt: old.reviewRequestedAt,
      items: unique.map((it) => withNeed(it, inc.orderQty)),
    });
  }
  return [...merged.values()].map((j) => ({ ...j, presentStatus: computeJobStatus(j) }));
}

/** The previous release went live on this day, so a later line date means a person received the goods in the ERP. */
const V13_RELEASE_DAY = '2026-12-19';

/**
 * Brings data saved by the previous release up to the current rules: guessed shelf places, invented sewing lines and
 * wrong balances are dropped; everything a person entered is kept.
 */
export function migrateV13Jobs(saved: TrimsJob[], defaults: TrimsJob[]): TrimsJob[] {
  const fresh = new Map(defaults.map((j) => [j.id, j]));
  return saved.map((job) => {
    const seq = Number(job.id.match(/-(\d+)$/)?.[1]);
    const inventedLine = `Line ${String((seq % 24) + 1).padStart(2, '0')}`;
    const isDefaultShipDate = job.shipmentDate === '2026-11-30' && fresh.get(job.id)?.shipmentDate === '';
    const next: TrimsJob = {
      ...job,
      sewingLine: job.sewingLine === inventedLine ? '' : job.sewingLine,
      shipmentDate: isDefaultShipDate ? '' : job.shipmentDate,
      items: job.items.map((it) => {
        const byHand = (it.lastUpdated || '') >= V13_RELEASE_DAY;
        return {
          ...it,
          category: classifyTrimsCategory(it.itemName),
          balanceQty: roundQty(Math.max(0, it.totalOrderQty - it.receivedQty)),
          rackNo: byHand ? it.rackNo : '',
          shelfNo: byHand ? it.shelfNo : '',
          locationConfirmed: byHand,
        };
      }),
    };
    return { ...next, presentStatus: computeJobStatus(next) };
  });
}

/**
 * Brings saved data of an earlier release up to the present layout, once. The first layout without RACK-20A gives way
 * to the store's board. Shelves used to be named after item types: the names go, and so do the places guessed from them.
 */
export function withBoardLayout(data: StoreData): StoreData {
  const isOld = !data.racks.some((r) => r.rackId === 'RACK-20A');
  if (!isOld && !data.racks.some((r) => r.shelves.some((s) => 'plannedItems' in s))) return data;
  const racks = isOld ? defaultRacks() : data.racks.map((r) => ({ ...r, shelves: r.shelves.map((s) => ({ shelfNo: s.shelfNo })) }));
  const jobs = data.jobs.map((j) => ({ ...j, items: j.items.map((it) => (it.locationConfirmed ? it : { ...it, rackNo: '', shelfNo: '' })) }));
  return { ...data, racks, jobs: allocateJobs(jobs, racks, data.places) };
}

/**
 * Saved data under the present rules: every buyer by one name, and goods without a result count as passed. What is
 * already right stays the same object. A job whose number already stands under the right buyer keeps its old name, so
 * that no job is lost.
 */
export function tidyStore(data: StoreData): StoreData {
  const each = <T,>(list: T[], fix: (x: T) => T): T[] => { const next = list.map(fix); return next.some((x, i) => x !== list[i]) ? next : list; };
  const taken = new Set(data.jobs.map(jobKey));
  const jobs = each(data.jobs, (j) => {
    const items = each(j.items, (it) => (it.qualityStatus === 'PASS' || it.qualityStatus === 'FAIL' ? it : { ...it, qualityStatus: 'PASS' as const }));
    const buyer = storeBuyer(j.buyer), key = jobKey({ ...j, buyer });
    const rename = buyer !== j.buyer && (key === jobKey(j) || !taken.has(key));
    if (rename) taken.add(key);
    return rename ? { ...j, buyer, itemDescription: withPlay(j.buyer, j.itemDescription), items } : items === j.items ? j : { ...j, items };
  });
  const held = new Set(jobs.map(jobKey));
  const line = <T extends { jobNo: string; buyer: string }>(x: T): T => { const buyer = storeBuyer(x.buyer); return buyer === x.buyer || held.has(jobKey(x)) ? x : { ...x, buyer }; };
  const next = { jobs, racks: each(data.racks, (r) => { const b = storeBuyer(r.dedicatedBuyer); return b === r.dedicatedBuyer ? r : { ...r, dedicatedBuyer: b }; }), gatePasses: each(data.gatePasses, line), movements: each(data.movements, line) };
  return next.jobs === data.jobs && next.racks === data.racks && next.gatePasses === data.gatePasses && next.movements === data.movements ? data : { ...data, ...next };
}

/** What an import would do, shown before anything is changed. */
export function importPreview(existing: TrimsJob[], imported: TrimsJob[]) {
  const known = new Map(existing.map((j) => [jobKey(j), j]));
  const before = new Map(existing.flatMap((j) => j.items.map((it) => [`${j.id}|${it.id}`, it.receivedQty])));
  const lower = mergeJobs(existing, imported).flatMap((j) => j.items.filter((it) => it.receivedQty < (before.get(`${j.id}|${it.id}`) ?? 0))).length;
  const items = imported.flatMap((j) => j.items);
  return {
    newJobs: imported.filter((j) => !known.has(jobKey(j))).length,
    /** Received quantities the file puts lower than now: a correction, or an older file. */
    lower,
    updatedJobs: imported.filter((j) => known.has(jobKey(j))).length,
    items: items.length,
    noQty: items.filter((it) => it.totalOrderQty <= 0).length,
    overReceived: items.filter((it) => it.totalOrderQty > 0 && it.receivedQty > it.totalOrderQty).length,
    noShipDate: imported.filter((j) => !j.shipmentDate).length,
  };
}

// ---------------------------------------------------------------------------
// Dashboard and TV figures (counted in jobs, not items)
// ---------------------------------------------------------------------------

export type InHouseState = 'IN_HOUSE' | 'PARTIAL' | 'NOT_RECEIVED';
export type TnaState = 'DONE' | 'LATE' | 'DUE_7' | 'LATER' | 'NO_DATE';

/** In-house = the checklist is accepted and every ordered trims line has been received in full. */
export function inHouseState(job: TrimsJob): InHouseState {
  if (!job.items.some((it) => it.receivedQty > 0)) return 'NOT_RECEIVED';
  return !checklistDue(job) && shortItems(job).length === 0 ? 'IN_HOUSE' : 'PARTIAL';
}

export function checklistDue(job: TrimsJob): boolean {
  return job.checklistStatus !== 'ACCEPTED' || job.items.length === 0;
}

/** The required quantity still has to be entered. Goods reused from another job never had one. */
export const quantityMissing = (it: TrimsItem) => it.totalOrderQty <= 0 && (it.receivedQty <= 0 || it.stockEntry !== 'CORRECTED');

/** Items without quantity: the job that ships next on top, then jobs without a ship date, then those whose date has passed. */
export interface MissingLine { key: string; job: TrimsJob; item: TrimsItem; line: JobFormLine }
export function missingLines(jobs: TrimsJob[], today: string): MissingLine[] {
  const turn = (j: TrimsJob) => (!j.shipmentDate ? '1' : `${j.shipmentDate >= today ? 0 : 2}${j.shipmentDate}`);
  return [...jobs].sort((a, b) => turn(a).localeCompare(turn(b))).flatMap((job) => {
    const { lines } = formFromJob(job);
    return job.items.flatMap((item, i) => (quantityMissing(item) ? [{ key: `${job.id}|${item.id}`, job, item, line: lines[i] }] : []));
  });
}
/** Puts the typed quantities (by the key of the line) on the newest jobs. An item that got its quantity elsewhere in the meantime keeps that. */
export function fillQuantities(jobs: TrimsJob[], typed: Record<string, JobFormLine>, today: string): TrimsJob[] {
  return jobs.map((job) => {
    const open = new Set(job.items.filter((it) => quantityMissing(it) && typed[`${job.id}|${it.id}`]).map((it) => it.id));
    if (open.size === 0) return job;
    const form = formFromJob(job);
    return jobFromForm({ ...form, lines: form.lines.map((l) => (open.has(l.id!) ? { ...typed[`${job.id}|${l.id}`], id: l.id } : l)) }, job, today);
  });
}

export function shortItems(job: TrimsJob): TrimsItem[] {
  return job.closedAt ? [] : job.items.filter((it) => it.receivedQty < it.totalOrderQty);
}

export function daysToShip(job: TrimsJob, today: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(job.shipmentDate)) return null;
  return Math.round((Date.parse(job.shipmentDate) - Date.parse(today)) / 86400000);
}

/** Trims position against the shipment date in the T&A. */
export function tnaState(job: TrimsJob, today: string): TnaState {
  if (inHouseState(job) === 'IN_HOUSE') return 'DONE';
  const days = daysToShip(job, today);
  if (days === null) return 'NO_DATE';
  if (days < 0) return 'LATE';
  return days <= 7 ? 'DUE_7' : 'LATER';
}

export interface GroupRow {
  name: string;
  jobs: number;
  orderQty: number;
  inHouse: number;
  partial: number;
  notReceived: number;
  /** Jobs still not in-house. */
  pending: number;
  late: number;
  checklistDue: number;
  shortItems: number;
  noQtyItems: number;
}

/** "Mr. Zamman" and "Mr.Zamman" in the workbook are the same person. */
export function personName(raw: string): string {
  return raw.trim().replace(/^(mrs|mr|ms|md)(\.\s*|\s+)/i, (_, t: string) => `${t[0].toUpperCase()}${t.slice(1).toLowerCase()}. `).trim();
}

export function groupJobs(jobs: TrimsJob[], nameOf: (j: TrimsJob) => string, today: string): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const job of jobs) {
    const name = nameOf(job) || 'Not given';
    let g = map.get(name);
    if (!g) map.set(name, (g = { name, jobs: 0, orderQty: 0, inHouse: 0, partial: 0, notReceived: 0, pending: 0, late: 0, checklistDue: 0, shortItems: 0, noQtyItems: 0 }));
    const state = inHouseState(job);
    g.jobs++;
    g.orderQty += job.orderQty;
    if (state === 'IN_HOUSE') g.inHouse++;
    else g.pending++;
    if (state === 'PARTIAL') g.partial++;
    if (state === 'NOT_RECEIVED') g.notReceived++;
    if (tnaState(job, today) === 'LATE') g.late++;
    if (checklistDue(job)) g.checklistDue++;
    g.shortItems += shortItems(job).length;
    if (!checklistDue(job)) g.noQtyItems += job.items.filter(quantityMissing).length;
  }
  return [...map.values()].sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
}

export function storeSummary(jobs: TrimsJob[], gatePasses: GatePass[], today: string) {
  const all = groupJobs(jobs, () => 'all', today)[0];
  const byShipDate = (a: TrimsJob, b: TrimsJob) => a.shipmentDate.localeCompare(b.shipmentDate) || a.jobNo.localeCompare(b.jobNo);
  return {
    total: jobs.length,
    orderQty: all?.orderQty ?? 0,
    inHouse: all?.inHouse ?? 0,
    partial: all?.partial ?? 0,
    notReceived: all?.notReceived ?? 0,
    checklistDue: all?.checklistDue ?? 0,
    late: all?.late ?? 0,
    noDate: jobs.filter((j) => tnaState(j, today) === 'NO_DATE').length,
    qcFail: jobs.filter((j) => j.items.some((it) => it.qualityStatus === 'FAIL')).length,
    buyers: groupJobs(jobs, (j) => j.buyer, today),
    merchandisers: groupJobs(jobs, (j) => personName(j.merchandiser), today).sort((a, b) => b.pending - a.pending || b.jobs - a.jobs),
    urgent: jobs.filter((j) => tnaState(j, today) === 'LATE' || tnaState(j, today) === 'DUE_7').sort(byShipDate),
    due7: jobs.filter((j) => tnaState(j, today) === 'DUE_7').sort(byShipDate),
    shipToday: jobs.filter((j) => j.shipmentDate === today),
    receivedToday: jobs.filter((j) => j.items.some((it) => it.receivedQty > 0 && it.lastUpdated === today)),
    issuedToday: gatePasses.filter((g) => !g.cancelledAt && localDay(new Date(g.issuedAt)) === today),
  };
}

export const AGE_BUCKETS = ['0-30 days', '31-60 days', '61-90 days', 'Over 90 days', 'No date'] as const;

/** Lines in stock by the time since goods last arrived; old stock is money standing on a shelf. */
export function stockAge(jobs: TrimsJob[], today: string): { label: string; lines: number; jobs: number }[] {
  const out = AGE_BUCKETS.map((label) => ({ label: label as string, lines: 0, jobs: new Set<string>() }));
  for (const job of jobs) {
    for (const it of job.items) {
      if (inStockQty(it) <= 0) continue;
      const days = it.lastUpdated && /^\d{4}-\d{2}-\d{2}$/.test(it.lastUpdated) ? Math.round((Date.parse(today) - Date.parse(it.lastUpdated)) / 86400000) : null;
      const b = out[days === null ? 4 : days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3];
      b.lines++;
      b.jobs.add(job.id);
    }
  }
  return out.map((b) => ({ label: b.label, lines: b.lines, jobs: b.jobs.size })).filter((b) => b.lines > 0 || b.label !== 'No date');
}

export type TickerTone = 'due' | 'mid' | 'done' | 'info';

export interface TickerLine {
  tone: TickerTone;
  label: string;
  text: string;
  jobNo?: string;
}

const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const TICKER_JOBS = 12;

function itemNames(items: TrimsItem[], max = 2): string {
  const names = [...new Set(items.map((it) => it.baseName ?? it.itemName))];
  return names.slice(0, max).join(', ') + (names.length > max ? ` +${names.length - max} more` : '');
}

/** Store news for the TV, most useful first. */
export function tickerLines(jobs: TrimsJob[], gatePasses: GatePass[], today: string): TickerLine[] {
  const s = storeSummary(jobs, gatePasses, today);
  const lines: TickerLine[] = [];
  const add = (tone: TickerTone, label: string, text: string, jobNo?: string) => lines.push({ tone, label, text, jobNo });
  const missing = (j: TrimsJob) => (checklistDue(j) ? 'checklist not received' : shortItems(j).length > 0 ? `waiting for ${itemNames(shortItems(j))}` : 'order quantity not entered');

  if (s.issuedToday.length === 0) add('info', 'Issued today', 'no goods issued yet');
  s.issuedToday.forEach((g) => add('done', 'Issued today', `Job ${g.jobNo} ${g.buyer}, ${plural(g.lines.length, 'item')}${g.sewingLine ? ` to ${g.sewingLine}` : ''}`, g.jobNo));
  if (s.receivedToday.length > 0) add('done', 'Received today', s.receivedToday.map((j) => j.jobNo).slice(0, TICKER_JOBS).join(', '));
  s.shipToday.forEach((j) => add(inHouseState(j) === 'IN_HOUSE' ? 'done' : 'due', 'Ships today', `Job ${j.jobNo} ${j.buyer}, ${inHouseState(j) === 'IN_HOUSE' ? 'trims in-house' : missing(j)}`, j.jobNo));

  const week = s.due7.filter((j) => j.shipmentDate !== today);
  if (week.length > 0) add('due', 'Urgent', `${plural(week.length, 'job')} shipping within 7 days, trims not in-house`);
  week.slice(0, TICKER_JOBS).forEach((j) => add('due', 'Urgent', `Job ${j.jobNo} ${j.buyer} ships in ${plural(daysToShip(j, today)!, 'day')}, ${missing(j)}`, j.jobNo));

  const late = s.urgent.filter((j) => tnaState(j, today) === 'LATE');
  if (late.length > 0) add('due', 'Ship date passed', `${plural(late.length, 'job')} still without all trims`);
  late.slice(0, TICKER_JOBS).forEach((j) => add('due', 'Ship date passed', `Job ${j.jobNo} ${j.buyer}, ${missing(j)}`, j.jobNo));

  s.merchandisers.filter((m) => m.pending > 0 && m.name !== 'Not given').forEach((m) => add('mid', 'Pending by merchandiser', `${m.name}: ${plural(m.pending, 'job')} not in-house, ${plural(m.shortItems, 'item')} to come`));
  add(s.checklistDue > 0 ? 'mid' : 'done', 'Checklist due', s.checklistDue > 0 ? plural(s.checklistDue, 'job') : 'none');
  const noQty = s.buyers.reduce((n, b) => n + b.noQtyItems, 0);
  if (noQty > 0) add('mid', 'Checklist incomplete', `${plural(noQty, 'item')} without order quantity`);
  if (s.qcFail > 0) add('due', 'Inspection fail', plural(s.qcFail, 'job'));
  if (s.noDate > 0) add('mid', 'Ship date missing', plural(s.noDate, 'job'));
  return lines;
}

/** Lines received per calendar month, by the last receive date of each line; the last `months` months. */
export function receivedByMonth(jobs: TrimsJob[], today: string, months = 12): { month: string; lines: number }[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const out = Array.from({ length: months }, (_, i) => {
    const d = new Date(y, m - (months - 1 - i), 1);
    return { month: localDay(d).slice(0, 7), lines: 0 };
  });
  const byMonth = new Map(out.map((o) => [o.month, o]));
  jobs.forEach((j) => j.items.forEach((it) => {
    const o = it.receivedQty > 0 && byMonth.get((it.lastUpdated ?? '').slice(0, 7));
    if (o) o.lines++;
  }));
  return out;
}

/** Every word must appear somewhere in the job or one of its items. */
export function matchesSearch(job: TrimsJob, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [job.jobNo, job.buyer, job.styleNo, job.itemDescription, job.merchandiser, job.sewingLine, ...job.items.flatMap((it) => [it.itemName, it.supplierName, it.rackNo])].join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/** The jobs a search finds. A word that is not about the job itself (an item, supplier or rack) keeps only the items it fits. */
export function searchJobs(jobs: TrimsJob[], query: string): TrimsJob[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return jobs.flatMap((job) => {
    const head = [job.jobNo, job.buyer, job.styleNo, job.itemDescription, job.merchandiser, job.sewingLine].join(' ').toLowerCase();
    const rest = words.filter((w) => !head.includes(w));
    if (rest.length === 0) return [job];
    const items = job.items.filter((it) => { const text = [it.itemName, it.supplierName, it.rackNo].join(' ').toLowerCase(); return rest.every((w) => text.includes(w)); });
    return items.length === 0 ? [] : [items.length === job.items.length ? job : withItems(job, items)];
  });
}

/** Marks an item that comes from abroad, or takes the mark away. */
export const setImported = (job: TrimsJob, itemId: string, imported: boolean): { job: TrimsJob; movements: Movement[] } => ({ job: { ...job, items: job.items.map((it) => (it.id === itemId ? { ...it, imported: imported || undefined } : it)) }, movements: [] });

/** A checklist from merchandising, approved by Planning, that the store has not accepted: under New Checklists. */
export const isNewChecklist = (job: TrimsJob) => job.checklistStatus !== 'ACCEPTED' && job.items.some((it) => it.checklistLineId);
/** Such a job is only a request until it is accepted, unless its goods have come in already. */
export const isRequest = (job: TrimsJob) => isNewChecklist(job) && !job.items.some((it) => it.receivedQty > 0);

export function setChecklistStatus(job: TrimsJob, status: 'ACCEPTED' | 'REVIEW_REQUESTED', today: string, note = ''): TrimsJob {
  const next: TrimsJob = status === 'ACCEPTED'
    ? { ...job, checklistStatus: status, acceptedAt: today, acceptedBy: 'Trims Store', storeReviewNote: undefined, reviewRequestedAt: undefined }
    : { ...job, checklistStatus: status, storeReviewNote: note, reviewRequestedAt: today, acceptedAt: undefined, acceptedBy: undefined };
  return { ...next, presentStatus: computeJobStatus(next) };
}

// ---------------------------------------------------------------------------
// Filters shared by every screen and the TV
// ---------------------------------------------------------------------------

/** `item` is a goods name in lower case, or a type as "type:LABEL". An empty string means all. */
export interface StoreFilter { month: string; week: string; merchandiser: string; item: string; buyer: string }
export const NO_FILTER: StoreFilter = { month: '', week: '', merchandiser: '', item: '', buyer: '' };
export const NO_DATE = 'No ship date';
const NO_PERSON = 'Not given';

/** First day of the shipment week, counted as in the T&A report. */
export const shipWeek = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? weekOf(day) : NO_DATE);
/** 2026-12, or the same name as an order without a week */
export const shipMonth = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? monthOf(day) : NO_DATE);
export const monthLabel = (month: string): string => (month === NO_DATE ? month : monthText(month));
/** "W49 (29-Nov to 05-Dec)" */
export const weekLabel = (week: string): string => (week === NO_DATE ? week : weekText(week));

export const merchandiserOf = (job: TrimsJob) => personName(job.merchandiser) || NO_PERSON;
const goodsName = (it: TrimsItem) => (it.baseName ?? it.itemName).trim().replace(/\s+/g, ' ');
const isItem = (it: TrimsItem, wanted: string) => (wanted.startsWith('type:') ? it.category === wanted.slice(5) : goodsName(it).toLowerCase() === wanted);

/** The jobs a filter leaves. With an item chosen a job keeps only those goods, so every figure is about them. */
export function filterJobs(jobs: TrimsJob[], f: StoreFilter): TrimsJob[] {
  const kept = jobs.filter((j) => (!f.buyer || j.buyer === f.buyer) && (!f.merchandiser || merchandiserOf(j) === f.merchandiser) && (!f.month || shipMonth(j.shipmentDate) === f.month) && (!f.week || shipWeek(j.shipmentDate) === f.week));
  if (!f.item) return kept;
  return kept.flatMap((j) => {
    const items = j.items.filter((it) => isItem(it, f.item));
    return items.length === 0 ? [] : [items.length === j.items.length ? j : withItems(j, items)];
  });
}

export interface FilterOptions { months: string[]; weeks: string[]; merchandisers: string[]; buyers: string[]; types: { type: string; items: { key: string; name: string }[] }[] }

/** What each filter can still be set to, given the others; the present choice always stays in its list. */
export function filterOptions(jobs: TrimsJob[], f: StoreFilter): FilterOptions {
  const list = (key: 'month' | 'week' | 'merchandiser' | 'buyer', of: (j: TrimsJob) => string) => [...new Set([...filterJobs(jobs, { ...f, [key]: '' }).map(of), f[key]])].filter(Boolean).sort();
  const types = new Map<string, Map<string, string>>();
  for (const j of filterJobs(jobs, { ...f, item: '' })) for (const it of j.items) {
    const names = types.get(it.category) ?? new Map<string, string>();
    const name = goodsName(it);
    if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    types.set(it.category, names);
  }
  return {
    months: list('month', (j) => shipMonth(j.shipmentDate)),
    weeks: list('week', (j) => shipWeek(j.shipmentDate)), merchandisers: list('merchandiser', merchandiserOf), buyers: list('buyer', (j) => j.buyer),
    types: [...types].sort(([a], [b]) => a.localeCompare(b)).map(([type, names]) => ({ type, items: [...names].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name)) })),
  };
}

/** Tells which gate passes and movements belong to the jobs and goods on the screen. */
export function shownLines(jobs: TrimsJob[], byItem: boolean) {
  const items = new Map(jobs.map((j) => [jobKey(j), new Set(j.items.map((it) => it.id))]));
  return (line: { jobNo: string; buyer: string }, itemIds: (string | undefined)[]): boolean => {
    const ids = items.get(jobKey(line));
    return ids !== undefined && (!byItem || itemIds.some((id) => id !== undefined && ids.has(id)));
  };
}
