/** Figures of the merchandising screens, worked out from the job list. */
import { group } from './ie';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { sum } from './yarn';
import { LIMIT } from './limits';
import type { Now } from './job-status';

export type MerchRow = Now & {
  /** good pieces of every process */ made: Partial<Record<string, number>>;
  /** has T&A dates */ ta?: boolean;
  /** a price is entered; `fob` itself is empty for who may not see prices */ hasFob?: boolean;
  styleId: string; jobNo: string; buyer: string; styleNo: string; image?: string | null; item: string | null; itemDescription: string | null; qty: number; merchandiserId?: string | null; merchandiser: string | null; mine: boolean; colors: number; sized: number; pos: string[]; shipped: number; enteredOn: string | null; orderDate?: string | null; stage: string; labDip: string; checklist: string;
  trims: { ordered: string; inHouse: string; orderedLines: number; lines: number; imported?: number } | null; trimsStore: { status: string; items: number; inHouse: number; received: boolean } | null; shipDate: string | null; fob: number | null; orderValue: number | null; printEmbType: string | null; packingList: string | null; /** front or back picture that is still missing */ picture?: string | null;
};
export const STAGES = ['Order review', 'CAD / IE work', 'Fabric sheet + TNA', 'With Planning', 'PP sample', 'File handover due', 'Pre-production', 'Size set', 'Thread consumption', 'PP meeting', 'In production', 'Shipped'];
export const STAGE_SHORT: Record<string, string> = { 'Order review': 'Review', 'CAD / IE work': 'CAD / IE', 'Fabric sheet + TNA': 'Fabric sheet', 'With Planning': 'Planning', 'File handover due': 'Handover', 'Pre-production': 'Pre-prod.', 'Thread consumption': 'Thread', 'In production': 'Production' };
export const MADE = 'In production';
const DAY = 864e5;
export const daysTo = (d: string | null, today: string) => (d ? Math.round((Date.parse(d) - Date.parse(today)) / DAY) : null);

/** The store's own entry counts too, for jobs that have no list from merchandising yet. */
const inStore = (s: NonNullable<MerchRow['trimsStore']>) => (s.items > 0 && s.inHouse === s.items ? 'ALL_RECEIVED' : s.received ? 'PARTLY_RECEIVED' : 'NOT_RECEIVED');
export const trimsOf = (r: MerchRow) => (r.checklist === 'SUBMITTED' ? 'WITH_PLANNING' : r.checklist === 'RETURNED' || r.trimsStore?.status === 'REVIEW_REQUESTED' ? 'SENT_BACK' : r.checklist !== 'READY' && r.trimsStore ? inStore(r.trimsStore) : !r.trims ? 'NONE' : r.checklist !== 'READY' ? 'DRAFT' : r.trims.inHouse !== 'NOT_RECEIVED' ? r.trims.inHouse : r.trims.ordered === 'NOT_STARTED' ? 'TO_ORDER' : r.trims.ordered);

export const isShipped = (r: MerchRow) => r.shipped > 0 && r.shipped >= (r.qty * LIMIT.doneShare) / 100;
export const isPassed = (r: MerchRow, today: string) => !isShipped(r) && !!r.shipDate && r.shipDate < today;
/** Jobs that still have their shipment in front of them. Work lists count these only, so a job of last year does not hide them. */
export const isComing = (r: MerchRow, today: string) => !isShipped(r) && !isPassed(r, today);
export type Need = 'passed' | 'near' | 'dip' | 'trims' | 'size' | 'fob' | 'mr';
export const NEED: Record<Need, string> = { passed: 'Ship date passed', get near() { return `${LIMIT.nearDays} days or less, not in production`; }, dip: 'Lab dip to approve', trims: 'Trims to order', size: 'Colour and size missing', fob: 'FOB missing', mr: 'No merchandiser' };
export const NEEDS = Object.keys(NEED) as Need[];
export function needs(r: MerchRow, need: Need, today: string): boolean {
  if (need === 'passed') return isPassed(r, today);
  if (!isComing(r, today)) return false;
  if (need === 'near') return r.stage !== MADE && (daysTo(r.shipDate, today) ?? 999) <= LIMIT.nearDays;
  if (need === 'dip') return r.stage !== MADE && r.colors > 0 && r.labDip !== 'ALL_APPROVED';
  if (need === 'trims') return r.stage !== MADE && ['NONE', 'DRAFT', 'SENT_BACK', 'TO_ORDER', 'ORDERING'].includes(trimsOf(r));
  if (need === 'size') return r.sized !== r.qty;
  return need === 'fob' ? !(r.hasFob ?? r.fob !== null) : !r.merchandiser;
}
/** In these lists the "line" of the shared filter is the stage. */
const rowOf = (r: MerchRow): Filterable & { row: MerchRow } => ({ jobNo: r.jobNo, buyer: r.buyer, styleNo: r.styleNo, ccd: r.shipDate, merchandiser: r.merchandiser, lineId: r.stage, lineName: r.stage, color: [r.itemDescription || r.item, ...r.pos].filter(Boolean).join(' '), row: r });
export const merchPool = (rows: MerchRow[]): Filterable[] => rows.map(rowOf);
export const cutJobs = (rows: MerchRow[], f: QualityFilter) => filterQuality(rows.map(rowOf), f).map((x) => x.row);
export const byShip = (a: MerchRow, b: MerchRow) => (a.shipDate || '9').localeCompare(b.shipDate || '9');

export const jobTone = (r: MerchRow, today: string): Tone => (isShipped(r) || (r.stage === MADE && isComing(r, today)) ? 'done' : isPassed(r, today) || needs(r, 'near', today) ? 'due' : 'mid');
export const valueOf = (rows: MerchRow[]) => sum(rows, (r) => r.orderValue || 0);
/** Average price of the pieces that have one. */
export const avgFob = (rows: MerchRow[]) => { const p = rows.filter((r) => r.orderValue !== null), q = sum(p, (r) => r.qty); return q ? valueOf(p) / q : null; };

export type Tile = { name: string; jobs: number; qty: number; value: number; near: number };
const tile = (name: string, l: MerchRow[], today: string): Tile => ({ name, jobs: l.length, qty: sum(l, (r) => r.qty), value: valueOf(l), near: l.filter((r) => needs(r, 'near', today)).length });
export const stageTiles = (rows: MerchRow[], today: string) => { const by = group(rows, (r) => r.stage); return STAGES.filter((s) => by.has(s)).map((s) => tile(s, by.get(s)!, today)); };
export const buyerTiles = (rows: MerchRow[], today: string) => [...group(rows, (r) => r.buyer)].map(([k, l]) => tile(k, l, today)).sort((a, b) => b.qty - a.qty);

export type By = 'month' | 'buyer' | 'merch' | 'stage';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}` : 'No date');
export type Report = Tile & { id: string; avg: number | null; shipped: number; left: number; passed: number; sizeless: number };
export function merchReport(rows: MerchRow[], by: By, today: string): Report[] {
  const key = (r: MerchRow) => (by === 'month' ? r.shipDate?.slice(0, 7) || 'none' : by === 'buyer' ? r.buyer : by === 'stage' ? r.stage : r.merchandiser || 'No merchandiser');
  const out = [...group(rows, key)].map(([id, l]) => ({ ...tile(by === 'month' ? monthName(id) : id, l, today), id, avg: avgFob(l), shipped: sum(l, (r) => r.shipped), left: sum(l, (r) => (isShipped(r) ? 0 : Math.max(0, r.qty - r.shipped))), passed: l.filter((r) => isPassed(r, today)).length, sizeless: l.filter((r) => r.sized !== r.qty).length }));
  return out.sort((a, b) => (by === 'month' ? a.id.localeCompare(b.id) : by === 'stage' ? STAGES.indexOf(a.id) - STAGES.indexOf(b.id) : b.qty - a.qty));
}
