/** Figures of the packing and shipment screens. The server gives pieces per job and colour, and the purchase orders with what was shipped against them. */
import { group } from './ie';
import { factoryOf, Filterable, filterQuality, QualityFilter, Tone, weekOf } from './quality';
import { lastFor } from './goods';
import { LIMIT } from './limits';

export type Audit = 'PASSED' | 'RELEASED' | 'FAILED' | 'NONE';
export type PackColor = { color: string; orderQty: number | null; sewn: number; reject: number; packed: number; shipped: number; toPack: number; stock: number; cartons: number; packSince: string | null; stockSince: string | null; audit: Audit };
export type Po = { id: string; no: string; qty: number; ccd: string | null; destination: string | null; packed: number; shipped: number; doneOn: string | null; /** false: the job itself, as it has no order */ real: boolean; /** first free carton number */ nextNo: number };
type Head = { styleId: string; jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; orderQty: number; item: string | null; factory?: string | null; floor: string | null; lineId: string | null; lineName: string | null };
export type PackJob = Head & { sewn: number; /** sewn good and not packed, all colours */ toPack: number; shippedAll: boolean; pos: Po[]; colors: PackColor[] };
export type PackFlow = { date: string; process: 'SEW' | 'FINISH' | 'PACK' | 'SHIP'; styleId: string; color: string; qty: number; reject: number; cartons: number };
export type ShipPart = { date: string; styleId: string; qty: number; late: boolean | null };
export type PackData = { today: string; from: string; to: string; blocks: string[]; canFinish: boolean; canShip: boolean; pace: { PACK: number | null }; jobs: PackJob[]; flow: PackFlow[]; parts: ShipPart[] };

export type ColorRow = Omit<Head, 'orderQty'> & PackColor & { id: string; /** open purchase orders that have a number */ pos: { no: string; left: number; ccd: string | null }[]; due: string | null; state: ColorState };
export type ColorState = 'FAILED' | 'PACK' | 'AUDIT' | 'READY' | 'SHIPPED' | 'SEWING';
export type PoRow = Head & Omit<Po, 'id'> & { id: string; color: string; left: number; ready: number; toPack: number; state: PoState; started: boolean };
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

/** What stays behind of a job that is shipped in full is no work any more. */
export const isWork = (r: { state: ColorState }) => r.state !== 'SHIPPED';
export const colorState = (c: PackColor): ColorState => (c.stock > 0 && c.audit === 'FAILED' ? 'FAILED' : c.toPack > 0 ? 'PACK' : c.stock > 0 ? (audited(c) ? 'READY' : 'AUDIT') : c.shipped > 0 ? 'SHIPPED' : 'SEWING');
export const colorRows = (jobs: PackJob[]): ColorRow[] => jobs.flatMap(({ pos, colors, shippedAll, sewn, toPack, ...h }) => colors.map((c) => ({ ...h, ...c, id: `${h.styleId}|${c.color}`, due: dueOf({ ...h, pos, colors, shippedAll, sewn, toPack }), state: shippedAll && !(c.stock > 0) ? 'SHIPPED' as const : colorState(c), pos: pos.filter((p) => p.no && isLeft(p)).map((p) => ({ no: p.no, left: Math.max(0, p.qty - p.shipped), ccd: p.ccd })) })));

/** Every purchase order with the pieces packed for it that are still here. Goods with a failed audit do not count. */
export function poRows(jobs: PackJob[], today: string): PoRow[] {
  return jobs.flatMap(({ pos, colors, shippedAll, sewn, toPack, ...h }) => {
    let stock = sum(colors, (c) => (c.audit === 'FAILED' ? 0 : c.stock)); const words = colors.map((c) => c.color).join(' ');
    return pos.map((p) => {
      const left = p.doneOn ? 0 : Math.max(0, p.qty - p.shipped), ready = Math.min(stock, left, Math.max(0, p.packed - p.shipped)), n = daysTo(p.ccd, today); stock -= ready;
      const state: PoState = p.doneOn ? 'SHIPPED' : n !== null && n < 0 ? 'PASSED' : left > 0 && ready >= left ? 'READY' : n !== null && n <= LIMIT.shipAmber ? 'SHORT' : 'OPEN';
      return { ...h, ...p, id: p.id, color: `${p.no} ${words}`, left, ready, toPack: shippedAll ? 0 : toPack, state, started: sewn > 0 || colors.length > 0 }; // the search reads the PO no. and the colours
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

export const made = (flow: PackFlow[], p: PackFlow['process'], k: 'qty' | 'reject' | 'cartons' = 'qty') => sum(flow, (f) => (f.process === p ? f[k] : 0));
/** Rejects after sewing: entered with the packing, before that with the finishing. */
export const rejected = (flow: PackFlow[]) => made(flow, 'PACK', 'reject') + made(flow, 'FINISH', 'reject');
export const rejectPct = (flow: PackFlow[]) => { const r = rejected(flow); return pct(r, made(flow, 'PACK') + r); };
/** Share of the shipped pieces that left on or before the ship date of their order. Orders without a date do not count. */
export const onTime = (parts: ShipPart[]) => { const l = parts.filter((p) => p.late !== null); return pct(sum(l, (p) => (p.late ? 0 : p.qty)), sum(l, (p) => p.qty)); };

/** Pieces and cartons of one mode, for the daily export report. */
export const byMode = (l: { shipMode?: string | null; qty: number }[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x.shipMode || '', (m.get(x.shipMode || '') || 0) + x.qty); return m; };
export type By = 'date' | 'factory' | 'job' | 'buyer' | 'floor';
export type ReportRow = Head & { id: string; date: string; sewn: number; reject: number; rejectPct: number | null; packed: number; packCartons: number; shipped: number; shipCartons: number; late: number; onTime: number | null };
export function report(c: Pick<Cut, 'flow' | 'parts'>, by: By): ReportRow[] {
  const key = (x: { date: string } & Head) => (by === 'date' ? x.date : by === 'factory' ? factoryOf(x) : by === 'job' ? x.styleId : (by === 'buyer' ? x.buyer : x.floor) || ''), parts = group(c.parts, key), order = (a: ReportRow, b: ReportRow) => (by === 'date' ? b.date.localeCompare(a.date) : b.packed + b.shipped - a.packed - a.shipped);
  return [...group(c.flow, key)].map(([id, l]) => { const p = parts.get(id) || []; return { ...(l[0] as Head), id: id || 'none', date: l[0].date, sewn: made(l, 'SEW'), reject: rejected(l), rejectPct: rejectPct(l), packed: made(l, 'PACK'), packCartons: made(l, 'PACK', 'cartons'), shipped: made(l, 'SHIP'), shipCartons: made(l, 'SHIP', 'cartons'), late: sum(p, (x) => (x.late ? x.qty : 0)), onTime: onTime(p) }; }).sort(order);
}

// ---------- typing many jobs at once ----------
export type Typed = Record<string, Partial<Record<'pack' | 'reject' | 'from' | 'to' | 'per' | 'block' | 'ship' | 'shipCartons' | 'po', string>>>;
/** The order that a row ships against: the picked one, or the only one that is open. Without one the pieces go by ship date. */
export const poOf = (r: ColorRow, t: Typed[string] = {}) => t.po ?? (r.pos.length === 1 ? r.pos[0].no : '');
export const num = (v?: string) => Math.max(0, Math.round(Number(v) || 0));
/** The challan: what leaves, by job and colour. */
export function sheetEntries(rows: ColorRow[], typed: Typed, head: { date: string; mode?: string; challanNo?: string; party?: string; remarks?: string }) {
  const out: Record<string, unknown>[] = [], wrong: string[] = [];
  for (const r of rows) {
    const t = typed[r.id], name = `${r.jobNo} ${r.color}`; if (!t) continue;
    const q = num(t.ship); if (!q) { if (num(t.shipCartons)) wrong.push(`${name}: type the pieces`); continue; }
    if (q > r.stock) wrong.push(`${name}: only ${r.stock.toLocaleString('en-US')} pcs to ship`);
    out.push({ date: head.date, styleId: r.styleId, color: r.color, process: 'SHIP', qty: q, poNo: poOf(r, t) || undefined, shipMode: head.mode || undefined, cartons: num(t.shipCartons) || undefined, challanNo: head.challanNo, party: head.party || undefined, remarks: head.remarks || undefined });
  }
  return { entries: out, wrong };
}

/** The orders of the packing sheet: those with a balance of jobs that have sewn pieces waiting. Where every order is packed, the last one takes what is over. */
export function packList(pos: PoRow[]): PoRow[] {
  return [...group(pos.filter((p) => p.toPack > 0), (p) => p.styleId).values()].flatMap((l) => { const open = l.filter((p) => !p.doneOn && p.packed < p.qty); return open.length ? open : l.slice(-1); });
}
export type PackLine = { qty: number; reject: number; from: number; to: number; per: number; block: string; /** cartons are typed too */ put: boolean };
/** A row with what follows from the typed boxes: the next free number, and of the last carton and the pieces of a carton the one that is not typed. */
export function packLine(r: Pick<PoRow, 'nextNo'>, t: Typed[string] = {}): PackLine {
  const qty = num(t.pack), from = t.from ? num(t.from) : r.nextNo, per = num(t.per), to = num(t.to) || lastFor(from, qty, per);
  return { qty, reject: num(t.reject), from, to, per: per || (to >= from ? Math.ceil(qty / (to - from + 1)) : 0), block: t.block || '', put: !!(t.from || t.to || t.per || t.block) };
}
/** Sewn pieces of the job that this row can still take: the other orders of the job on the sheet come off. */
export const packRoom = (r: PoRow, rows: PoRow[], typed: Typed) => r.toPack - sum(rows, (x) => (x.styleId === r.styleId && x.id !== r.id ? num(typed[x.id]?.pack) + num(typed[x.id]?.reject) : 0)) - num(typed[r.id]?.reject);
export function packEntries(rows: PoRow[], typed: Typed, date: string) {
  const out: Record<string, unknown>[] = [], wrong: string[] = [], jobs = new Set<string>();
  for (const r of rows) {
    const t = typed[r.id]; if (!t) continue;
    const l = packLine(r, t), n = l.to - l.from + 1, bad = (m: string) => wrong.push(`${r.jobNo} ${r.no}`.trim() + `: ${m}`);
    if (!l.qty && !l.reject && !l.put) continue;
    if (packRoom(r, rows, typed) < l.qty && !jobs.has(r.styleId)) { jobs.add(r.styleId); bad(`only ${r.toPack.toLocaleString('en-US')} pcs of the job are sewn and not packed`); }
    if (l.put) {
      if (!l.qty) { bad('type the packed pieces'); continue; }
      if (!l.to) { bad('type the last carton or the pcs per carton'); continue; }
      if (n < 1) { bad('last carton before the first'); continue; }
      if (l.qty > n * l.per || l.qty <= (n - 1) * l.per) { bad(`${n} cartons of ${l.per} do not hold ${l.qty.toLocaleString('en-US')} pcs`); continue; }
      if (!l.block) { bad('choose the block'); continue; }
    }
    out.push({ date, process: 'PACK', styleId: r.styleId, purchaseOrderId: r.real ? r.id : undefined, qty: l.qty, rejectQty: l.reject || undefined, put: l.put ? { fromNo: l.from, toNo: l.to, perCarton: l.per, block: l.block } : undefined });
  }
  return { entries: out, wrong };
}
/** One packing entry has a row for each colour of the job: on the list it is one line again. */
export function oneLine<T extends { batch?: string | null; color: string; qty: number; rejectQty: number; cartons: number | null; reversalOfId: string | null }>(rows: T[]): T[] {
  const at = new Map<string, T>(), out: T[] = [];
  for (const r of rows) { const k = r.batch && `${r.batch}|${r.reversalOfId ? 1 : 0}`, x = k ? at.get(k) : undefined; if (!x) { const c = { ...r }; out.push(c); if (k) at.set(k, c); continue; } x.color += `, ${r.color}`; x.qty += r.qty; x.rejectQty += r.rejectQty; x.cartons = (x.cartons || 0) + (r.cartons || 0) || null; }
  return out;
}
