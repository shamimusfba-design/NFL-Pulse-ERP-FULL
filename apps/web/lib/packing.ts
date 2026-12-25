/** Figures of the finishing, packing and shipment screens. The server gives pieces per job and colour, and the purchase orders with what was shipped against them. */
import { group } from './ie';
import { factoryOf, Filterable, filterQuality, QualityFilter, Tone, weekOf } from './quality';
import { LIMIT } from './limits';

export type Audit = 'PASSED' | 'RELEASED' | 'FAILED' | 'NONE';
export type PackColor = { color: string; orderQty: number | null; sewn: number; finished: number; reject: number; packed: number; shipped: number; toFinish: number; toPack: number; stock: number; cartons: number; finishSince: string | null; packSince: string | null; stockSince: string | null; audit: Audit };
export type Po = { id: string; no: string; qty: number; ccd: string | null; destination: string | null; shipped: number; doneOn: string | null };
type Head = { styleId: string; jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; orderQty: number; item: string | null; factory?: string | null; floor: string | null; lineId: string | null; lineName: string | null };
export type PackJob = Head & { sewn: number; shippedAll: boolean; pos: Po[]; colors: PackColor[] };
export type PackFlow = { date: string; process: 'SEW' | 'FINISH' | 'PACK' | 'SHIP'; styleId: string; color: string; qty: number; reject: number; cartons: number };
export type ShipPart = { date: string; styleId: string; qty: number; late: boolean | null };
export type PackData = { today: string; from: string; to: string; canFinish: boolean; canShip: boolean; pace: Record<'FINISH' | 'PACK', number | null>; jobs: PackJob[]; flow: PackFlow[]; parts: ShipPart[] };

export type ColorRow = Omit<Head, 'orderQty'> & PackColor & { id: string; /** open purchase orders that have a number */ pos: { no: string; left: number; ccd: string | null }[]; due: string | null; state: ColorState };
export type ColorState = 'FAILED' | 'FINISH' | 'PACK' | 'AUDIT' | 'READY' | 'SHIPPED' | 'SEWING';
export type PoRow = Head & Omit<Po, 'id'> & { id: string; color: string; left: number; ready: number; state: PoState; started: boolean };
export type PoState = 'SHIPPED' | 'PASSED' | 'SHORT' | 'READY' | 'OPEN';

const DAY = 86400_000;
export const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
export const daysTo = (d: string | null, today: string) => (d ? Math.round((Date.parse(d) - Date.parse(today)) / DAY) : null);
/** Red: passed or within 2 days. Amber: within a week. */
export const dueTone = (d: string | null, today: string): Tone => { const n = daysTo(d, today); return n === null ? '' : n <= LIMIT.shipRed ? 'due' : n <= LIMIT.shipAmber ? 'mid' : 'done'; };
export const dayText = (d: string | null, today: string) => { const n = daysTo(d, today); return n === null ? 'No date' : n < 0 ? `${-n} d late` : n === 0 ? 'Today' : `${n} d`; };
/** Packed goods may leave when the final audit passed or Quality released them. */
export const audited = (c: { audit: Audit }) => c.audit === 'PASSED' || c.audit === 'RELEASED';
export const isLeft = (p: Pick<Po, 'doneOn'>) => !p.doneOn;
/** Ship date of the first purchase order that is still open. */
export const dueOf = (j: PackJob) => (j.pos.find(isLeft) || j.pos[j.pos.length - 1])?.ccd ?? j.ccd;

export const colorState = (c: PackColor): ColorState => (c.stock > 0 && c.audit === 'FAILED' ? 'FAILED' : c.toFinish > 0 ? 'FINISH' : c.toPack > 0 ? 'PACK' : c.stock > 0 ? (audited(c) ? 'READY' : 'AUDIT') : c.shipped > 0 ? 'SHIPPED' : 'SEWING');
export const colorRows = (jobs: PackJob[]): ColorRow[] => jobs.flatMap(({ pos, colors, shippedAll, sewn, ...h }) => colors.map((c) => ({ ...h, ...c, id: `${h.styleId}|${c.color}`, due: dueOf({ ...h, pos, colors, shippedAll, sewn }), state: colorState(c), pos: pos.filter((p) => p.no && isLeft(p)).map((p) => ({ no: p.no, left: Math.max(0, p.qty - p.shipped), ccd: p.ccd })) })));

/** Every purchase order; the packed pieces of a job go to its earliest open order. */
export function poRows(jobs: PackJob[], today: string): PoRow[] {
  return jobs.flatMap(({ pos, colors, shippedAll, sewn, ...h }) => {
    let stock = sum(colors, (c) => (c.audit === 'FAILED' ? 0 : c.stock)); const words = colors.map((c) => c.color).join(' ');
    return pos.map((p) => {
      const left = p.doneOn ? 0 : Math.max(0, p.qty - p.shipped), ready = Math.min(stock, left), n = daysTo(p.ccd, today); stock -= ready;
      const state: PoState = p.doneOn ? 'SHIPPED' : n !== null && n < 0 ? 'PASSED' : left > 0 && ready >= left ? 'READY' : n !== null && n <= LIMIT.shipAmber ? 'SHORT' : 'OPEN';
      return { ...h, ...p, id: p.id, color: `${p.no} ${words}`, left, ready, state, started: sewn > 0 || colors.length > 0 }; // the search reads the PO no. and the colours
    });
  });
}

export type Cut = { jobs: PackJob[]; colors: ColorRow[]; pos: PoRow[]; flow: (PackFlow & Head)[]; parts: (ShipPart & Head)[] };
/** A shipment week finds the purchase orders of that week and the jobs that own them. */
export function cutPack(d: PackData, f: QualityFilter, skip?: keyof QualityFilter): Cut {
  const pos = filterQuality(poRows(d.jobs, d.today), f, skip), ids = new Set(pos.map((p) => p.styleId)), jobs = d.jobs.filter((j) => ids.has(j.styleId)), by = new Map(jobs.map((j) => [j.styleId, j as Head]));
  const own = <T extends { styleId: string }>(l: T[]) => l.filter((x) => by.has(x.styleId)).map((x) => ({ ...by.get(x.styleId)!, ...x }));
  return { jobs, colors: colorRows(jobs), pos, flow: own(d.flow), parts: own(d.parts) };
}
/** Rows that the filter choices come from: orders still open, or with a movement in the period. */
export function choiceRows(d: PackData, desk: 'finishing' | 'shipment'): Filterable[] {
  const moved = new Set(d.flow.map((f) => f.styleId));
  return poRows(d.jobs, d.today).filter((p) => moved.has(p.styleId) || (p.state !== 'SHIPPED' && (desk === 'shipment' || p.started)));
}

export type Stage = 'toFinish' | 'toPack' | 'stock';
export type StageJob = Omit<Head, 'orderQty'> & { due: string | null; qty: number; colors: number; since: string | null; days: number | null; failed: number };
const SINCE = { toFinish: 'finishSince', toPack: 'packSince', stock: 'stockSince' } as const;
/** Jobs with pieces at one step, the first ship date first. */
export function atStage(rows: ColorRow[], stage: Stage, today: string, only: (c: ColorRow) => boolean = () => true): StageJob[] {
  return [...group(rows.filter((c) => c[stage] > 0 && only(c)), (c) => c.styleId).values()].map((l) => {
    const since = l.map((c) => c[SINCE[stage]]).filter(Boolean).sort()[0] || null, n = daysTo(since, today);
    return { ...l[0], due: l[0].due, qty: sum(l, (c) => c[stage]), colors: l.length, since, days: n === null ? null : -n, failed: sum(l, (c) => (c.audit === 'FAILED' ? c[stage] : 0)) };
  }).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || b.qty - a.qty);
}
/** Orders that ship within a week, or should have shipped, and that the packed pieces do not cover. */
export const notPacked = (pos: PoRow[], today: string) => pos.filter((p) => p.started && p.left > p.ready && (p.state === 'SHORT' || p.state === 'PASSED')).sort((a, b) => a.ccd!.localeCompare(b.ccd!));

export type Week = { week: string; left: number; ready: number; pos: number; short: number; tone: Tone };
/** Coming ship weeks. An order whose date has passed has a list of its own. */
export function shipWeeks(pos: PoRow[], today: string): Week[] {
  return [...group(pos.filter((p) => p.left > 0 && p.ccd && p.ccd >= today), (p) => weekOf(p.ccd))].map(([week, l]) => {
    const left = sum(l, (p) => p.left), ready = sum(l, (p) => p.ready);
    return { week, left, ready, pos: l.length, short: l.filter((p) => p.ready < p.left).length, tone: ready >= left ? 'done' as Tone : dueTone(l.map((p) => p.ccd!).sort()[0], today) === 'done' ? '' as Tone : dueTone(l.filter((p) => p.ready < p.left).map((p) => p.ccd!).sort()[0], today) };
  }).sort((a, b) => a.week.localeCompare(b.week));
}

export const made = (flow: PackFlow[], p: PackFlow['process'], k: 'qty' | 'reject' | 'cartons' = 'qty') => sum(flow, (f) => (f.process === p ? f[k] : 0));
export const rejectPct = (flow: PackFlow[]) => { const r = made(flow, 'FINISH', 'reject'); return pct(r, made(flow, 'FINISH') + r); };
/** Share of the shipped pieces that left on or before the ship date of their order. Orders without a date do not count. */
export const onTime = (parts: ShipPart[]) => { const l = parts.filter((p) => p.late !== null); return pct(sum(l, (p) => (p.late ? 0 : p.qty)), sum(l, (p) => p.qty)); };

/** Pieces and cartons of one mode, for the daily export report. */
export const byMode = (l: { shipMode?: string | null; qty: number }[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x.shipMode || '', (m.get(x.shipMode || '') || 0) + x.qty); return m; };
export type By = 'date' | 'factory' | 'job' | 'buyer' | 'floor';
export type ReportRow = Head & { id: string; date: string; sewn: number; finished: number; reject: number; rejectPct: number | null; packed: number; packCartons: number; shipped: number; shipCartons: number; late: number; onTime: number | null };
export function report(c: Pick<Cut, 'flow' | 'parts'>, by: By): ReportRow[] {
  const key = (x: { date: string } & Head) => (by === 'date' ? x.date : by === 'factory' ? factoryOf(x) : by === 'job' ? x.styleId : (by === 'buyer' ? x.buyer : x.floor) || ''), parts = group(c.parts, key), order = (a: ReportRow, b: ReportRow) => (by === 'date' ? b.date.localeCompare(a.date) : b.packed + b.shipped + b.finished - a.packed - a.shipped - a.finished);
  return [...group(c.flow, key)].map(([id, l]) => { const p = parts.get(id) || []; return { ...(l[0] as Head), id: id || 'none', date: l[0].date, sewn: made(l, 'SEW'), finished: made(l, 'FINISH'), reject: made(l, 'FINISH', 'reject'), rejectPct: rejectPct(l), packed: made(l, 'PACK'), packCartons: made(l, 'PACK', 'cartons'), shipped: made(l, 'SHIP'), shipCartons: made(l, 'SHIP', 'cartons'), late: sum(p, (x) => (x.late ? x.qty : 0)), onTime: onTime(p) }; }).sort(order);
}

// ---------- typing many jobs at once ----------
export type Typed = Record<string, Partial<Record<'finish' | 'reject' | 'pack' | 'packCartons' | 'ship' | 'shipCartons' | 'po', string>>>;
/** The order that a row ships against: the picked one, or the only one that is open. Without one the pieces go by ship date. */
export const poOf = (r: ColorRow, t: Typed[string] = {}) => t.po ?? (r.pos.length === 1 ? r.pos[0].no : '');
export const num = (v?: string) => Math.max(0, Math.round(Number(v) || 0));
/** Pieces typed as finished on this sheet may be packed on it too. */
export const packLimit = (r: ColorRow, t: Typed[string] = {}) => r.toPack + num(t.finish);
export function sheetEntries(rows: ColorRow[], typed: Typed, desk: 'finishing' | 'shipment', head: { date: string; mode?: string; challanNo?: string; party?: string; remarks?: string }) {
  const out: Record<string, unknown>[] = [], wrong: string[] = [];
  for (const r of rows) {
    const t = typed[r.id]; if (!t) continue;
    const base = { date: head.date, styleId: r.styleId, color: r.color }, name = `${r.jobNo} ${r.color}`, over = (what: string, n: number, max: number) => { if (n > max) wrong.push(`${name}: only ${max.toLocaleString('en-US')} pcs to ${what}`); };
    if (desk === 'shipment') { const q = num(t.ship); if (!q) { if (num(t.shipCartons)) wrong.push(`${name}: type the pieces`); continue; } over('ship', q, r.stock); out.push({ ...base, process: 'SHIP', qty: q, poNo: poOf(r, t) || undefined, shipMode: head.mode || undefined, cartons: num(t.shipCartons) || undefined, challanNo: head.challanNo, party: head.party || undefined, remarks: head.remarks || undefined }); continue; }
    const f = num(t.finish), x = num(t.reject), p = num(t.pack);
    if (f || x) { over('finish', f + x, r.toFinish); out.push({ ...base, process: 'FINISH', qty: f, rejectQty: x }); }
    if (p) { over('pack', p, packLimit(r, t)); out.push({ ...base, process: 'PACK', qty: p, cartons: num(t.packCartons) || undefined }); } else if (num(t.packCartons)) wrong.push(`${name}: type the packed pieces`);
  }
  return { entries: out, wrong };
}
