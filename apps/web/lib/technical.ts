/** Figures of the technical department: file handover, size set, PP meeting and its open points. */
import { group } from './ie';
import { daysTo } from './merch';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { sum } from './yarn';
import { LIMIT } from './limits';

export type Point = { id: string; text: string; owner: string; due: string | null; done: boolean; doneOn: string | null };
export type Found = { check: string; problem: string; foundOn: string; fixedOn: string | null };
export type TechRow = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; merchandiser: string | null; pos: string[]; printEmb: string; shipDate: string | null; stage: string; steps: Record<string, string>; /** BULK: no size set, direct to bulk */ route?: 'FULL' | 'BULK';
  fileOn: string | null; fileDue: string | null; sizeDue: string | null; ppDue: string | null; sizeOn: string | null; preWait: string[]; checks: number; checksDone: number; next: string | null; problems: { check: string; note: string; on: string | null }[]; found: Found[]; out: number;
  call: { date: string; time: string } | null; heldOn: string | null; points: Point[]; line: string | null; sewingStart: string | null; cutStart: string | null;
};
export type Measure = { point: string; tol: string; spec: Record<string, string>; got: Record<string, string> };
export const STAGES = ['PP sample', 'File handover due', 'Pre-production', 'Size set', 'Report correction', 'Thread consumption', 'PP meeting'];
export const isHeld = (r: TechRow) => !!r.heldOn;
export const openPoints = (r: TechRow) => r.points.filter((p) => !p.done);
export const latePoints = (r: TechRow, today: string) => openPoints(r).filter((p) => p.due && p.due < today);
/** The date that counts now, and what it is for. */
export function due(r: TechRow): { what: string; date: string | null } | null {
  if (isHeld(r)) return null;
  return r.steps.FILE_HANDOVER !== 'DONE' ? { what: 'File', date: r.fileDue } : r.steps.SIZE_SET !== 'DONE' ? { what: r.route === 'BULK' ? 'Report correction' : 'Size set', date: r.sizeDue } : { what: 'PP meeting', date: r.ppDue };
}
export const isLate = (r: TechRow, today: string) => { const d = due(r); return !!d?.date && d.date < today; };
export const sewSoon = (r: TechRow, today: string) => { const d = daysTo(r.sewingStart, today); return !isHeld(r) && d !== null && d <= LIMIT.sewNear; };
export type Need = 'late' | 'sew' | 'problem' | 'dept' | 'today' | 'call' | 'point' | 'pointLate';
export const NEED: Record<Need, string> = { late: 'Late', get sew() { return `Sewing in ${LIMIT.sewNear} days, no PP meeting`; }, problem: 'Size set has a problem', dept: 'File not received by all', today: 'Meeting today', call: 'Meeting to call', point: 'Open points', pointLate: 'Late points' };
export const NEEDS = Object.keys(NEED) as Need[];
export function needs(r: TechRow, n: Need, today: string): boolean {
  if (n === 'late') return isLate(r, today);
  if (n === 'sew') return sewSoon(r, today);
  if (n === 'problem') return r.problems.length > 0;
  if (n === 'dept') return r.preWait.length > 0;
  if (n === 'today') return r.call?.date === today;
  if (n === 'call') return r.steps.PP_MEETING === 'READY' && (!r.call || r.call.date < today);
  return n === 'point' ? openPoints(r).length > 0 : latePoints(r, today).length > 0;
}
export const techTone = (r: TechRow, today: string): Tone => (isHeld(r) ? (latePoints(r, today).length ? 'due' : openPoints(r).length ? 'mid' : 'done') : isLate(r, today) || sewSoon(r, today) ? 'due' : 'mid');
export const stageOf = (r: TechRow) => (isHeld(r) ? 'Meeting held' : r.stage);

/** In these lists the "line" of the shared filter is the stage. */
const rowOf = (r: TechRow): Filterable & { row: TechRow } => ({ jobNo: r.jobNo, buyer: r.buyer, styleNo: r.styleNo, ccd: r.shipDate, merchandiser: r.merchandiser, lineId: stageOf(r), lineName: stageOf(r), color: [r.item, r.line, ...r.pos].filter(Boolean).join(' '), row: r });
export const techPool = (rows: TechRow[]): Filterable[] => rows.map(rowOf);
export const cutTech = (rows: TechRow[], f: QualityFilter) => filterQuality(rows.map(rowOf), f).map((x) => x.row);
export const byDue = (a: TechRow, b: TechRow) => (due(a)?.date || '9').localeCompare(due(b)?.date || '9') || (a.shipDate || '9').localeCompare(b.shipDate || '9');

export type Tile = { name: string; jobs: number; qty: number; late: number };
const tile = (name: string, l: TechRow[], today: string): Tile => ({ name, jobs: l.length, qty: sum(l, (r) => r.qty), late: l.filter((r) => techTone(r, today) === 'due').length });
export const stageTiles = (rows: TechRow[], today: string) => { const by = group(rows.filter((r) => !isHeld(r)), stageOf); return [...by.keys()].sort((a, b) => STAGES.indexOf(a) - STAGES.indexOf(b)).map((k) => tile(k, by.get(k)!, today)); };
export const buyerTiles = (rows: TechRow[], today: string) => [...group(rows.filter((r) => !isHeld(r)), (r) => r.buyer)].map(([k, l]) => tile(k, l, today)).sort((a, b) => b.late - a.late || b.jobs - a.jobs || a.name.localeCompare(b.name));
/** Open points of the meetings, by the department that does them. */
export function ownerTiles(rows: TechRow[], today: string) {
  const l = rows.flatMap((r) => openPoints(r)); return [...group(l, (p) => p.owner)].map(([name, x]) => ({ name, open: x.length, late: x.filter((p) => p.due && p.due < today).length })).sort((a, b) => b.late - a.late || b.open - a.open);
}

const mean = (l: number[]) => (l.length ? Math.round((sum(l, (x) => x) / l.length) * 10) / 10 : null), share = (l: boolean[]) => (l.length ? Math.round((l.filter(Boolean).length / l.length) * 1000) / 10 : null);
/** Days from the file to the meeting, and the share that kept the planned day. */
export function pace(rows: TechRow[]) {
  const held = rows.filter((r) => r.heldOn && r.fileOn && r.heldOn >= r.fileOn), size = rows.filter((r) => r.sizeOn && r.sizeDue), meet = rows.filter((r) => r.heldOn && r.ppDue);
  return { days: mean(held.map((r) => daysTo(r.heldOn, r.fileOn!)!)), sizeOnTime: share(size.map((r) => r.sizeOn! <= r.sizeDue!)), meetOnTime: share(meet.map((r) => r.heldOn! <= r.ppDue!)) };
}
export type By = 'month' | 'buyer' | 'merch' | 'stage';
export type Report = Tile & { id: string; held: number; problems: number; points: number; open: number; days: number | null; sizeOnTime: number | null; meetOnTime: number | null };
export function techReport(rows: TechRow[], by: By, today: string): Report[] {
  const key = (r: TechRow) => (by === 'month' ? r.heldOn?.slice(0, 7) || 'none' : by === 'buyer' ? r.buyer : by === 'stage' ? stageOf(r) : r.merchandiser || 'No merchandiser');
  const out = [...group(rows, key)].map(([id, l]) => ({ ...tile(id, l, today), id, held: l.filter(isHeld).length, problems: sum(l, (r) => r.found.length), points: sum(l, (r) => r.points.length), open: sum(l, (r) => openPoints(r).length), ...pace(l) }));
  return out.sort((a, b) => (by === 'month' ? a.id.localeCompare(b.id) : by === 'stage' ? STAGES.indexOf(a.id) - STAGES.indexOf(b.id) : b.jobs - a.jobs));
}
/** Which check finds how many problems, and how long they stay. */
export function problemReport(rows: TechRow[]) {
  return [...group(rows.flatMap((r) => r.found), (f) => f.check)].map(([name, l]) => ({ name, problems: l.length, open: l.filter((f) => !f.fixedOn).length, days: mean(l.filter((f) => f.fixedOn).map((f) => daysTo(f.fixedOn, f.foundOn)!)) })).sort((a, b) => b.problems - a.problems);
}

// ---------- measurements: the same rule as the server ----------
const n = (v: unknown) => { const x = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };
export const isOut = (m: Measure, size: string) => n(m.got[size]) > 0 && n(m.spec[size]) > 0 && Math.abs(n(m.got[size]) - n(m.spec[size])) > n(m.tol) + 1e-9;
export const countOut = (l: Measure[], sizes: string[]) => sum(l, (m) => sizes.filter((s) => isOut(m, s)).length);
/** Rows copied from Excel: point, tolerance, then one column per size. A first row with the size names sets the order. */
export function pasteMeasures(text: string, sizes: string[]): Measure[] {
  const rows = text.replace(/\r/g, '').split('\n').map((l) => l.split('\t').map((c) => c.trim())).filter((r) => r.some(Boolean)); if (!rows.length) return [];
  const up = (x: string) => x.toUpperCase(), head = rows[0].slice(2).some((c) => sizes.some((s) => up(s) === up(c))), order = head ? rows[0].slice(2).map((c) => sizes.find((s) => up(s) === up(c)) || '') : sizes;
  return rows.slice(head ? 1 : 0).filter((r) => r[0]).map((r) => ({ point: r[0], tol: r[1] ? String(n(r[1].replace(/[^\d.,]/g, ''))) : '', spec: Object.fromEntries(order.map((s, i) => [s, n(r[i + 2]) ? String(n(r[i + 2])) : '']).filter(([s, v]) => s && v)), got: {} }));
}
