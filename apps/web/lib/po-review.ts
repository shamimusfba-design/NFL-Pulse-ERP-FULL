/** An order that was read from the buyer's file, put in order for the review: one summary, one list per subject, nothing twice. */
import { cellTotal, formTotal, formValue, rowTotal, setPerPo, StyleForm, styleUsed } from './order-entry';
import { Delivery, PoSheet, StyleSheet } from './po-sheet';

export type SheetPo = { key: string; poNumber: string; qty: number; sheet?: PoSheet; deliveries?: Delivery[] };
export type SheetStyle = { styleNo: string; sheet?: StyleSheet; pos: SheetPo[] };
const N = (v: unknown) => Number(String(v ?? '').replace(/,/g, '')) || 0;

/** The destinations of a PO whose pcs were changed are left out: their split is wrong. */
export const sheetStyles = (styles: StyleForm[]): SheetStyle[] => styles.filter(styleUsed).map((s, i) => ({
  styleNo: s.styleNo || `Style ${i + 1}`, sheet: s.more?.metadata?.sheet,
  pos: s.pos.map((p, k) => ({ key: p.key, poNumber: p.poNumber || `PO ${k + 1}`, qty: N(p.qty), sheet: p.more?.metadata?.sheet, deliveries: p.more?.deliveries && p.more.fileQty === N(p.qty) ? p.more.deliveries : undefined })),
}));

export function jobHead(styles: StyleForm[]) {
  const pos = styles.flatMap((s) => s.pos), days = pos.map((p) => p.ccd).filter(Boolean).sort();
  return { pos: pos.length, qty: formTotal(styles), value: formValue(styles), first: days[0] || '', last: days[days.length - 1] || '' };
}
/** The pcs of every colour, over all sizes and POs of the style. */
export function colourTotals(styles: StyleForm[]): { styleNo: string; color: string; code: string; qty: number }[] {
  return styles.flatMap((s) => (s.perPo ? setPerPo(s, false).cells : s.cells).rows.map((r) => ({ styleNo: s.styleNo, color: r.color, code: r.code, qty: rowTotal(r) })).filter((r) => r.qty));
}

const names = (l: string[], all: number, word: string) => (l.length === all && all > 1 ? `All ${word}` : l.length > 4 ? `${l.length} ${word}` : l.join(', '));
/** Rows that several styles have in common are one row. */
export function sharedRows<T>(styles: SheetStyle[], pick: (s: SheetStyle) => T[] | undefined): { of: string; row: T }[] {
  const m = new Map<string, { of: string[]; row: T }>();
  for (const s of styles) for (const row of pick(s) || []) { const k = JSON.stringify(row), x = m.get(k); if (!x) m.set(k, { of: [s.styleNo], row }); else if (!x.of.includes(s.styleNo)) x.of.push(s.styleNo); }
  return [...m.values()].map((x) => ({ of: names(x.of, styles.length, 'styles'), row: x.row }));
}

const ORDER = ['Category', 'Made for', 'Description', 'Knit', 'Yarn count', 'Certificate', 'HS code', 'Order type', 'Issuer', 'Payment', 'Poly bag', 'Over shipment', 'Ordered', 'Changed'];
export type Fact = { name: string; value: string; day?: boolean };
const styleFacts = ({ sheet: s = {} }: SheetStyle): Fact[] => [['Category', s.category], ['Made for', s.gender], ['Description', s.description?.join(', ')], ['Knit', s.knit], ['Yarn count', s.yarnCount], ['Certificate', s.certificate], ['HS code', s.hsCode], ...(s.details || []).map((d) => [d.name, d.value])].flatMap(([name, value]) => (value ? [{ name: name!, value }] : []));
const poFacts = ({ sheet: s = {} }: SheetPo): Fact[] => [
  ...[['Order type', s.orderType], ['Issuer', s.issuer], ['Payment', s.payment], ['Poly bag', s.polybag], ['Over shipment', s.overShip]].flatMap(([name, value]) => (value ? [{ name: name!, value }] : [])),
  ...[['Ordered', s.orderDate], ['Changed', s.changedDate]].flatMap(([name, value]) => (value ? [{ name: name!, value, day: true }] : [])),
];
/** One row for each fact and value, with the styles or POs that it is for. Rows of the same name stand together. */
export function factRows(styles: SheetStyle[]): (Fact & { of: string })[] {
  const pos = styles.flatMap((s) => s.pos), out: (Fact & { of: string })[] = [];
  const add = <T,>(list: T[], facts: (x: T) => Fact[], name: (x: T) => string, word: string) => {
    const m = new Map<string, Fact & { who: string[] }>();
    for (const x of list) for (const f of facts(x)) { const k = `${f.name}|${f.value}`, r = m.get(k); if (r) r.who.push(name(x)); else m.set(k, { ...f, who: [name(x)] }); }
    const rows = [...m.values()], order = [...new Set([...ORDER, ...rows.map((r) => r.name)])];
    for (const n of order) for (const { who, ...f } of rows.filter((r) => r.name === n)) out.push({ ...f, of: names(who, list.length, word) });
  };
  add(styles, styleFacts, (s) => s.styleNo, 'styles'); add(pos, poFacts, (p) => p.poNumber, 'POs');
  return out;
}
export const noteTexts = (styles: SheetStyle[]) => [...new Set(styles.flatMap((s) => s.pos.map((p) => p.sheet?.notes || '')).filter(Boolean))];
export const placeRows = (styles: SheetStyle[]) => styles.flatMap((s) => s.pos.flatMap((p) => (p.deliveries || []).map((d) => ({ styleNo: s.styleNo, po: p.poNumber, d }))));

/** What the sections will need and the file does not say, with the section that has to ask for it. */
export function notInFile(styles: StyleForm[]): string[] {
  const used = styles.filter(styleUsed), sheet = (s: StyleForm): StyleSheet => s.more?.metadata?.sheet || {}, some = (no: (s: StyleForm) => boolean) => used.some(no);
  const first = (s: StyleForm) => sheet(s).fabrics?.[0];
  const list: [string, boolean][] = [
    ['Price (Merchandising)', some((s) => !N(s.fob))], ['CCD (Planning)', some((s) => s.pos.some((p) => !p.ccd))], ['Colour and size (Cutting)', some((s) => !cellTotal(s.cells) && !s.pos.some((p) => cellTotal(p.cells)))],
    ['Fabric (CAD)', some((s) => !first(s)?.fabric)], ['Composition (CAD)', some((s) => !first(s)?.composition)], ['GSM (CAD)', some((s) => !first(s)?.gsm)], ['Labels and trims (Trims)', some((s) => !sheet(s).trims?.length)],
    ['Boxes (Packing)', some((s) => s.pos.some((p) => !p.more?.deliveries?.some((d: Delivery) => d.boxes)))], ['EAN (Packing)', some((s) => !s.more?.eans)], ['Measurements (Technical)', some((s) => !sheet(s).measures?.length)],
  ];
  return list.filter(([, no]) => no).map(([t]) => t);
}
