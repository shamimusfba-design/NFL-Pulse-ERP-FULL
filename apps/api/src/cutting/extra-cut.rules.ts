/**
 * Pieces to cut and to give to sewing above the order, by the factory's matrix (sheet of 04-08-22). The ONLY place that holds these figures
 * and how they are read: the lay plan, what is left to cut, the shipment breakdown, the entry of cut pieces and the present status all ask here.
 * No database, so the web pages import it too.
 *
 * Read as follows: to cut = order + the cutting % of the matrix; to input = the same less 3, because the note of the sheet says that 3% of it is
 * wastage of the cutting and the rest is extra input. Example: 1,200 pcs with print = cut 1,308, input 1,272.
 * The sheet also has a smaller "sewing input" table. What it is for is not known yet, so it is not used anywhere.
 */
export type Work = { print?: string | null; aop?: boolean; fabricWash?: boolean };
export const WASTAGE = 3;
//        up to pcs of the colour   plain, print, print + embroidery; more for AOP and for fabric wash
const BANDS = [
  { to: 1200, cut: [8, 9, 10], aop: 5, fabricWash: 2 },
  { to: 2400, cut: [6, 7, 8], aop: 4, fabricWash: 2 },
  { to: Infinity, cut: [5, 6, 7], aop: 3, fabricWash: 1 },
];
/** The band goes by the pcs of the colour in the whole order, so that one shipment alone does not get a higher %. */
export function extraPct({ qty, print, aop, fabricWash }: Work & { qty: number }): { cut: number; input: number } {
  // The matrix has no column for embroidery alone; it goes with print.
  const p = String(print || ''), both = /both/i.test(p), b = BANDS.find((x) => qty <= x.to)!, k = both || (/print/i.test(p) && /emb/i.test(p)) ? 2 : /print|emb/i.test(p) ? 1 : 0;
  const cut = b.cut[k] + (aop ? b.aop : 0) + (fabricWash ? b.fabricWash : 0);
  return { cut, input: cut - WASTAGE };
}
export const plus = (qty: number, pct: number) => Math.round((qty * (100 + pct)) / 100);

/** An all over print is written in the cloth or in the name of the item. */
export const isAop = (sheet: { fabrics?: { fabric?: string }[] } | null | undefined, item?: string | null) => /\baop\b/i.test([item, ...(sheet?.fabrics || []).map((f) => f.fabric)].join(' '));

type Style = { quantity: number; printEmbType?: string | null; itemDescription?: string | null; planningItemDesc?: string | null; sourceMetadata?: unknown; breakdowns: { color: string; qty: number }[]; /** the saved lay plan */ layPlan?: { data?: unknown } | null };
export type ColourPlan = { color: string; qty: number; pct: number; cut: number; input: number };
/** What the matrix asks of every colour of a style; one line, without a colour, when the order has none. Work that the cutting planner ticked in the lay plan wins. */
export function cutPlan(s: Style, none = 'ALL'): ColourPlan[] {
  const ticked = (s.layPlan?.data as { allowance?: { mode?: string; work?: Work } } | undefined)?.allowance, sheet = (s.sourceMetadata as { sheet?: Parameters<typeof isAop>[0] } | null)?.sheet;
  const work: Work = { aop: isAop(sheet, `${s.planningItemDesc || ''} ${s.itemDescription || ''}`), ...(ticked?.mode === 'matrix' ? ticked.work : {}), print: s.printEmbType };
  const colours = new Map<string, number>(); for (const b of s.breakdowns) colours.set(b.color, (colours.get(b.color) || 0) + b.qty);
  if (!colours.size) colours.set(none, s.quantity);
  return [...colours].map(([color, qty]) => { const e = extraPct({ qty, ...work }); return { color, qty, pct: e.cut, cut: plus(qty, e.cut), input: plus(qty, e.input) }; });
}
/** Good cut pieces that the whole style needs for sewing: the order and the extra input. */
export function cutNeed(s: Style): number {
  const p = cutPlan(s), sum = (k: 'qty' | 'input') => p.reduce((a, x) => a + x[k], 0);
  return sum('qty') ? Math.round((s.quantity * sum('input')) / sum('qty')) : s.quantity;
}

/** Cutting is over from this share of the pieces that sewing needs. */
export const CUT_OK = 0.99;
/** Print, embroidery or sewing has as good as the whole order: cutting is behind the job, whatever was cut. */
const PAST = 0.97;
export type CutState = { qty: number; cut: number; input: number; /** good pieces cut */ made: number; /** sent to print or embroidery, given to sewing, or sewn: the most of them */ given: number; /** the T&A report says Cut Ok */ ok?: boolean };
/** Nothing more is asked by the matrix. */
export const cutDone = (c: CutState) => c.made >= c.input * CUT_OK || (c.qty > 0 && c.given >= c.qty * PAST) || !!c.ok;
/** Pieces still to cut: up to the matrix while the cutting runs, up to the order once it is over. */
export const leftToCut = (c: CutState) => Math.max(0, (cutDone(c) ? c.qty : c.cut) - c.made);
export const saysCutOk = (text: unknown) => /cut ok/i.test(String(text || ''));
