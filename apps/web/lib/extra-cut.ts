/**
 * Pieces to cut and to give to sewing above the order, by the factory's matrix (sheet of 04-08-22). The only place that holds these figures.
 * To cut = the cutting % of the matrix less the 3% that is wastage of the cutting itself; to input = the sewing input %. This is one reading of the sheet and is not settled: the lines To cut and To input stay hidden until the owner has answered, then set AGREED.
 * The band goes by the pcs of the colour in the whole order, so that one shipment alone does not get a higher %.
 */
export type Work = { print: string; aop?: boolean; fabricWash?: boolean; garmentWash?: boolean };
/** While false, the shipment breakdown and its print show the order quantity only. */
export const AGREED: boolean = false;
const WASTAGE = 3;
//        up to pcs     cutting: plain, print, print + embroidery; AOP and fabric wash more | input: the same three; garment wash more
const BANDS = [
  { to: 1200, cut: [8, 9, 10], aop: 5, fabricWash: 2, input: [1.12, 1.5, 1.56], garmentWash: 5.5 },
  { to: 2400, cut: [6, 7, 8], aop: 4, fabricWash: 2, input: [0.83, 1, 1.12], garmentWash: 4 },
  { to: Infinity, cut: [5, 6, 7], aop: 3, fabricWash: 1, input: [0.67, 0.72, 0.79], garmentWash: 3 },
];
export function extraPct({ qty, print, aop, fabricWash, garmentWash }: Work & { qty: number }): { cut: number; input: number } {
  // The matrix has no column for embroidery alone; it goes with print.
  const b = BANDS.find((x) => qty <= x.to)!, k = /print/i.test(print) && /emb/i.test(print) ? 2 : /print|emb/i.test(print) ? 1 : 0, r = (v: number) => Math.round(v * 100) / 100;
  return { cut: r(b.cut[k] - WASTAGE + (aop ? b.aop : 0) + (fabricWash ? b.fabricWash : 0)), input: r(b.input[k] + (garmentWash ? b.garmentWash : 0)) };
}
export const plus = (qty: number, pct: number) => Math.round(qty * (1 + pct / 100));
