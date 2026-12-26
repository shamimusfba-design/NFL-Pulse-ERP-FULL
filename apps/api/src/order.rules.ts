/**
 * Order entry rules (pure functions, no database). One order: buyer → styles → POs (number, pcs, CCD) with colour × size on the style.
 * Nothing is filled in for the user: a missing PO number, date or quantity is an error. Covered by order.rules.spec.ts.
 */
import { BreakdownRow, cleanBreakdown, FabricPart, finishFabricKg } from './merch/merch.rules';
import { isDay } from './production/production.rules';

/** One destination of a PO, as the buyer's sheet gives it. */
export type DeliveryInput = { lineNo?: number; destination: string; qty: number; ccd?: string; cancelDate?: string; port?: string; transport?: string; terms?: string; pack?: string; polybag?: boolean; boxes?: number; perBox?: number; cells?: { color: string; size: string; qty: number }[] };
export type PoInput = { id?: string; poNumber: string; totalQty: number; ccd: string; shipmentDate?: string; cancelDate?: string; referenceType?: string; destination?: string; market?: string; metadata?: Record<string, unknown>; breakdowns?: BreakdownRow[]; deliveries?: DeliveryInput[] };
export type StyleInput = { styleNo: string; itemDescription?: string; itemImageUrl?: string; backImageUrl?: string; /** the garment has a print on its back */ backPrint?: boolean; /** a top and bottom set: the pictures above are the top */ topBottom?: boolean; bottomImageUrl?: string; bottomBackImageUrl?: string; bottomBackPrint?: boolean; printEmbType?: string; fobPrice?: number; quantity: number; collection?: string; season?: string; metadata?: Record<string, unknown>; breakdowns: BreakdownRow[]; pos: PoInput[] };
const text = (v?: string | null) => String(v || '').trim().replace(/\s+/g, ' '), pcs = (v: number) => v.toLocaleString('en-US'), sum = (l: { totalQty: number }[]) => l.reduce((a, p) => a + p.totalQty, 0);
const day = (v: string | undefined, what: string) => { const d = String(v || '').slice(0, 10); if (!isDay(d) || d < '2015-01-01' || d > '2045-12-31') throw new Error(`${what}: enter a date`); return d; };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The destinations add up to the PO, and the colour × size of a destination to the destination. */
function cleanDeliveries(po: string, list: DeliveryInput[] | undefined, qty: number): DeliveryInput[] | undefined {
  if (!list?.length) return undefined;
  const out = list.map((d, i) => {
    const destination = text(d.destination), name = `${po} · destination ${i + 1}`, date = (v: string | undefined, what: string) => (v ? day(v, `${name} ${what}`) : undefined);
    if (!destination || !Number.isInteger(d.qty) || d.qty < 1) throw new Error(`${name}: enter the name and the pcs`);
    if (d.cells?.length && d.cells.reduce((n, c) => n + c.qty, 0) !== d.qty) throw new Error(`${name}: colour and size do not add up to ${pcs(d.qty)} pcs`);
    return { ...d, lineNo: i + 1, destination, ccd: date(d.ccd, 'CCD'), cancelDate: date(d.cancelDate, 'cancel date') };
  });
  const total = out.reduce((n, d) => n + d.qty, 0);
  if (total !== qty) throw new Error(`${po}: the destinations have ${pcs(total)} pcs, the PO has ${pcs(qty)} pcs`);
  return out;
}

/** POs of one style: every one with its number, pcs and CCD. */
export function cleanPos(style: string, pos: PoInput[]): PoInput[] {
  if (!pos.length) throw new Error(`${style}: add at least one PO`);
  const out = pos.map((p, i) => {
    const poNumber = text(p.poNumber), name = `${style} · PO ${poNumber || i + 1}`;
    if (!poNumber) throw new Error(`${name}: enter the PO number`);
    if (!Number.isInteger(p.totalQty) || p.totalQty < 1) throw new Error(`${name}: enter the pcs`);
    const ccd = day(p.ccd, `${name} CCD`);
    return { ...p, poNumber, ccd, shipmentDate: p.shipmentDate ? day(p.shipmentDate, `${name} shipment`) : undefined, cancelDate: p.cancelDate ? day(p.cancelDate, `${name} cancel date`) : undefined, destination: text(p.destination) || undefined, market: text(p.market) || undefined, deliveries: cleanDeliveries(name, p.deliveries, p.totalQty) };
  });
  const twice = out.find((p, i) => out.some((o, j) => j < i && same(o.poNumber, p.poNumber)));
  if (twice) throw new Error(`${style}: PO ${twice.poNumber} is written twice`);
  return out;
}

/** Checks a whole order. Colour and size may come later; when they are given, they must add up. */
export function cleanOrder(styles: StyleInput[]): StyleInput[] {
  if (!styles.length) throw new Error('Add at least one style');
  const out = styles.map((s, i) => {
    const styleNo = text(s.styleNo); if (!styleNo) throw new Error(`Style ${i + 1}: enter the style number`);
    const pos = cleanPos(styleNo, s.pos), total = sum(pos);
    if (total !== s.quantity) throw new Error(`${styleNo}: the POs have ${pcs(total)} pcs, the style has ${pcs(s.quantity)} pcs`);
    const table = (rows: BreakdownRow[] | undefined, qty: number, name: string) => { if (!rows?.some((r) => r.qty)) return []; try { return cleanBreakdown(rows, qty); } catch (e: any) { throw new Error(`${name}: ${e.message}`); } };
    const breakdowns = table(s.breakdowns, total, styleNo);
    for (const p of pos) p.breakdowns = pos.length === 1 && breakdowns.length ? breakdowns : table(p.breakdowns, p.totalQty, `${styleNo} · PO ${p.poNumber}`);
    return { ...s, styleNo, itemDescription: text(s.itemDescription) || undefined, quantity: total, pos, breakdowns: breakdowns.length ? breakdowns : sumBreakdowns(pos) };
  });
  const twice = out.find((s, i) => out.some((o, j) => j < i && same(o.styleNo, s.styleNo)));
  if (twice) throw new Error(`Style ${twice.styleNo} is written twice. Put its POs under one style`);
  return out;
}
/** Colour × size of the style from its POs, when every PO has its own. */
export function sumBreakdowns(pos: { breakdowns?: BreakdownRow[] }[]): BreakdownRow[] {
  if (!pos.length || pos.some((p) => !p.breakdowns?.length)) return [];
  const m = new Map<string, BreakdownRow>();
  for (const r of pos.flatMap((p) => p.breakdowns!)) { const k = `${r.color.toLowerCase()}|${r.size}`, x = m.get(k); if (x) x.qty += r.qty; else m.set(k, { color: r.color, colorCode: r.colorCode, size: r.size, qty: r.qty, ...(r.ean ? { ean: r.ean } : {}) }); }
  return [...m.values()];
}

// ---------- pictures ----------
/** Only a picture that was uploaded to the ERP itself, see uploads.ts. */
export const PICTURE = /^\/api\/uploads\/items\/[a-f0-9-]+\.(jpg|png|webp)$/;
/** The front is always needed, the back only with a print on it; a top and bottom set needs both for its bottom too. A job from the factory's reports was not entered here, so nothing is asked for it. */
export const pictureOf = (s: { imageUrl?: string | null; backImageUrl?: string | null; backPrint?: boolean; topBottom?: boolean; bottomImageUrl?: string | null; bottomBackImageUrl?: string | null; bottomBackPrint?: boolean }, entered: boolean) =>
  (!s.imageUrl ? (entered || s.backPrint || s.topBottom ? 'FRONT_DUE' : null) : s.topBottom && !s.bottomImageUrl ? 'BOTTOM_DUE' : (s.backPrint && !s.backImageUrl) || (s.topBottom && s.bottomBackPrint && !s.bottomBackImageUrl) ? 'BACK_DUE' : 'ADDED');

// ---------- changing the POs of a running job ----------
export type PoNow = { id: string; poNumber: string; totalQty: number; ccd: string | null; destination?: string | null; market?: string | null; allocated: number };
export type PoChange = { po: string; what: 'ADDED' | 'REMOVED' | 'NUMBER' | 'QTY' | 'CCD' | 'DESTINATION'; from: string | number | null; to: string | number | null };
/** What is different, in the words of the history. A PO that production lots use cannot go below them. */
export function poChanges(now: PoNow[], next: PoInput[]): PoChange[] {
  const out: PoChange[] = [], by = new Map(next.filter((p) => p.id).map((p) => [p.id!, p]));
  for (const p of next) if (p.id && !now.some((o) => o.id === p.id)) throw new Error('The POs were changed by someone else. Open the job again');
  for (const o of now) {
    const p = by.get(o.id);
    if ((p?.totalQty ?? 0) < o.allocated) throw new Error(`PO ${o.poNumber}: ${pcs(o.allocated)} pcs are in production lots. Cancel the lots first`);
    if (!p) { out.push({ po: o.poNumber, what: 'REMOVED', from: o.totalQty, to: null }); continue; }
    if (p.poNumber !== o.poNumber) out.push({ po: p.poNumber, what: 'NUMBER', from: o.poNumber, to: p.poNumber });
    if (p.totalQty !== o.totalQty) out.push({ po: p.poNumber, what: 'QTY', from: o.totalQty, to: p.totalQty });
    if (p.ccd !== o.ccd) out.push({ po: p.poNumber, what: 'CCD', from: o.ccd, to: p.ccd });
    if ((p.destination || '') !== (o.destination || '')) out.push({ po: p.poNumber, what: 'DESTINATION', from: o.destination || null, to: p.destination || null });
  }
  for (const p of next) if (!p.id) out.push({ po: p.poNumber, what: 'ADDED', from: null, to: p.totalQty });
  return out;
}
export const firstCcd = (l: { ccd?: string | null }[]) => (l.map((p) => p.ccd).filter(Boolean) as string[]).sort()[0] || null;

/** Consumption per dozen stays the same, so the fabric and the trims of a changed quantity can be worked out. */
export const fabricFor = (parts: FabricPart[] | undefined, qty: number, colours: { colour: string; qty: number }[] = []) => (parts?.length ? finishFabricKg(parts, qty, colours) : null);

// ---------- job numbers ----------
const LOT = /^(\d+)(st|nd|rd|th)?$/i;
export const baseOf = (jobNo: string) => jobNo.match(/\d{4,6}/)?.[0] || '';
/** "2" and "2ND" are both the lot "2nd". */
export function lotName(v: string) {
  const m = text(v).match(LOT), k = Number(m?.[1]);
  if (!k) throw new Error('Lot must be like 2nd or 3rd');
  const r = k % 100; return k + (r >= 11 && r <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[k % 10] || 'th');
}
