// The merchandiser's checklist (bill of material) of a job, made in the ERP: "Accessories & Others Check List".
// It is the job's one trims list (TrimsChecklist): the store gets it from there, and work orders are made from it.
import type { Checklist as ExcelList } from './trims-checklist';
import { usualExtraOf } from './trims-need';

export interface BomLine {
  id?: string;
  name: string;
  colour: string;
  /** The measurement: 4.8 cm, 210 m per cone. */
  size: string;
  /** Remarks: label number, quality. */
  spec: string;
  supplier: string;
  /** Comes from abroad and needs special follow-up. */
  imported: boolean;
  /** The garment colour that gets this item. Empty: the whole order. */
  forColour: string;
  unit: string;
  perPc: string;
  wastePct: string;
  /** Typed by hand. Counts only while there is no per piece figure: cartons, rolls. */
  typedQty: string;
  orderedAt?: string | null;
  orderStatus?: string;
  receivedQty?: number;
}
/** The garments of the job, and of each of its colours. */
export interface Garments { qty: number; colours: { name: string; qty: number }[] }

export const UNITS = ['pcs', 'cone', 'm', 'yds', 'roll', 'kg', 'gross', 'set'];
const N = (v: unknown) => Number(v) || 0;
export const blankLine = (over: Partial<BomLine> = {}): BomLine => ({ name: '', colour: '', size: '', spec: '', supplier: '', imported: false, forColour: '', unit: 'pcs', perPc: '1', wastePct: '3', typedQty: '', ...over });

export function garmentsOf(style: { quantity: number; breakdowns?: { color: string; qty: number }[] }): Garments {
  const by = new Map<string, number>();
  for (const b of style.breakdowns ?? []) by.set(b.color, (by.get(b.color) ?? 0) + b.qty);
  return { qty: style.quantity, colours: [...by].map(([name, qty]) => ({ name, qty })) };
}

/** A saved line, or one of the buyer's common items, as the form shows it. */
export function toLine(l: any): BomLine {
  const each = N(l.perPc);
  return blankLine({
    ...(l.id ? { id: l.id } : {}), name: l.name || '', colour: l.colour || '', size: l.size || '', spec: l.spec || '', supplier: l.supplier || '', imported: Boolean(l.imported), forColour: l.forColour || '', unit: l.unit || 'pcs',
    perPc: each ? String(each) : '', wastePct: String(N(l.wastePct)), typedQty: !each && N(l.requiredQty) ? String(N(l.requiredQty)) : '',
    orderStatus: l.orderStatus, orderedAt: l.orderedAt, receivedQty: N(l.receivedQty),
  });
}

/** The garments an item goes on. A colour that the job does not have any more counts nothing. */
export const garmentsFor = (l: Pick<BomLine, 'forColour'>, g: Garments) => (l.forColour ? g.colours.find((c) => c.name === l.forColour)?.qty ?? 0 : g.qty);
/** Required = garments x per piece x (1 + extra %), the same as the server works out (checklistNeed in merch.rules.ts). */
export function requiredOf(l: Pick<BomLine, 'forColour' | 'perPc' | 'wastePct' | 'unit' | 'typedQty'>, g: Garments): number {
  if (N(l.perPc) <= 0) return N(l.typedQty);
  const raw = garmentsFor(l, g) * N(l.perPc) * (1 + N(l.wastePct) / 100) / (l.unit === 'gross' ? 144 : 1); // a gross is 144 pieces
  return l.unit === 'pcs' || l.unit === 'set' ? Math.max(0, Math.ceil(raw - 1e-6)) : Math.round(raw * 100) / 100;
}

/** The factory's usual extra % for this item, worked out for every colour by its own pieces. An item it does not know counts as a sewing item. */
export function extraOf(l: Pick<BomLine, 'name' | 'forColour'>, g: Garments): string {
  const colours = l.forColour || !g.colours.length ? [garmentsFor(l, g)] : g.colours.map((c) => c.qty);
  return String(usualExtraOf(l.name, colours) ?? usualExtraOf('Zipper', colours) ?? 3);
}
/** A change of the item or its colour also changes the extra %, as long as nobody typed another one. */
export function changed(l: BomLine, x: Partial<BomLine>, g: Garments): BomLine {
  const next = { ...l, ...x }, usual = l.wastePct === '' || l.wastePct === extraOf(l, g);
  return x.wastePct === undefined && usual && (next.name !== l.name || next.forColour !== l.forColour) ? { ...next, wastePct: extraOf(next, g) } : next;
}

export const usedLines = (lines: BomLine[]) => lines.filter((l) => l.name.trim());
export function lineProblem(l: BomLine, g: Garments): string {
  if (l.forColour && !g.colours.some((c) => c.name === l.forColour)) return `the job has no colour ${l.forColour}`;
  return requiredOf(l, g) > 0 ? '' : 'quantity missing';
}
export const toBody = (lines: BomLine[]) => ({
  lines: usedLines(lines).map((l) => ({ ...(l.id ? { id: l.id } : {}), name: l.name.trim(), colour: l.colour.trim(), size: l.size.trim(), spec: l.spec.trim(), supplier: l.supplier.trim(), imported: l.imported, forColour: l.forColour, unit: l.unit, perPc: N(l.perPc), wastePct: N(l.wastePct), ...(N(l.perPc) ? {} : { requiredQty: N(l.typedQty) }) })),
});

/** Thread and zippers: one row for every garment colour, with the pieces of that colour. */
export const perColour = (l: BomLine, g: Garments): BomLine[] => g.colours.map((c, i) => changed(i ? blankLine({ ...l, id: undefined }) : l, { forColour: c.name, colour: c.name }, g));
/** The list of another job, usually an earlier lot or a like style. A colour of that job is not a colour of this one. */
export const copied = (lines: any[], g: Garments): BomLine[] => lines.map((x) => {
  const { id: _id, orderStatus: _o, orderedAt: _a, receivedQty: _r, ...l } = toLine(x), known = !l.forColour || g.colours.some((c) => c.name === l.forColour);
  // A quantity typed for the other job is not the quantity of this one.
  return { ...l, typedQty: '', ...(known ? {} : { forColour: '', colour: l.colour === l.forColour ? '' : l.colour }) };
});

const UNIT_OF: Record<string, string> = { PCS: 'pcs', CONES: 'cone', METER: 'm', YARDS: 'yds', ROLL: 'roll', KG: 'kg', GROSS: 'gross' };
const letters = (s: string) => s.toLowerCase().replace(/\b\d{2}-\d{4}\s*(tcx|tpg|tpx)?/g, '').replace(/[^a-z0-9]/g, '');
/** The merchandiser's own Excel sheet in the form. A quantity that is not a whole number of pieces per garment stays as typed. */
export function fromExcel(list: ExcelList, g: Garments): BomLine[] {
  const of = list.orderQty || g.qty;
  return list.items.map((it) => {
    const colour = g.colours.find((c) => it.colour && letters(c.name) === letters(it.colour)), own = colour && g.colours.length > 1 && it.baseQty > 0 && it.baseQty % colour.qty === 0 && it.baseQty % of !== 0;
    const pieces = own ? colour.qty : of, each = it.perPc || (it.baseQty > 0 && pieces > 0 && it.baseQty % pieces === 0 ? it.baseQty / pieces : 0), counted = each > 0 && (own || it.garments === undefined || it.garments === of);
    return blankLine({ name: it.name, colour: it.colour, size: it.size || (it.metres ? `${it.metres} m` : ''), supplier: it.supplier, imported: it.imported, forColour: own && counted ? colour.name : '', unit: UNIT_OF[it.unit] ?? 'pcs', perPc: counted ? String(each) : '', wastePct: String(Math.max(0, it.extra)), typedQty: !counted && it.qty ? String(it.qty) : '' });
  });
}

/** What stands above the table, on the paper and in the Excel file. */
export interface BomHead { buyer: string; job: string; style: string; styleName: string; garment: string; po: string; fabric: string; print: string; ship: string; merchandiser: string; /** YYYY-MM-DD */ updated: string }
/** Filled in by hand on the paper, as on the factory's own form. */
export const CHECKS = ['Fit sample', 'Size set sample', 'PP sample', 'Shipping sample', 'Fabric delivery', 'Approval trim card', 'Fabric test report', 'Mini marker', 'Copy of PP meeting'];
