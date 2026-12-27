import type { TrimsItem } from './trims-store';
import { classifyTrimsCategory, type TrimsCategory, type TrimsUnit } from './trims-workbook-parser';

/** What is on a cone or a roll differs, so a number per garment does not give these quantities: they are entered. */
export const countsPerPiece = (unit: TrimsUnit) => unit !== 'CONES' && unit !== 'ROLL';

const whole = (unit: TrimsUnit, n: number) => { const v = Math.round(n * 1e4) / 1e4; return unit === 'PCS' ? Math.ceil(v) : Math.round(v * 100) / 100; };

/**
 * Required = garments × per piece × (1 + extra %). Pieces are rounded up to a whole one. A gross is 144 pieces, and per
 * piece is then said in pieces: 5 buttons on a garment.
 */
export function needOf(n: { pieces: number; perPiece: number; extraPct: number; unit: TrimsUnit }): { quantity: number; required: number } {
  const plain = (n.pieces * n.perPiece) / (n.unit === 'GROSS' ? 144 : 1);
  return { quantity: whole(n.unit, plain), required: whole(n.unit, plain * (1 + n.extraPct / 100)) };
}

/** 5, 0.85, 0.0125: no more digits than were given. */
export const perText = (n?: number) => (n ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '');

/** The garments an item is for: its own number when it goes on some colours only, else the whole order. */
export const piecesOf = (it: Pick<TrimsItem, 'pieces'>, orderQty: number) => it.pieces || orderQty;

/** After the order quantity changed, items with a number per piece are worked out again. Entered quantities stay. */
export function withNeed(it: TrimsItem, orderQty: number): TrimsItem {
  const pieces = piecesOf(it, orderQty);
  if (!it.perPiece || it.checklistLineId || !countsPerPiece(it.unit) || pieces <= 0) return it;
  const { quantity, required } = needOf({ pieces, perPiece: it.perPiece, extraPct: it.wastagePct, unit: it.unit });
  if (quantity === it.requiredQty && required === it.totalOrderQty) return it;
  return { ...it, requiredQty: quantity, totalOrderQty: required, balanceQty: Math.round(Math.max(0, required - it.receivedQty) * 100) / 100 };
}

const PACKING: TrimsCategory[] = ['HANGTAG', 'POLY', 'CARTON', 'PACKAGING'];

/**
 * The factory's own extra % (Section Wise Matrix of Excess Requirement, 04-Aug-22): sewing items 3% up to 1,200 pieces of
 * a colour and 2% above, finishing and packing items 1%. It fills an empty box and a person may change it. The one place
 * for this rule. undefined: the name does not tell what kind of item it is.
 */
export function usualExtraPct(itemName: string, pieces: number): number | undefined {
  const kind = classifyTrimsCategory(itemName);
  // "Main & Size Label (Heat Seal Sticker)" is a label of the garment, not a sticker on the pack.
  if (PACKING.includes(kind) && !(kind === 'HANGTAG' && /label|heat\s*seal/i.test(itemName))) return 1;
  return kind === 'OTHER' ? undefined : pieces > 1200 ? 2 : 3;
}
/** The usual extra % of an item that goes on several colours: each colour takes its own %, by its own pieces. */
export function usualExtraOf(itemName: string, colours: number[]): number | undefined {
  const all = colours.reduce((a, x) => a + x, 0), each = colours.map((q) => usualExtraPct(itemName, q));
  if (all <= 0 || each.includes(undefined)) return undefined;
  return Math.round((colours.reduce((a, q, i) => a + q * each[i]!, 0) / all) * 100) / 100;
}
