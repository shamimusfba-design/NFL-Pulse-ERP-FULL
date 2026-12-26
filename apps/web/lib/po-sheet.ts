/** What a buyer's PO sheet says besides style, PO and colour × size: fabrics, labels, destinations. Where the ERP starts with it instead of an empty form. */
import type { CadPart } from './cad';

export type SheetFabric = { part: string; fabric?: string; composition?: string; gsm?: number; note?: string };
export type SheetTrim = { name: string; ref?: string; supplier?: string; qty?: number; unit?: string };
export type SheetMeasures = { garment: string; rows: { point: string; tol?: number; spec: Record<string, number> }[] };
export type StyleSheet = { details?: { name: string; value: string }[]; measures?: SheetMeasures[]; gender?: string; category?: string; hsCode?: string; knit?: string; yarnCount?: string; certificate?: string; description?: string[]; fabrics?: SheetFabric[]; trims?: SheetTrim[]; /** the pcs that the trims quantities are for */ forQty?: number };
export type PoSheet = { orderType?: string; issuer?: string; orderDate?: string; changedDate?: string; payment?: string; polybag?: string; overShip?: string; warehouseDate?: string; inStoreDate?: string; transport?: string; port?: string; terms?: string; notes?: string };
export type Delivery = { lineNo?: number; destination: string; qty: number; ccd?: string | null; cancelDate?: string | null; port?: string | null; transport?: string | null; terms?: string | null; pack?: string | null; polybag?: boolean | null; boxes?: number | null; perBox?: number | null; cells?: { color: string; size: string; qty: number }[] | null };

/** CAD gets the cloth of every part; the consumption is its own work. */
export const cadLines = (fabrics: SheetFabric[] | undefined): CadPart[] => (fabrics || []).map((f) => ({ part: /^(shell|main fabric)$/i.test(f.part) ? 'Body' : f.part, fabric: f.fabric, comp: f.composition, gsm: f.gsm, consKgDz: 0 }));

/** Technical gets the measurement chart in its size set; the garment side stays empty. */
export function measureLines(list: SheetMeasures[] | undefined) {
  const seen = new Set<string>();
  return (list || []).flatMap((m) => m.rows.map((r) => {
    const point = seen.has(r.point.toLowerCase()) ? `${r.point}, ${m.garment}`.slice(0, 80) : r.point; seen.add(point.toLowerCase());
    return { point, tol: r.tol ? String(r.tol) : '', spec: Object.fromEntries(Object.entries(r.spec).map(([k, v]) => [k, String(v)])), got: {} as Record<string, string> };
  }));
}

// ---------- trims ----------
const KINDS: RegExp[] = [/care|wash/, /main.*label|woven label/, /size(?!r)/, /hang\s*tag|main tag/, /barcode|price/, /yellow/, /oeko/, /flag/, /zip/, /button/, /drawstring|drawcord/];
const kinds = (name: string) => KINDS.flatMap((k, i) => (k.test(name.toLowerCase()) ? [i] : []));
/** "Label/hangtag" says nothing, its number may: KID-CARE-MAIN is a care label. */
const kindsOfTrim = (t: SheetTrim) => { const by = /^label\s*\/\s*hang\s*tag$/i.test(t.name) ? kinds(t.ref || '') : []; return by.length ? by : kinds(t.name); };
type Line = { name: string; spec: string; unit: string; perPc: string; wastePct: string };
const round = (v: number, d: number) => String(Math.round(v * 10 ** d) / 10 ** d);
/** 4,200 stickers for 2,000 pcs are 2 per garment and 5% extra. */
function need(qty: number, of: number, pieces: boolean) {
  const each = qty / of, whole = Math.max(1, Math.floor(each + 1e-9)), extra = (each / whole - 1) * 100;
  return pieces && extra >= 0 && extra <= 25 ? { perPc: String(whole), wastePct: round(extra, 1) } : { perPc: round(each, 4), wastePct: '0' };
}
/** The common items of the buyer with the label numbers, suppliers and quantities of the PO sheet. What the list does not have is added. */
export function withSheet<T extends Line>(items: T[], sheet?: StyleSheet): (T | Line)[] {
  const got = new Map<T | Line, SheetTrim[]>(), out: (T | Line)[] = items.map((i) => ({ ...i }));
  for (const t of sheet?.trims || []) {
    const k = kindsOfTrim(t);
    let line = k.length ? out.find((i) => kinds(i.name).some((x) => k.includes(x))) : out.find((i) => i.name.toLowerCase() === t.name.toLowerCase());
    if (!line) { line = { name: t.name, spec: '', unit: /met/i.test(t.unit || '') ? 'm' : 'pcs', perPc: t.qty ? '' : '1', wastePct: '3' }; out.push(line); }
    got.set(line, [...(got.get(line) || []), t]);
  }
  for (const [line, l] of got) {
    // The name is written only where one item stands for different labels.
    const named = new Set(l.map((t) => kindsOfTrim(t).filter((k) => kinds(line.name).includes(k)).join())).size > 1;
    line.spec = [...new Set(l.map((t) => [named ? t.name : '', t.ref, t.supplier && `· ${t.supplier}`].filter(Boolean).join(' ')))].filter(Boolean).join('; ').slice(0, 200);
    const kindsOf = new Set(l.map((t) => kindsOfTrim(t).join())), one = kindsOf.size === 1 ? l : [], qty = one.reduce((n, t) => n + (t.qty || 0), 0);
    if (qty && sheet?.forQty) Object.assign(line, need(qty, sheet.forQty, line.unit === 'pcs'));
  }
  return out;
}

// ---------- destinations ----------
/** One row per place and date; its packs are added up. */
export function deliverySum(list: Delivery[]) {
  const m = new Map<string, Delivery & { boxes: number; packs: Delivery[] }>();
  for (const d of list) {
    const k = [d.destination, String(d.ccd || '').slice(0, 10)].join('|'), x = m.get(k);
    if (x) { x.qty += d.qty; x.boxes += d.boxes || 0; x.packs.push(d); } else m.set(k, { ...d, boxes: d.boxes || 0, packs: [d] });
  }
  return [...m.values()];
}
/** The sheet's destinations for the order: with another quantity their split is wrong, with a new CCD those of the old one move along. */
export function deliveriesFor(list: Delivery[] | undefined, was: { qty: number; ccd: string }, now: { qty: number; ccd: string }) {
  if (!list?.length || was.qty !== now.qty) return undefined;
  return list.map((d) => (d.ccd && d.ccd === was.ccd && now.ccd ? { ...d, ccd: now.ccd } : d));
}
