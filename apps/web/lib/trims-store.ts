// Trims & Accessories Store rules, kept free of React so they can be tested on their own.
import { masterRackData, doesBuyerMatchRack, getRackSide, getRackZone, inferCategoryFromShelfItems } from '../data/trims-master-racks';
import {
  classifyTrimsCategory,
  roundQty,
  type ParsedTrimsChecklistRecord,
  type ParsedTrimsItem,
  type PresentJobStatus,
  type QualityStatus,
  type TrimsCategory,
} from './trims-workbook-parser';

export type TrimsItem = ParsedTrimsItem;
export type TrimsJob = ParsedTrimsChecklistRecord;

export interface StoreShelf {
  shelfNo: number;
  assignedCategory: TrimsCategory;
  plannedItems: string[];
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
  lines: { itemName: string; qty: number; unit: string; location: string }[];
}

export const EMPTY_SHELF: ShelfContent = { stored: [], due: [] };

/** Local calendar day as YYYY-MM-DD (toISOString would give the previous day before 6 AM in Dhaka). */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function inStockQty(it: TrimsItem): number {
  return roundQty(Math.max(0, (it.receivedQty || 0) - (it.deliveredQty || 0)));
}

export function itemLocation(it: TrimsItem): string {
  return it.rackNo && it.shelfNo ? `${it.rackNo} | ${it.shelfNo}` : 'Not assigned';
}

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
  return masterRackData.map((def) => ({
    rackId: def.rack_id,
    side: getRackSide(def.rack_id),
    dedicatedBuyer: def.buyer,
    zone: getRackZone(def.rack_id),
    shelves: Object.entries(def.shelves)
      .map(([no, plannedItems]) => ({
        shelfNo: parseInt(no, 10),
        assignedCategory: inferCategoryFromShelfItems(plannedItems) as TrimsCategory,
        plannedItems,
      }))
      .sort((a, b) => a.shelfNo - b.shelfNo),
  }));
}

/**
 * The shelf labels an item may be kept under, best first. Each inner list is one step: every shelf carrying any
 * label of that step is equally good. Cartons, hangers and similar bulky goods have no shelf in the store layout.
 */
export function shelfLabelsFor(itemName: string): string[][] {
  const s = itemName.toLowerCase().replace(/\s+/g, ' ');
  const labels = ['main label', 'care label', 'size label'];
  const stickers = ['sticker', 'price sticker', 'size sticker', 'numbering sticker'];
  if (/gum tape/.test(s)) return [['gum tape']];
  if (/carton sticker/.test(s)) return [stickers, ['hang tag']];
  if (/carton|\bctn\b|shipping mark/.test(s)) return [];
  if (/\bpoly\b|poly ?bag|\bbag\b/.test(s)) return [['poly bag']];
  if (/lurex.*thread/.test(s)) return [['lurex thread'], ['sewing thread', 'thread']];
  if (/thread|sp[uo][mn]\b/.test(s)) return [['sewing thread', 'thread']];
  if (/tube.*(draw ?string|draw ?cord)/.test(s)) return [['tube drawstring'], ['drawstring']];
  if (/draw ?string|draw ?cord/.test(s)) return [['drawstring', 'tube drawstring']];
  if (/ela?sa?tic|mobilon/.test(s)) return [['elastic']];
  if (/zip/.test(s)) return [['zipper']];
  if (/hanger loop/.test(s)) return [['h-tape', 'back neck tape'], ['elastic']];
  if (/hanger/.test(s)) return [];
  if (/snap button/.test(s)) return [['snap button'], ['button', 'plastic button']];
  if (/button/.test(s)) return [['button', 'plastic button'], ['snap button']];
  if (/eyelet/.test(s)) return [['eyelet']];
  if (/rfid/.test(s)) return [['rfid label'], labels];
  if (/heat (seal|transfer)|\bhtl\b/.test(s)) return [['heat seal label', 'htl label'], labels];
  if (/ma(in|ne)\b.*label|badge label/.test(s)) return [['main label'], ['size label', 'care label']];
  if (/size label/.test(s)) return [['size label'], ['main label', 'care label']];
  if (/label/.test(s)) return [['care label'], ['main label', 'size label']];
  if (/tag ?pin/.test(s) && !/tag with/.test(s)) return [['tag pin'], ['hang tag']];
  if (/security\s+tag/.test(s)) return [['security tag'], ['hang tag']];
  if (/price ticket/.test(s)) return [['price ticket'], stickers, ['hang tag']];
  if (/sticker/.test(s) && !/tag/.test(s)) return [stickers, ['hang tag']];
  if (/\btag\b|hangtag|oeko|gots/.test(s)) return [['hang tag']];
  if (/string/.test(s)) return [['string'], ['hang tag']];
  if (/lace/.test(s)) return [['lace']];
  if (/neck tape|herringbone|h-tape|twill|\btape\b/.test(s)) return [['h-tape', 'back neck tape'], ['drawstring', 'elastic']];
  if (/me?a?sh/.test(s)) return [['mesh fabric', 'mesh'], ['fabric']];
  if (/fabric|\brib\b/.test(s)) return [['fabric'], ['mesh fabric']];
  if (/tissue/.test(s)) return [['tissue']];
  if (/pearl/.test(s)) return [['pearl']];
  if (/back ?board/.test(s)) return [['back board']];
  if (/clip/.test(s)) return [['plastic clip']];
  return [];
}

/**
 * Puts every item without a valid place on a shelf that is planned for its buyer and item type.
 * - A place chosen by a person (or given in the workbook) is never changed.
 * - An automatic place is kept while the layout still allows it.
 * - Lines of one job that share a shelf label stay together, and new groups go to the emptiest matching shelf.
 * Items the layout has no shelf for keep an empty location and are listed as "Not assigned".
 */
export function allocateJobs(jobs: TrimsJob[], racks: StoreRack[]): TrimsJob[] {
  const load = new Map<string, number>();
  const rackLoad = new Map<string, number>();
  const groupPlace = new Map<string, { rackNo: string; shelfNo: string }>();
  const buyerRacks = new Map<string, StoreRack[]>();

  const racksFor = (buyer: string): StoreRack[] => {
    let list = buyerRacks.get(buyer);
    if (!list) {
      list = racks.filter((r) => doesBuyerMatchRack(buyer, r.dedicatedBuyer));
      buyerRacks.set(buyer, list);
    }
    return list;
  };

  /** Best step of the item's labels that this buyer's racks can offer. */
  const options = (buyer: string, itemName: string): { label: string; shelves: { rackNo: string; shelfNo: number }[] } | null => {
    for (const step of shelfLabelsFor(itemName)) {
      const pool = step.includes('gum tape') ? racks.filter((r) => r.dedicatedBuyer === 'Gum Tape') : racksFor(buyer);
      const shelves = pool.flatMap((r) =>
        r.shelves
          .filter((s) => s.plannedItems.some((p) => step.includes(p.trim().toLowerCase())))
          .map((s) => ({ rackNo: r.rackId, shelfNo: s.shelfNo }))
      );
      if (shelves.length > 0) return { label: step[0], shelves };
    }
    return null;
  };

  const cache = new Map<string, ReturnType<typeof options>>();
  const cachedOptions = (buyer: string, itemName: string) => {
    const key = `${buyer}|${itemName}`;
    if (!cache.has(key)) cache.set(key, options(buyer, itemName));
    return cache.get(key)!;
  };

  const occupy = (group: string, rackNo: string, shelfNo: string) => {
    if (groupPlace.has(group)) return;
    groupPlace.set(group, { rackNo, shelfNo });
    const key = shelfKey(rackNo, shelfNo);
    load.set(key, (load.get(key) || 0) + 1);
    rackLoad.set(rackNo, (rackLoad.get(rackNo) || 0) + 1);
  };

  const isKept = (job: TrimsJob, it: TrimsItem): boolean => {
    if (!it.rackNo || !it.shelfNo) return false;
    if (it.locationConfirmed) return true;
    const opt = cachedOptions(job.buyer, it.itemName);
    const no = shelfNumber(it.shelfNo);
    return Boolean(opt?.shelves.some((s) => s.rackNo === it.rackNo && s.shelfNo === no));
  };

  const groupOf = (job: TrimsJob, it: TrimsItem) =>
    `${job.id}|${cachedOptions(job.buyer, it.itemName)?.label ?? it.itemName}`;

  jobs.forEach((job) => job.items.forEach((it) => { if (isKept(job, it)) occupy(groupOf(job, it), it.rackNo, it.shelfNo); }));

  return jobs.map((job) => ({
    ...job,
    items: job.items.map((it) => {
      if (isKept(job, it)) return it;
      const opt = cachedOptions(job.buyer, it.itemName);
      if (!opt) return { ...it, rackNo: '', shelfNo: '' };
      const group = groupOf(job, it);
      if (!groupPlace.has(group)) {
        const cost = (s: { rackNo: string; shelfNo: number }) =>
          (load.get(shelfKey(s.rackNo, s.shelfNo)) || 0) * 1000 + (rackLoad.get(s.rackNo) || 0);
        const best = opt.shelves.reduce((a, b) => (cost(b) < cost(a) ? b : a));
        occupy(group, best.rackNo, `S-${String(best.shelfNo).padStart(2, '0')}`);
      }
      return { ...it, ...groupPlace.get(group)! };
    }),
  }));
}

/** What sits on each shelf right now, keyed by shelfKey(). */
export function buildShelfContents(jobs: TrimsJob[]): Map<string, ShelfContent> {
  const map = new Map<string, ShelfContent>();
  for (const job of jobs) {
    for (const item of job.items) {
      if (!item.rackNo || !item.shelfNo) continue;
      const inStock = inStockQty(item);
      const isDue = item.receivedQty <= 0;
      if (inStock <= 0 && !isDue) continue; // fully issued to the floor
      const key = shelfKey(item.rackNo, item.shelfNo);
      let content = map.get(key);
      if (!content) map.set(key, (content = { stored: [], due: [] }));
      (inStock > 0 ? content.stored : content.due).push({ jobId: job.id, jobNo: job.jobNo, buyer: job.buyer, item, inStock });
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Receive, issue, reuse
// ---------------------------------------------------------------------------

export interface ReceiveEntry {
  receiveQty: number;
  qualityStatus: QualityStatus;
  rackNo: string;
  shelfNo: string;
}

export function applyReceive(job: TrimsJob, entries: Record<string, ReceiveEntry>, day: string): { job: TrimsJob; receivedLines: number; failed: string[] } {
  let receivedLines = 0;
  const failed: string[] = [];
  const items = job.items.map((it) => {
    const e = entries[it.id];
    if (!e) return it;
    const added = Math.max(0, Number(e.receiveQty) || 0);
    const moved = e.rackNo !== it.rackNo || e.shelfNo !== it.shelfNo;
    if (added === 0 && !moved && e.qualityStatus === it.qualityStatus) return it;
    if (added > 0) receivedLines++;
    if (e.qualityStatus === 'FAIL') failed.push(it.itemName);
    const receivedQty = roundQty(it.receivedQty + added);
    const placed = Boolean(e.rackNo && e.shelfNo);
    return {
      ...it,
      receivedQty,
      balanceQty: roundQty(Math.max(0, it.totalOrderQty - receivedQty)),
      deliveryBalance: roundQty(Math.max(0, receivedQty - it.deliveredQty)),
      qualityStatus: e.qualityStatus,
      rackNo: placed ? e.rackNo : '',
      shelfNo: placed ? e.shelfNo : '',
      locationConfirmed: placed && (added > 0 || moved) ? true : placed ? it.locationConfirmed : false,
      lastUpdated: added > 0 ? day : it.lastUpdated,
    };
  });
  const next = { ...job, items };
  return { job: { ...next, presentStatus: computeJobStatus(next) }, receivedLines, failed };
}

/** Quantity that may leave the store: failed goods stay until they pass inspection. */
export function issuableQty(it: TrimsItem): number {
  return it.qualityStatus === 'FAIL' ? 0 : inStockQty(it);
}

export function applyDelivery(job: TrimsJob, qtys: Record<string, number>): { job: TrimsJob; lines: GatePass['lines'] } {
  const lines: GatePass['lines'] = [];
  const items = job.items.map((it) => {
    const qty = roundQty(Math.min(issuableQty(it), Math.max(0, Number(qtys[it.id]) || 0)));
    if (qty <= 0) return it;
    lines.push({ itemName: it.itemName, qty, unit: it.unit, location: itemLocation(it) });
    const deliveredQty = roundQty(it.deliveredQty + qty);
    return { ...it, deliveredQty, deliveryBalance: roundQty(Math.max(0, it.receivedQty - deliveredQty)) };
  });
  const next = { ...job, items };
  return { job: { ...next, presentStatus: computeJobStatus(next) }, lines };
}

export interface SurplusLine {
  id: string;
  jobId: string;
  originJobNo: string;
  buyer: string;
  item: TrimsItem;
  availableQty: number;
}

/** Passed goods received above the order quantity and still in the store. */
export function surplusLines(jobs: TrimsJob[]): SurplusLine[] {
  return jobs.flatMap((job) =>
    job.items.flatMap((item) => {
      if (item.qualityStatus !== 'PASS' || item.totalOrderQty <= 0) return [];
      const availableQty = roundQty(Math.min(item.receivedQty - item.totalOrderQty, inStockQty(item)));
      return availableQty > 0
        ? [{ id: `${job.id}|${item.id}`, jobId: job.id, originJobNo: job.jobNo, buyer: job.buyer, item, availableQty }]
        : [];
    })
  );
}

/** Moves surplus from one job to another; the goods stay on the same shelf. */
export function moveSurplus(jobs: TrimsJob[], line: SurplusLine, targetJobId: string, qty: number, day: string): TrimsJob[] {
  const refresh = (job: TrimsJob, items: TrimsItem[]): TrimsJob => {
    const next = { ...job, items };
    return { ...next, presentStatus: computeJobStatus(next) };
  };
  return jobs.map((job) => {
    if (job.id === line.jobId) {
      return refresh(job, job.items.map((it) => {
        if (it.id !== line.item.id) return it;
        const receivedQty = roundQty(it.receivedQty - qty);
        return { ...it, receivedQty, deliveryBalance: roundQty(Math.max(0, receivedQty - it.deliveredQty)) };
      }));
    }
    if (job.id === targetJobId) {
      return refresh(job, [
        ...job.items,
        {
          ...line.item,
          id: `T-REUSE-${line.item.id}-${job.items.length + 1}`,
          requiredQty: 0,
          totalOrderQty: 0,
          receivedQty: qty,
          balanceQty: 0,
          deliveredQty: 0,
          deliveryBalance: qty,
          locationConfirmed: true,
          failRemarks: `Reused from Job ${line.originJobNo}`,
          lastUpdated: day,
        },
      ]);
    }
    return job;
  });
}

// ---------------------------------------------------------------------------
// Workbook import and saved browser data
// ---------------------------------------------------------------------------

const jobKey = (j: TrimsJob) => `${j.buyer.toUpperCase()}|${j.jobNo.toUpperCase()}`;

/** Adds a workbook to the store without losing issues, inspection results or shelf places recorded in the ERP. */
export function mergeJobs(existing: TrimsJob[], imported: TrimsJob[]): TrimsJob[] {
  const merged = new Map(existing.map((j) => [jobKey(j), j]));
  for (const inc of imported) {
    const old = merged.get(jobKey(inc));
    if (!old) {
      merged.set(jobKey(inc), inc);
      continue;
    }
    const pool = new Map<string, TrimsItem[]>();
    old.items.forEach((it) => pool.set(it.itemName, [...(pool.get(it.itemName) || []), it]));
    const items = inc.items.map((it) => {
      const prev = pool.get(it.itemName)?.shift();
      if (!prev) return it;
      const receivedQty = Math.max(it.receivedQty, prev.receivedQty);
      return {
        ...it,
        id: prev.id,
        receivedQty,
        balanceQty: roundQty(Math.max(0, it.totalOrderQty - receivedQty)),
        deliveredQty: prev.deliveredQty,
        deliveryBalance: roundQty(Math.max(0, receivedQty - prev.deliveredQty)),
        qualityStatus: prev.receivedQty > 0 ? prev.qualityStatus : it.qualityStatus,
        failRemarks: prev.qualityStatus === 'FAIL' ? prev.failRemarks : it.failRemarks,
        ...(it.locationConfirmed ? {} : { rackNo: prev.rackNo, shelfNo: prev.shelfNo, locationConfirmed: prev.locationConfirmed }),
      };
    });
    const ids = new Set(items.map((it) => it.id));
    // Lines no longer in the workbook are dropped unless the store has already worked on them.
    const kept = [...pool.values()].flat().filter((it) => it.deliveredQty > 0 || it.locationConfirmed);
    let n = items.length;
    const unique = [...items, ...kept].map((it, i) => {
      const clash = i < items.length ? items.findIndex((x) => x.id === it.id) !== i : ids.has(it.id);
      return clash ? { ...it, id: `${it.id}-${++n}` } : it;
    });
    merged.set(jobKey(inc), {
      ...inc,
      id: old.id,
      sewingLine: old.sewingLine || inc.sewingLine,
      checklistStatus: old.checklistStatus,
      acceptedAt: old.acceptedAt,
      acceptedBy: old.acceptedBy,
      storeReviewNote: old.storeReviewNote,
      reviewRequestedAt: old.reviewRequestedAt,
      items: unique,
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
          qualityStatus: it.receivedQty <= 0 && it.qualityStatus === 'PASS' ? 'PENDING' : it.qualityStatus,
          rackNo: byHand ? it.rackNo : '',
          shelfNo: byHand ? it.shelfNo : '',
          locationConfirmed: byHand,
        };
      }),
    };
    return { ...next, presentStatus: computeJobStatus(next) };
  });
}

/** Keeps buyers and shelf descriptions that were changed on the old "Customize" screen. */
export function migrateV13Racks(saved: { rackId: string; dedicatedBuyer: string; shelves: { shelfNo: number; assignedCategory: TrimsCategory; itemSummary?: string }[] }[]): StoreRack[] {
  const byId = new Map(saved.map((r) => [r.rackId, r]));
  return defaultRacks().map((rack) => {
    const old = byId.get(rack.rackId);
    if (!old) return rack;
    return {
      ...rack,
      dedicatedBuyer: old.dedicatedBuyer || rack.dedicatedBuyer,
      shelves: rack.shelves.map((s) => {
        const prev = old.shelves?.find((x) => x.shelfNo === s.shelfNo);
        const text = (prev?.itemSummary || '').split(' • Live:')[0].trim();
        if (!prev || !text) return s;
        return {
          ...s,
          assignedCategory: prev.assignedCategory,
          plannedItems: text === 'Empty / Nil' ? ['Nil'] : text.split(',').map((x) => x.trim()).filter(Boolean),
        };
      }),
    };
  });
}

// ---------------------------------------------------------------------------
// TV dashboard figures (counted in jobs, not items)
// ---------------------------------------------------------------------------

export type InHouseState = 'IN_HOUSE' | 'PARTIAL' | 'NOT_RECEIVED';
export type TnaState = 'DONE' | 'LATE' | 'DUE_7' | 'LATER' | 'NO_DATE';

/** In-house = every ordered trims line of the job has been received in full. */
export function inHouseState(job: TrimsJob): InHouseState {
  if (!job.items.some((it) => it.receivedQty > 0)) return 'NOT_RECEIVED';
  return job.items.every((it) => it.receivedQty >= it.totalOrderQty) ? 'IN_HOUSE' : 'PARTIAL';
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
