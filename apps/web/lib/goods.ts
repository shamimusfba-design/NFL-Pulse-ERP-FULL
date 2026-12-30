/** Finished Goods Warehouse: figures of the board, and the rows of an entry. The server gives every purchase order with its pieces and the places of its cartons (apps/api/src/production/cartons.controller.ts). */
import { buyerName } from './buyer';
import { floorText, jobSearch } from './display';
import type { StatusMap } from '../components/fabric/kit';

export type Place = { block: string; from: number; to: number; cartons: number; pcs: number };
export type GoodsState = 'SEWING' | 'PACKING' | 'READY' | 'PASS' | 'FAILED' | 'SHIPPED';
export type GoodsPo = {
  id: string; no: string; styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; merchandiser: string | null; factory: string | null; floor: string | null; destination: string | null; ccd: string | null; qty: number;
  sewn: number; packed: number; shipped: number; doneOn: string | null; state: GoodsState; places: Place[]; cartons: number; pcs: number; /** packed, not put away yet */ toPut: number; /** shipped, but still standing in a block */ takeOut: number; nextNo: number; missing: [number, number][]; /** in the shipment schedule of its floor; false: the floor has one, without this order */ listed?: boolean | null; perCarton: number | null; updated: string | null;
};
export type GoodsData = { today: string; week: [string, string]; month: [string, string]; blocks: string[]; schedules?: { floor: string; date: string }[]; canEdit: boolean; pos: GoodsPo[] };
export type GoodsMove = { id: string; date: string; kind: Kind; purchaseOrderId: string; po: string; jobNo: string; buyer: string; styleNo: string; fromNo: number; toNo: number; qty: number; block: string | null; challanNo: string | null; remarks: string | null; voidedAt: string | null; voidReason: string | null; createdByName: string | null };
export type Kind = 'IN' | 'MOVE' | 'OUT';
export const KIND: Record<Kind, string> = { IN: 'Put away', MOVE: 'Move', OUT: 'Load' };
export const GOODS: StatusMap = { SEWING: ['In sewing', null], PACKING: ['Packing', 'amber'], READY: ['Ready for inspection', 'blue'], PASS: ['Inspection pass', 'green'], FAILED: ['Inspection failed', 'red'], SHIPPED: ['Shipped', 'green'] };
export const STATES = ['SEWING', 'PACKING', 'READY', 'PASS', 'FAILED', 'SHIPPED'] as const;

export type GoodsFilter = { q: string; factory: string; buyer: string; mr: string; day: string; state: string };
export const NO_GOODS_FILTER: GoodsFilter = { q: '', factory: '', buyer: '', mr: '', day: '', state: '' };
export const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export const wip = (p: GoodsPo) => p.sewn - p.packed;
/** Packed and not shipped yet, never more than the order needs. */
export const readyPcs = (p: GoodsPo) => Math.max(0, Math.min(p.packed, Math.max(p.qty, p.pcs)) - p.shipped);
const inside = (d: string | null, [from, to]: [string, string]) => !!d && d >= from && d <= to;
/** The board: orders that leave this week or the next and are not shipped, and everything that stands in a block. A floor with a shipment schedule shows the orders of its sheet, the late ones too. */
export const onBoard = (d: Pick<GoodsData, 'week'>, p: GoodsPo) => p.cartons > 0 || (p.state !== 'SHIPPED' && p.listed !== false && (p.listed ? !!p.ccd && p.ccd <= d.week[1] : inside(p.ccd, d.week)));
export const inMonth = (d: Pick<GoodsData, 'month'>, p: GoodsPo) => inside(p.ccd, d.month);

/** The sewing floor of a job, as the other pages write it: NFL Sewing 1. */
export const floorOf = (p: Pick<GoodsPo, 'factory' | 'floor'>) => (p.floor ? floorText(p.factory || 'NFL', p.floor) : '');
export const floorsOf = (rows: GoodsPo[]) => [...new Set(rows.map(floorOf))].filter(Boolean).sort((a, b) => Number(b.startsWith('NFL')) - Number(a.startsWith('NFL')) || a.localeCompare(b, undefined, { numeric: true }));
/** The buyers with a box of their own on the board (the factory, 30 December 2026). */
export const MAIN_BUYERS = ['ONLY', 'Name It', 'Only & Sons', 'OVS', 'UTG'];
const of: Record<Exclude<keyof GoodsFilter, 'q'>, (p: GoodsPo) => string> = { factory: (p) => p.factory || '', buyer: (p) => buyerName(p.buyer), mr: (p) => p.merchandiser || '', day: (p) => p.ccd || '', state: (p) => p.state };
export function filterGoods(rows: GoodsPo[], f: GoodsFilter, ...skip: (keyof GoodsFilter)[]): GoodsPo[] {
  const on = (Object.keys(of) as (keyof typeof of)[]).filter((k) => f[k] && !skip.includes(k)), words = skip.includes('q') ? [] : f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((p) => on.every((k) => of[k](p) === f[k]) && (!words.length || (() => { const t = `${jobSearch(p.jobNo, p.buyer)} ${p.styleNo} ${p.no} ${p.item || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })()));
}
export const goodsChoices = (rows: GoodsPo[], f: GoodsFilter, key: keyof typeof of) => [...new Set([...filterGoods(rows, f, key).map(of[key]), f[key]])].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

export type GoodsJob = { styleId: string; head: GoodsPo; /** all orders of the job */ pos: GoodsPo[]; /** the ones the search or filter asks for */ hits: GoodsPo[] };
/** The jobs of some orders, each with all its orders: the next ship date first. */
export function jobsOf(hits: GoodsPo[], all: GoodsPo[]): GoodsJob[] {
  const by = new Map<string, GoodsPo[]>(), own = new Map<string, GoodsPo[]>(); for (const p of hits) { const l = own.get(p.styleId); if (l) l.push(p); else own.set(p.styleId, [p]); }
  // What a job has beyond its shipment schedule has no number and no day of its own.
  const real = new Set(all.filter((p) => p.listed).map((p) => p.styleId));
  for (const p of all) if (own.has(p.styleId) && (p.no || !real.has(p.styleId) || p.listed || p.cartons)) { const l = by.get(p.styleId); if (l) l.push(p); else by.set(p.styleId, [p]); }
  return [...own].map(([styleId, l]) => ({ styleId, head: l[0], pos: by.get(styleId) || l, hits: l })).sort((a, b) => (a.head.ccd || '9').localeCompare(b.head.ccd || '9') || a.head.jobNo.localeCompare(b.head.jobNo));
}
export type Figures = { jobs: number; pos: number; sewn: number; packed: number; shipped: number; wip: number; ready: number; readyPos: number; pass: number; passPos: number; failed: number; failedPos: number; cartons: number; pcs: number; /** packed, not in a block yet */ toPut: number };
const audit = (l: GoodsPo[], s: GoodsState) => l.filter((p) => p.state === s);
export function figures(l: GoodsPo[]): Figures {
  const [ready, pass, failed] = (['READY', 'PASS', 'FAILED'] as const).map((s) => audit(l, s));
  return { jobs: new Set(l.map((p) => p.styleId)).size, pos: l.length, sewn: sum(l, (p) => p.sewn), packed: sum(l, (p) => p.packed), shipped: sum(l, (p) => p.shipped), wip: sum(l, wip), ready: sum(ready, readyPcs), readyPos: ready.length, pass: sum(pass, readyPcs), passPos: pass.length, failed: sum(failed, readyPcs), failedPos: failed.length, cartons: sum(l, (p) => p.cartons), pcs: sum(l, (p) => p.pcs), toPut: sum(l, (p) => p.toPut) };
}
/** Shipped pieces that count for the plan: never more than the order. */
export const onPlan = (p: GoodsPo) => Math.min(p.qty, p.shipped);
/** The orders with a ship date in the month: planned, shipped, the balance (always plan less shipped), and what of the balance is packed and passed. `over` was shipped above the order quantity. */
export function monthPlan(l: GoodsPo[]) {
  const left = (p: GoodsPo) => p.qty - onPlan(p), packed = (p: GoodsPo) => (p.doneOn ? 0 : Math.min(left(p), readyPcs(p)));
  return { plan: sum(l, (p) => p.qty), shipped: sum(l, onPlan), over: sum(l, (p) => p.shipped - onPlan(p)), balance: sum(l, left), ready: sum(l, packed), pass: sum(audit(l, 'PASS'), packed), jobs: new Set(l.map((p) => p.styleId)).size };
}
/** What stands in one block: a line for each order, the next ship date first. */
export type BlockLine = { po: GoodsPo; places: Place[]; cartons: number; pcs: number };
export const inBlock = (l: GoodsPo[], block: string): BlockLine[] => l.map((po) => { const places = po.places.filter((x) => x.block === block); return { po, places, cartons: sum(places, (x) => x.cartons), pcs: sum(places, (x) => x.pcs) }; }).filter((x) => x.places.length).sort((a, b) => (a.po.ccd || '9').localeCompare(b.po.ccd || '9') || a.po.no.localeCompare(b.po.no));
/** The blocks of Settings, and any other that still holds cartons. */
export const blocksOf = (d: Pick<GoodsData, 'blocks' | 'pos'>) => [...new Set([...d.blocks, ...d.pos.flatMap((p) => p.places.map((x) => x.block))])];
export const numbersText = (l: { from: number; to: number }[]) => l.map((x) => (x.from === x.to ? `${x.from}` : `${x.from}–${x.to}`)).join(', ');
export const poName = (p: Pick<GoodsPo, 'no'>) => p.no || 'No PO number';

// ---------- entry ----------
export type Line = { from?: string; to?: string; per?: string; qty?: string; block?: string };
/** Typed lines by row: put away has one row per order and more with "+", moving and loading one row per place. */
export type Typed = Record<string, Line>;
export type EntryLine = { key: string; po: GoodsPo; place?: Place; /** put away: which line of the order */ nth: number };
const n = (v?: string) => Math.max(0, Math.round(Number(v) || 0));
export const keyOf = (kind: Kind, po: GoodsPo, nth: number, place?: Place) => (kind === 'IN' ? `${po.id}|${nth}` : `${po.id}|${place!.block}|${place!.from}`);
export type Filled = { from: number; to: number; per: number; qty: number; block: string };
/** A line with what follows from the typed boxes: the next free number, the carton size used last, the pieces, a last carton that is not full. */
export function fillLine(kind: Kind, t: Line, l: EntryLine, before: { next: number; left: number; per: number }): Filled {
  if (kind !== 'IN') return { from: t.from !== undefined ? n(t.from) : l.place!.from, to: n(t.to), per: 0, qty: 0, block: kind === 'MOVE' ? t.block || '' : '' };
  const from = t.from !== undefined ? n(t.from) : before.next, to = n(t.to), per = t.per !== undefined ? n(t.per) : before.per, cartons = Math.max(0, to - from + 1), all = cartons * per;
  return { from, to, per, qty: t.qty !== undefined ? n(t.qty) : before.left < all && before.left > all - per ? before.left : all, block: t.block || '' };
}
/** All cartons for the pieces that wait: the button "Take all". */
export const lastFor = (from: number, pcs: number, per: number) => (per > 0 && pcs > 0 ? from + Math.ceil(pcs / per) - 1 : 0);
/** The rows as the server wants them, in the order of the sheet, and what is wrong. */
export function goodsEntries(kind: Kind, lines: EntryLine[], typed: Typed, head: { date: string; challanNo?: string }) {
  const moves: Record<string, unknown>[] = [], wrong: string[] = [], at = new Map<string, { next: number; left: number; per: number }>(), filled = new Map<string, Filled>();
  for (const l of lines) {
    const t = typed[l.key] || {}, b = at.get(l.po.id) || { next: l.po.nextNo, left: l.po.toPut, per: l.po.perCarton || 0 }, f = fillLine(kind, t, l, b); filled.set(l.key, f);
    if (!f.to) continue;
    const bad = (m: string) => wrong.push(`${l.po.no || l.po.jobNo}: ${m}`);
    if (f.from < 1 || f.to < f.from) bad('last carton before the first');
    else if (kind === 'IN' && !f.per) bad('pcs per carton');
    else if (kind === 'IN' && (f.qty > (f.to - f.from + 1) * f.per || f.qty <= (f.to - f.from) * f.per)) bad(`${f.to - f.from + 1} cartons of ${f.per} do not hold ${f.qty} pcs`);
    else if (kind === 'IN' && f.qty > b.left) bad(`only ${b.left.toLocaleString('en-US')} pcs to put away`);
    else if (kind !== 'IN' && (f.from < l.place!.from || f.to > l.place!.to)) bad(`block ${l.place!.block} has cartons ${numbersText([l.place!])}`);
    else if (kind !== 'OUT' && !f.block) bad('choose the block');
    else if (kind === 'MOVE' && f.block === l.place!.block) bad(`already in block ${f.block}`);
    else moves.push({ date: head.date, kind, purchaseOrderId: l.po.id, fromNo: f.from, toNo: f.to, ...(kind === 'IN' ? { perCarton: f.per, qty: f.qty } : {}), ...(kind === 'OUT' ? { challanNo: head.challanNo } : { block: f.block }) });
    at.set(l.po.id, { next: Math.max(b.next, f.to + 1), left: Math.max(0, b.left - f.qty), per: f.per || b.per });
  }
  return { moves, wrong, filled, at };
}
