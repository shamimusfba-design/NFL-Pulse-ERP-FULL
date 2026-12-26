/** All jobs, from the order to the shipment: the figures of the Job 360 list and board. */
import { displayJobNo } from './display';
import { group } from './ie';
import { Filterable, filterQuality, QualityFilter, Tone, weekOf } from './quality';
import { sum } from './yarn';

export type JobRow = { id: string; jobNo: string; buyer: string; merchandiser?: string | null; factory?: string | null; line?: string | null; styleNo: string; item: string | null; orderQty: number; ccd: string | null; daysLeft: number | null; stage: string; now: string[]; fabricRequired: number; fabricDelivered: number; fabricPct: number | null; CUT: number; INPUT: number; SEW: number; FINISH: number; PACK: number; SHIP: number; reject: number };
export const STAGE_NAME: Record<string, string> = { NOT_STARTED: 'Not started', DYEING: 'Dyeing', FABRIC_READY: 'Fabric ready', CUTTING: 'Cutting', SEWING: 'Sewing', FINISHING: 'Finishing', PACKING: 'Packing', PART_SHIPPED: 'Part shipped', SHIPPED: 'Shipped' };
export const STAGES = Object.values(STAGE_NAME);
export const stageName = (r: JobRow) => STAGE_NAME[r.stage] || r.stage;
export const isOpen = (r: JobRow) => r.stage !== 'SHIPPED';
export const toShip = (r: JobRow) => (isOpen(r) ? Math.max(0, r.orderQty - r.SHIP) : 0);

export type When = 'late' | '14' | '30' | 'later' | 'none' | 'shipped';
export const WHEN: Record<When, string> = { late: 'Ship date passed', '14': 'Ships in 14 days', '30': 'Ships in 30 days', later: 'Ships later', none: 'No ship date', shipped: 'Shipped' };
export const WHENS = Object.keys(WHEN) as When[];
export function isWhen(r: JobRow, w: When): boolean {
  if (!isOpen(r)) return w === 'shipped';
  const d = r.daysLeft;
  if (d === null) return w === 'none';
  return w === 'late' ? d < 0 : w === '14' ? d >= 0 && d <= 14 : w === '30' ? d >= 0 && d <= 30 : w === 'later' && d > 30;
}
export const jobTone = (r: JobRow): Tone => (!isOpen(r) ? 'done' : r.daysLeft === null ? '' : r.daysLeft < 0 ? 'due' : r.daysLeft <= 14 ? 'mid' : '');

/** In this list the "line" of the shared filter is the stage. */
const rowOf = (r: JobRow): Filterable & { row: JobRow } => ({ jobNo: r.jobNo, buyer: r.buyer, styleNo: r.styleNo, ccd: r.ccd, factory: r.factory, merchandiser: r.merchandiser || null, lineId: stageName(r), lineName: stageName(r), color: [displayJobNo(r.jobNo, r.buyer), r.item, r.line].filter(Boolean).join(' '), row: r });
export const jobPool = (rows: JobRow[]): Filterable[] => rows.map(rowOf);
export const cutJobs = (rows: JobRow[], f: QualityFilter) => filterQuality(rows.map(rowOf), f).map((x) => x.row);
export const byShip = (a: JobRow, b: JobRow) => Number(!isOpen(a)) - Number(!isOpen(b)) || (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo);

export type Tile = { name: string; jobs: number; left: number; late: number };
const tile = (name: string, l: JobRow[]): Tile => ({ name, jobs: l.length, left: sum(l, toShip), late: l.filter((r) => isWhen(r, 'late')).length });
export const stageTiles = (rows: JobRow[]) => { const by = group(rows.filter(isOpen), stageName); return [...by.keys()].sort((a, b) => STAGES.indexOf(a) - STAGES.indexOf(b)).map((k) => tile(k, by.get(k)!)); };
export const buyerTiles = (rows: JobRow[]) => [...group(rows.filter(isOpen), (r) => r.buyer)].map(([k, l]) => tile(k, l)).sort((a, b) => b.left - a.left);
/** Shipment weeks from this one on. */
export const weekTiles = (rows: JobRow[], today: string) => [...group(rows.filter((r) => isOpen(r) && r.ccd && r.ccd >= weekOf(today)), (r) => weekOf(r.ccd))].map(([k, l]) => tile(k, l)).sort((a, b) => a.name.localeCompare(b.name));
