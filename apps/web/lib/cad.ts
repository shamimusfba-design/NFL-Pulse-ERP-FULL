/** Figures of the CAD screens, worked out from the consumption list. */
import { itemOf } from './garment-parts';
import { group } from './ie';
import { daysTo } from './merch';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { sum } from './yarn';
import { LIMIT } from './limits';

export type Marker = { lengthM: number; widthIn: number; pcs: number };
export type CadPart = { part: string; fabric?: string; comp?: string; gsm?: number; dia?: string; netKgDz?: number; wastePct?: number; consKgDz: number; colors?: string[]; marker?: Marker };
export type Colour = { colour: string; qty: number };
export type CadState = 'TODO' | 'RECHECK' | 'DONE' | 'IMPORTED';
export type CadRow = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; merchandiser: string | null; colors: number; pos: string[]; shipDate: string | null; shipped: number; state: CadState; note: string | null; askedOn: string | null; doneOn: string | null; doneBy: string | null; version: number;
  kgDz: number | null; finishKg: number | null; importedKg: number | null; fabric: string; gsm: number | null; usedKg: number; usedPcs: number; sheet: string | null; sheetKg: number | null; files: number;
};
const num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; }, r = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

// ---------- entry: the same formulas as the server, so the screen shows what will be saved ----------
export type Line = { part: string; fabric: string; comp: string; gsm: string; dia: string; net: string; waste: string; colors: string[]; byMarker: boolean; lengthM: string; widthIn: string; pcs: string };
export const EMPTY: Line = { part: '', fabric: '', comp: '', gsm: '', dia: '', net: '', waste: '', colors: [], byMarker: false, lengthM: '', widthIn: '', pcs: '' };
const s = (v: unknown) => (v === undefined || v === null || v === 0 ? '' : String(v));
export const toLine = (p: CadPart, colours: Colour[]): Line => ({ part: p.part, fabric: s(p.fabric), comp: s(p.comp), gsm: s(p.gsm), dia: s(p.dia), net: s(p.netKgDz ?? p.consKgDz), waste: s(p.wastePct), colors: colours.map((c) => c.colour).filter((c) => p.colors?.some((x) => x.toUpperCase() === c.toUpperCase())), byMarker: !!p.marker, lengthM: s(p.marker?.lengthM), widthIn: s(p.marker?.widthIn), pcs: s(p.marker?.pcs) });
export const netOf = (l: Line) => { if (!l.byMarker) return num(l.net); const pcs = num(l.pcs); return pcs ? r(((num(l.lengthM) * num(l.widthIn) * 0.0254 * num(l.gsm)) / 1000 / pcs) * 12, 4) : 0; };
export const grossOf = (l: Line) => r(netOf(l) * (1 + num(l.waste) / 100), 4);
/** Pieces of the order that use a part. */
export const pcsOf = (colors: string[] | undefined, colours: Colour[], qty: number) => { const all = sum(colours, (c) => c.qty); return !colors?.length || !all ? qty : (qty * sum(colours.filter((c) => colors.includes(c.colour)), (c) => c.qty)) / all; };
export const kgOf = (l: Line, colours: Colour[], qty: number) => r((pcsOf(l.colors, colours, qty) / 12) * grossOf(l), 1);
export const isUsed = (l: Line) => !!(l.part.trim() || num(l.net) || l.fabric.trim() || num(l.lengthM));
export const toPart = (l: Line) => ({ part: l.part, fabric: l.fabric, comp: l.comp, gsm: num(l.gsm), dia: l.dia, wastePct: num(l.waste), netKgDz: netOf(l), ...(l.colors.length ? { colors: l.colors } : {}), ...(l.byMarker ? { marker: { lengthM: num(l.lengthM), widthIn: num(l.widthIn), pcs: num(l.pcs) } } : {}) });

// ---------- list ----------
export const isShipped = (x: CadRow) => x.shipped > 0 && x.shipped >= (x.qty * LIMIT.doneShare) / 100;
export const isPassed = (x: CadRow, today: string) => !isShipped(x) && !!x.shipDate && x.shipDate < today;
/** Work lists hold only the styles that still have their shipment in front of them. */
export const isComing = (x: CadRow, today: string) => !isShipped(x) && !isPassed(x, today);
export const isDue = (x: CadRow) => x.state === 'TODO' || x.state === 'RECHECK';
export const waitDays = (x: CadRow, today: string) => (isDue(x) && x.askedOn ? daysTo(today, x.askedOn) : null);
export const usedKgDz = (x: CadRow) => (x.usedPcs ? (x.usedKg * 12) / x.usedPcs : null);
/** Fabric that cutting used against the consumption, in percent. */
export const overPct = (x: CadRow) => { const u = usedKgDz(x); return u !== null && x.kgDz ? r((u / x.kgDz - 1) * 100, 1) : null; };
export type Need = 'todo' | 'recheck' | 'late' | 'none' | 'sheet' | 'over' | 'file';
export const NEED: Record<Need, string> = { todo: 'To do', recheck: 'Check again', get late() { return `Waiting more than ${LIMIT.cadDays} days`; }, none: 'Old job without consumption', sheet: 'Fabric sheet has the old kg', get over() { return `Cutting uses ${LIMIT.cadOver}% more`; }, file: 'No pattern or marker file' };
export const NEEDS = Object.keys(NEED) as Need[];
export function needs(x: CadRow, n: Need, today: string): boolean {
  if (n === 'over') return (overPct(x) ?? 0) > LIMIT.cadOver;
  if (!isComing(x, today)) return false;
  if (n === 'todo') return x.state === 'TODO';
  if (n === 'recheck') return x.state === 'RECHECK';
  if (n === 'late') return (waitDays(x, today) ?? 0) > LIMIT.cadDays;
  if (n === 'none') return x.state === 'IMPORTED';
  if (n === 'file') return x.state === 'DONE' && !x.files;
  return x.state === 'DONE' && (x.sheet === 'SENT' || x.sheet === 'DONE') && !!x.sheetKg && Math.abs((x.finishKg || 0) - x.sheetKg) > Math.max(1, x.sheetKg * 0.01);
}
export const near = (x: CadRow, today: string) => { const d = daysTo(x.shipDate, today); return d !== null && d >= 0 && d <= LIMIT.cadNear; };
export const cadTone = (x: CadRow, today: string): Tone => (x.state === 'DONE' ? 'done' : x.state === 'IMPORTED' ? '' : needs(x, 'late', today) || near(x, today) ? 'due' : 'mid');
export const STATE_TEXT: Record<CadState, string> = { TODO: 'To do', RECHECK: 'Check again', DONE: 'Confirmed', IMPORTED: 'Not asked' };

/** In these lists the "line" of the shared filter is the state. */
const rowOf = (x: CadRow): Filterable & { row: CadRow } => ({ jobNo: x.jobNo, buyer: x.buyer, styleNo: x.styleNo, ccd: x.shipDate, merchandiser: x.merchandiser, lineId: STATE_TEXT[x.state], lineName: STATE_TEXT[x.state], color: [x.item, x.fabric, ...x.pos].filter(Boolean).join(' '), row: x });
export const cadPool = (rows: CadRow[]): Filterable[] => rows.map(rowOf);
export const cutCad = (rows: CadRow[], f: QualityFilter) => filterQuality(rows.map(rowOf), f).map((x) => x.row);
export const byUrgent = (a: CadRow, b: CadRow) => (a.shipDate || '9').localeCompare(b.shipDate || '9') || (a.askedOn || '9').localeCompare(b.askedOn || '9');

export type Tile = { name: string; styles: number; todo: number; late: number; done: number; kg: number };
const tile = (name: string, l: CadRow[], today: string): Tile => ({ name, styles: l.length, todo: l.filter(isDue).length, late: l.filter((x) => cadTone(x, today) === 'due').length, done: l.filter((x) => x.state === 'DONE').length, kg: sum(l, (x) => x.finishKg || 0) });
/** Buyers with work at CAD first, the biggest pile on top. Old jobs that nobody asked for are left out. */
export const buyerTiles = (rows: CadRow[], today: string) => [...group(rows.filter((x) => x.state !== 'IMPORTED'), (x) => x.buyer)].map(([k, l]) => tile(k, l, today)).sort((a, b) => b.todo - a.todo || b.kg - a.kg || a.name.localeCompare(b.name));
export const merchTiles = (rows: CadRow[], today: string) => [...group(rows.filter(isDue), (x) => x.merchandiser || 'No merchandiser')].map(([k, l]) => tile(k, l, today)).sort((a, b) => b.todo - a.todo || a.name.localeCompare(b.name));

/** Average kg per dozen by the pieces of the order. */
export const avgKgDz = (rows: CadRow[]) => { const l = rows.filter((x) => x.kgDz), q = sum(l, (x) => x.qty); return q ? r(sum(l, (x) => x.kgDz! * x.qty) / q, 3) : null; };
/** Fabric used against the consumption of the same pieces. */
export function useAgainst(rows: CadRow[]) {
  const l = rows.filter((x) => x.usedPcs && x.kgDz), used = sum(l, (x) => x.usedKg), due = sum(l, (x) => (x.kgDz! * x.usedPcs) / 12);
  return { used, due, pct: due ? r((used / due - 1) * 100, 1) : null };
}
export type By = 'month' | 'buyer' | 'merch' | 'fabric' | 'person';
export type Report = Tile & { id: string; qty: number; avg: number | null; usedKg: number; dueKg: number; over: number | null; changed: number };
export function cadReport(rows: CadRow[], by: By, today: string): Report[] {
  const key = (x: CadRow) => (by === 'month' ? x.shipDate?.slice(0, 7) || 'none' : by === 'buyer' ? x.buyer : by === 'fabric' ? x.fabric || 'No consumption' : by === 'person' ? x.doneBy || 'Not confirmed' : x.merchandiser || 'No merchandiser');
  const out = [...group(rows, key)].map(([id, l]) => { const u = useAgainst(l); return { ...tile(id, l, today), id, qty: sum(l, (x) => x.qty), avg: avgKgDz(l), usedKg: u.used, dueKg: Math.round(u.due), over: u.pct, changed: l.filter((x) => x.version > 1).length }; });
  return out.sort((a, b) => (by === 'month' ? a.id.localeCompare(b.id) : b.kg - a.kg || b.styles - a.styles));
}

const TOPS = ['Body', 'Sleeve', 'Neck rib', 'Neck tape', 'Cuff', 'Bottom rib', 'Pocket', 'Contrast', 'Lining'], PANTS = ['Body', 'Waistband', 'Pocket', 'Cuff', 'Side panel', 'Bottom rib', 'Contrast', 'Lining'];
/** The fabric parts of an item, the same item as in Planning's print and embroidery list. An unknown item gets all of them. */
export function cadParts(desc?: string | null): string[] {
  const item = itemOf(desc);
  if (['Pant', 'Trouser', 'Legging', 'Shorts', 'Plazo', 'Skirt'].includes(item)) return PANTS;
  if (['Tank top', 'Vest'].includes(item)) return ['Body', 'Neck rib', 'Armhole rib', 'Neck tape', 'Bottom rib', 'Pocket', 'Contrast', 'Lining'];
  return item && !['Hoody', 'Jacket', 'Top & bottom', 'Suit', 'Romper', 'Overall'].includes(item) ? TOPS : [...new Set([...TOPS, 'Hood', ...PANTS])];
}
