/** Figures of the sample room screens, worked out from the schedule lines and the styles. */
import type { SampleRow } from '../components/sample/sample';
import type { ScheduleRow } from '../components/sample/schedule';
import { group } from './ie';
import { daysTo } from './merch';
import { Filterable, filterQuality, QualityFilter, Tone, weekOf } from './quality';
import { sum } from './yarn';

export const SOON_DAYS = 7;
/** Practical capacity of the sample room, from the agreed rules. */
export const STYLES_A_MONTH = 800;
export const STAGE_ORDER = ['Pattern due', 'Fabric due', 'Trims due', 'Comments due', 'Fabric ok', 'Need cut', 'Ready for sewing', 'Print / Emb out', 'Sewing running', 'Sewing ok', 'Revised'];
const WAITING = ['Pattern due', 'Fabric due', 'Trims due', 'Comments due'];
export const isOpen = (r: ScheduleRow) => r.delivery === 'LATE' || r.delivery === 'PENDING' || r.delivery === 'PARTLY';
export const isLive = (r: ScheduleRow) => r.delivery !== 'CANCELLED';
export const leftOf = (r: ScheduleRow) => (isOpen(r) ? Math.max(0, r.qty - r.deliveredQty) : 0);
/** Sewn pieces that are still in the sample room. */
export const readyOf = (r: ScheduleRow) => (isOpen(r) ? Math.max(0, r.sewnQty - r.deliveredQty) : 0);

export type Need = 'late' | 'soon' | 'wait' | 'ready' | 'nodate';
export const NEED: Record<Need, string> = { late: 'Late', soon: `Due in ${SOON_DAYS} days`, wait: 'Waiting for fabric, trims, pattern or comments', ready: 'Sewn, not delivered', nodate: 'No due date' };
export const NEEDS = Object.keys(NEED) as Need[];
export function needs(r: ScheduleRow, need: Need, today: string): boolean {
  if (!isOpen(r)) return false;
  if (need === 'late') return r.delivery === 'LATE';
  if (need === 'soon') { const d = daysTo(r.dueOn, today); return d !== null && d >= 0 && d <= SOON_DAYS; }
  return need === 'wait' ? WAITING.includes(r.stage) : need === 'ready' ? readyOf(r) > 0 : !r.dueOn;
}
export const lineTone = (r: ScheduleRow, today: string): Tone => (!isLive(r) ? '' : !isOpen(r) ? 'done' : r.delivery === 'LATE' ? 'due' : needs(r, 'soon', today) ? 'mid' : '');

/** In these lists the week is the due week and the "line" of the shared filter is the stage. */
const rowOf = (r: ScheduleRow): Filterable & { row: ScheduleRow } => ({ jobNo: r.styleNo, styleNo: r.types.join(' '), buyer: r.buyer, ccd: r.dueOn, merchandiser: r.merchandiser, lineId: r.stage, lineName: r.stage, color: `${r.color} ${r.brand || ''}`, row: r });
export const linePool = (rows: ScheduleRow[]): Filterable[] => rows.map(rowOf);
export const cutLines = (rows: ScheduleRow[], f: QualityFilter) => filterQuality(rows.map(rowOf), f).map((x) => x.row);
const styleOf = (r: SampleRow): Filterable & { row: SampleRow } => ({ jobNo: r.styleNo, styleNo: r.jobNo || '', buyer: r.buyer, ccd: r.dueDate, merchandiser: r.merchandiser, color: `${r.styleName || ''} ${r.season || ''} ${r.subBrand || ''}`, row: r });
export const stylePool = (rows: SampleRow[]): Filterable[] => rows.map(styleOf);
export const cutStyles = (rows: SampleRow[], f: QualityFilter) => filterQuality(rows.map(styleOf), { ...f, line: '' }).map((x) => x.row);

/** Styles that wait for a step outside the sample room: the design, the dates, the buyer. */
export function waiting(r: SampleRow): string | null {
  if (r.stage === 'DESIGN') return 'Design to make';
  if (r.state === 'PLANNING') return 'Dates to give';
  if (r.state === 'RETURNED') return 'Order returned';
  return r.state === 'WITH_BUYER' || r.stage === 'DECISION' ? 'With buyer' : null;
}

export const byDue = (a: ScheduleRow, b: ScheduleRow) => (a.dueOn || '9').localeCompare(b.dueOn || '9') || a.styleNo.localeCompare(b.styleNo);
export const stylesOf = (rows: ScheduleRow[]) => new Set(rows.map((r) => `${r.buyer}|${r.styleNo}`)).size;
/** Of the delivered samples that had a due date, the share delivered by that day. */
export function onTime(rows: ScheduleRow[]): number | null {
  const l = rows.filter((r) => r.deliveredQty >= r.qty && r.deliveredOn && r.dueOn);
  return l.length ? Math.round((l.filter((r) => r.deliveredOn! <= r.dueOn!).length / l.length) * 1000) / 10 : null;
}
/** Days from the order sheet to the delivery, on average. */
export function daysToMake(rows: ScheduleRow[]): number | null {
  const l = rows.filter((r) => r.deliveredQty >= r.qty && r.deliveredOn && r.receivedOn && r.deliveredOn >= r.receivedOn);
  return l.length ? Math.round((sum(l, (r) => daysTo(r.deliveredOn, r.receivedOn!)!) / l.length) * 10) / 10 : null;
}

export type Tile = { name: string; lines: number; styles: number; left: number; late: number };
const tile = (name: string, l: ScheduleRow[]): Tile => ({ name, lines: l.length, styles: stylesOf(l), left: sum(l, leftOf), late: l.filter((r) => r.delivery === 'LATE').length });
export const stageTiles = (rows: ScheduleRow[]) => { const by = group(rows.filter(isOpen), (r) => r.stage); return STAGE_ORDER.filter((s) => by.has(s)).map((s) => tile(s, by.get(s)!)); };
export const buyerTiles = (rows: ScheduleRow[]) => [...group(rows.filter(isOpen), (r) => r.buyer)].map(([k, l]) => tile(k, l)).sort((a, b) => b.late - a.late || b.left - a.left);

export type By = 'week' | 'buyer' | 'merch' | 'type' | 'stage' | 'reason';
export type Report = Tile & { id: string; qty: number; sewn: number; delivered: number; onTime: number | null; days: number | null };
export function sampleReport(rows: ScheduleRow[], by: By): Report[] {
  const live = rows.filter(isLive).filter((r) => by !== 'reason' || r.delayReason), key = (r: ScheduleRow) => (by === 'week' ? weekOf(r.dueOn) : by === 'buyer' ? r.buyer : by === 'merch' ? r.merchandiser || 'No merchandiser' : by === 'type' ? r.types.join(' + ') : by === 'stage' ? r.stage : r.delayReason!);
  const at = (s: string) => { const i = STAGE_ORDER.indexOf(s); return i < 0 ? 99 : i; };
  return [...group(live, key)].map(([id, l]) => ({ ...tile(id, l), id, qty: sum(l, (r) => r.qty), sewn: sum(l, (r) => r.sewnQty), delivered: sum(l, (r) => r.deliveredQty), onTime: onTime(l), days: daysToMake(l) }))
    .sort((a, b) => (by === 'week' ? a.id.localeCompare(b.id) : by === 'stage' ? at(a.id) - at(b.id) : b.lines - a.lines));
}
