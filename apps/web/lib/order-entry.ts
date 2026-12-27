/** The order entry form: styles, POs and colour × size as typed. Nothing is filled in for the user; the server checks the same rules again (order.rules.ts). */
import { isSet, Pictures } from './pictures';
import { deliveriesFor } from './po-sheet';
export type Cells = { sizes: string[]; rows: { color: string; code: string; qty: string[] }[] };
export type PoForm = { key: string; id?: string; poNumber: string; qty: string; ccd: string; destination: string; cells: Cells; /** what the buyer's file says and the form does not show */ more?: Record<string, any> };
export type StyleForm = { key: string; /** as typed; empty takes the suggestion (job-plan.ts) */ jobNo?: string; buyerId?: string; /** sub-brand whose quota the job takes */ quotaLineId?: string; /** chosen by hand; else the one of the sub-brand */ merchandiserId?: string; /** the garment has lace: CAD needs its consumption */ lace?: boolean; /** the buyer's files that it came from */ files?: string[]; styleNo: string; item: string; fob: string; perPo: boolean; cells: Cells; pos: PoForm[]; pictures?: Pictures; /** None, Print, Embroidery, Print + Embroidery */ print?: string; more?: Record<string, any> };
export type SizeRow = { color: string; colorCode?: string | null; size: string; qty: number; ean?: string | null };

let made = 0; const key = () => `k${++made}${Date.now().toString(36)}`;
const N = (v: unknown) => Number(String(v ?? '').replace(/,/g, '')) || 0, low = (v: string) => v.trim().toLowerCase(), pcs = (v: number) => v.toLocaleString('en-US');
export const SIZES = ['XS', 'S', 'M', 'L', 'XL'];
export const emptyCells = (sizes = SIZES): Cells => ({ sizes: [...sizes], rows: [{ color: '', code: '', qty: sizes.map(() => '') }] });
/** Another size set for the table. A size that has pcs already stays, so nothing typed is lost. */
export function withSizes(c: Cells, sizes: string[]): Cells {
  const up = (v: string) => v.trim().toUpperCase(), kept = c.sizes.filter((z, i) => !sizes.includes(up(z)) && c.rows.some((r) => N(r.qty[i]))), all = [...sizes, ...kept], at = all.map((z) => c.sizes.findIndex((x) => up(x) === up(z)));
  return { sizes: all, rows: c.rows.map((r) => ({ ...r, qty: at.map((i) => (i < 0 ? '' : r.qty[i] || '')) })) };
}
export const newPo = (): PoForm => ({ key: key(), poNumber: '', qty: '', ccd: '', destination: '', cells: emptyCells() });
export const newStyle = (): StyleForm => ({ key: key(), styleNo: '', item: '', fob: '', perPo: false, cells: emptyCells(), pos: [newPo()] });

// ---------- colour × size ----------
export const rowTotal = (r: { qty: string[] }) => r.qty.reduce((a, q) => a + N(q), 0);
export const cellTotal = (c: Cells) => c.rows.reduce((a, r) => a + rowTotal(r), 0);
export const toRows = (c: Cells): SizeRow[] => c.rows.flatMap((r) => r.qty.flatMap((q, i) => (N(q) ? [{ color: r.color.trim(), colorCode: r.code.trim(), size: (c.sizes[i] || '').trim().toUpperCase(), qty: N(q) }] : [])));
export function toCells(rows: SizeRow[]): Cells {
  if (!rows.length) return emptyCells();
  const sizes = [...new Set(rows.map((r) => r.size))], colors = [...new Set(rows.map((r) => r.color))];
  return { sizes, rows: colors.map((color) => { const own = rows.filter((r) => r.color === color); return { color, code: own[0].colorCode || '', qty: sizes.map((z) => String(own.find((r) => r.size === z)?.qty || '')) }; }) };
}
export function cellProblem(c: Cells): string {
  const seen = new Set<string>();
  for (const r of toRows(c)) {
    if (!r.color) return 'a colour name is missing'; if (!r.size) return 'a size name is missing';
    if (!Number.isInteger(r.qty) || r.qty < 0) return `${r.color} ${r.size} must be a whole number`;
    const k = `${low(r.color)}|${r.size}`; if (seen.has(k)) return `${r.color} ${r.size} is written twice`; seen.add(k);
  }
  return '';
}

const TOTAL = /^(grand |sub ?)?total/i;
const block = (text: string) => text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t').map((c) => c.trim()));
/** A block copied from Excel, pasted at a cell. Column -1 is the colour. A heading row gives the sizes; total rows and columns are left out. */
export function pasteCells(c: Cells, row: number, col: number, text: string): Cells | null {
  let b = block(text); if (b.length < 2 && b[0].length < 2) return null;
  let sizes = [...c.sizes], codes = false;
  if (col === -1) {
    b = b.filter((l) => !TOTAL.test(l[0] || ''));
    const head = b.length > 1 && /^(colou?rs?( name)?|shade|size|)$/i.test(b[0][0]) ? b.shift()! : null;
    codes = head ? /code|tcx|pantone/i.test(head[1] || '') : b.every((l) => l[1] && !/^[\d,. ]+$/.test(l[1]));
    if (head) { const from = codes ? 2 : 1, end = head.findIndex((h, i) => i >= from && TOTAL.test(h)); sizes = head.slice(from, end < 0 ? undefined : end).map((h) => h.toUpperCase()).filter(Boolean); }
  }
  const rows = (sizes.join() === c.sizes.join() ? c.rows : c.rows.map((r) => ({ ...r, qty: sizes.map((_, i) => r.qty[i] || '') }))).map((r) => ({ ...r, qty: [...r.qty] }));
  b.forEach((line, i) => {
    const r = (rows[row + i] ||= { color: '', code: '', qty: sizes.map(() => '') });
    line.forEach((v, j) => { const k = col + j - (codes && j > 1 ? 1 : 0); if (k === -1) r.color = v; else if (codes && j === 1) r.code = v; else if (k < sizes.length) r.qty[k] = v.replace(/,/g, ''); });
  });
  return { sizes, rows };
}

// ---------- POs ----------
/** 2026-11-02, 02-11-26, 2/11/2026 and 2-Nov-26 are all the same day. */
export function readDate(v: string): string {
  const t = v.trim(), ok = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : ''; };
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return ok(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/); if (m) return ok(+m[3], +m[2], +m[1]);
  m = t.match(/^(\d{1,2})[- /.]([a-z]{3})[a-z]*[- /.,]+(\d{2}|\d{4})$/i); const i = m ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) : -1;
  return m && i >= 0 && i % 3 === 0 ? ok(+m[3], i / 3 + 1, +m[1]) : '';
}
const FIELDS = ['poNumber', 'qty', 'ccd', 'destination'] as const;
export type PoField = (typeof FIELDS)[number];
export function pastePos<T extends Pick<PoForm, PoField>>(pos: T[], row: number, field: PoField, text: string, blank: () => T): T[] | null {
  const b = block(text); if (b.length < 2 && b[0].length < 2) return null;
  if (field === 'poNumber' && b.length > 1 && /^(po|order|market)\b/i.test(b[0][0]) && !/\d/.test(b[0].join(''))) b.shift();
  const out = pos.map((p) => ({ ...p })), from = FIELDS.indexOf(field);
  b.filter((l) => !TOTAL.test(l[0])).forEach((line, i) => { const p = (out[row + i] ||= blank()); line.forEach((v, j) => { const f = FIELDS[from + j]; if (f) p[f] = f === 'qty' ? v.replace(/,/g, '') : f === 'ccd' ? readDate(v) : v; }); });
  return out;
}
export const poTotal = (pos: { qty: string }[]) => pos.reduce((a, p) => a + N(p.qty), 0);
const poUsed = (p: PoForm) => Boolean(p.poNumber.trim() || p.qty || p.ccd || p.destination.trim() || cellTotal(p.cells));
/** What is still missing in a list of POs. */
export function poProblems(pos: Pick<PoForm, PoField>[]): string[] {
  const out: string[] = [], seen = new Set<string>();
  pos.forEach((p, i) => {
    const name = p.poNumber.trim() || `PO ${i + 1}`, miss = [!p.poNumber.trim() && 'PO number', (!Number.isInteger(N(p.qty)) || N(p.qty) < 1) && 'pcs', !p.ccd && 'CCD'].filter(Boolean);
    if (miss.length) out.push(`${name}: ${miss.join(', ')}`); if (p.poNumber.trim() && seen.has(low(p.poNumber))) out.push(`${name} is written twice`); seen.add(low(p.poNumber));
  });
  return out;
}

// ---------- the whole form ----------
/** Between one table for the style and one per PO nothing typed is lost: the table goes to the first PO, and the POs add up to the style. */
export function setPerPo(s: StyleForm, perPo: boolean): StyleForm {
  if (perPo) return { ...s, perPo, pos: s.pos.some((p) => cellTotal(p.cells)) || !cellTotal(s.cells) ? s.pos : s.pos.map((p, i) => (i ? p : { ...p, cells: s.cells })) };
  const m = new Map<string, SizeRow>(); for (const r of s.pos.flatMap((p) => toRows(p.cells))) { const k = `${low(r.color)}|${r.size}`, x = m.get(k); if (x) x.qty += r.qty; else m.set(k, { ...r }); }
  return { ...s, perPo, cells: m.size ? toCells([...m.values()]) : s.cells };
}
/** What Order Entry says of print and embroidery: there or not. Nothing ticked by anyone stays empty. */
export const hasPrint = (v: string | undefined, k: 'Print' | 'Embroidery') => (v || '').split(' + ').includes(k);
export const withPrint = (v: string | undefined, k: 'Print' | 'Embroidery', on: boolean) => (['Print', 'Embroidery'] as const).filter((x) => (x === k ? on : hasPrint(v, x))).join(' + ') || 'None';
export const styleUsed = (s: StyleForm) => Boolean(s.styleNo.trim() || s.item.trim() || s.pictures?.front || s.pictures?.back || s.fob || cellTotal(s.cells) || s.pos.some(poUsed));
const own = (s: StyleForm) => { const pos = s.pos.filter(poUsed); return { pos, split: s.perPo && pos.length > 1 }; };
export function problems(styles: StyleForm[]): string[] {
  const used = styles.filter(styleUsed), out: string[] = [], seen = new Set<string>();
  if (!used.length) return ['Enter a style'];
  used.forEach((s, i) => {
    const name = s.styleNo.trim() || `Style ${i + 1}`, { pos, split } = own(s), total = poTotal(pos), add = (t: string) => out.push(`${name}: ${t}`);
    if (!s.styleNo.trim()) add('style number'); else if (seen.has(low(s.styleNo))) add('written twice'); seen.add(low(s.styleNo));
    if (!pos.length) add('PO'); poProblems(pos).forEach(add);
    const check = (c: Cells, qty: number, of: string) => { const sum = cellTotal(c), bad = cellProblem(c); if (bad) add(bad); else if (sum && sum !== qty) add(`colour and size ${pcs(sum)} of ${pcs(qty)} pcs${of}`); };
    if (split) pos.forEach((p) => check(p.cells, N(p.qty), ` in ${p.poNumber || 'a PO'}`)); else check(s.cells, total, '');
  });
  return out;
}
export const formTotal = (styles: StyleForm[]) => styles.reduce((a, s) => a + poTotal(s.pos), 0);
/** The file may give a PO or market its own price. It counts as long as the price of the style is the one of the file. */
export const poPrice = (s: StyleForm, p: PoForm) => (N(s.fob) && N(s.fob) === N(s.more?.metadata?.pricePerItem) && N(p.more?.metadata?.pricePerItem)) || N(s.fob);
export const formValue = (styles: StyleForm[]) => styles.reduce((a, s) => a + s.pos.reduce((n, p) => n + N(p.qty) * poPrice(s, p), 0), 0);
export const toOrder = (styles: StyleForm[]) => styles.filter(styleUsed).map((s) => {
  const { pos, split } = own(s), { eans, ...more } = s.more || {}, ean = (rows: SizeRow[], e?: Record<string, string>) => rows.map((r) => { const v = e?.[`${low(r.color)}|${r.size}`]; return v ? { ...r, ean: v } : r; });
  return { ...more, ...(s.lace ? { metadata: { ...more.metadata, lace: true } } : {}), styleNo: s.styleNo.trim(), itemDescription: s.item.trim() || undefined, ...(N(s.fob) ? { fobPrice: N(s.fob) } : {}), ...(s.pictures?.front ? { itemImageUrl: s.pictures.front } : {}), ...(s.pictures?.back ? { backImageUrl: s.pictures.back } : {}), ...(s.pictures?.backPrint ? { backPrint: true } : {}), ...(s.pictures?.set ? { topBottom: true, ...(s.pictures.bottom ? { bottomImageUrl: s.pictures.bottom } : {}), ...(s.pictures.bottomBack ? { bottomBackImageUrl: s.pictures.bottomBack } : {}), ...(s.pictures.bottomBackPrint ? { bottomBackPrint: true } : {}) } : {}), ...(s.print ? { printEmbType: s.print } : {}), quantity: poTotal(pos), breakdowns: split ? [] : ean(toRows(s.cells), eans), pos: pos.map((p) => { const { eans: e, deliveries, fileCcd, fileQty, ...m } = p.more || {}, sent = deliveriesFor(deliveries, { qty: fileQty, ccd: fileCcd }, { qty: N(p.qty), ccd: p.ccd }); return { ...m, ...(sent ? { deliveries: sent } : {}), poNumber: p.poNumber.trim(), totalQty: N(p.qty), ccd: p.ccd, ...(p.destination.trim() ? { destination: p.destination.trim() } : {}), ...(split ? { breakdowns: ean(toRows(p.cells), e) } : {}) }; }) };
});

// ---------- the buyer's file ----------
type FileColor = { color: string; colorCode?: string; sizes: { size: string; qty: number; ean?: string }[] };
const flat = (colors: FileColor[] = []): SizeRow[] => { const m = new Map<string, SizeRow>(); for (const c of colors) for (const z of c.sizes) { const size = z.size.trim().toUpperCase(), k = `${low(c.color)}|${size}`, x = m.get(k); if (x) x.qty += z.qty; else m.set(k, { color: c.color, colorCode: c.colorCode, size, qty: z.qty, ean: z.ean }); } return [...m.values()]; };
const eansOf = (rows: SizeRow[]) => { const e = rows.filter((r) => r.ean).map((r) => [`${low(r.color)}|${r.size}`, r.ean!]); return e.length ? { eans: Object.fromEntries(e) } : {}; };
const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const iso = (v?: string) => (v ? v.slice(0, 10) : '');
export function fromFile(preview: { styles: any[] }): StyleForm[] {
  return preview.styles.map((s) => {
    const refs: any[] = s.orderReferences || [], price = N(s.metadata?.pricePerItem ?? s.metadata?.price), usd = !s.metadata?.currency || s.metadata.currency === 'USD';
    const pos: PoForm[] = refs.map((r) => { const rows = flat(r.colors); return { key: key(), poNumber: r.reference || '', qty: r.totalQty ? String(r.totalQty) : '', ccd: iso(r.ccd || r.shipmentDate), destination: r.destination || r.market || '', cells: toCells(rows), more: clean({ referenceType: r.referenceType, market: r.market, shipmentDate: iso(r.shipmentDate), cancelDate: iso(r.cancelDate), metadata: r.metadata, ...(r.deliveries?.length ? { deliveries: r.deliveries, fileCcd: iso(r.ccd || r.shipmentDate), fileQty: r.totalQty } : {}), ...eansOf(rows) }) }; });
    const all = flat(s.colors), set = s.metadata?.sheet?.set === true || isSet([s.styleDescription, s.metadata?.sheet?.category].join(' '));
    return { key: key(), styleNo: s.styleNo || '', item: s.styleDescription || '', fob: price && usd ? String(price) : '', perPo: pos.length > 1 && refs.some((r) => r.colors?.length), cells: toCells(all), pos: pos.length ? pos : [newPo()], ...(s.picture || set ? { pictures: { ...(s.picture ? { front: s.picture, fromFile: true } : {}), ...(set ? { set } : {}) } } : {}), more: clean({ collection: s.collection, season: s.season, metadata: s.metadata, ...eansOf(all) }) };
  });
}
/** Buyers often send one file per PO: the POs of the same style come together. Returns the PO numbers that were already there. */
export function addStyles(now: StyleForm[], next: StyleForm[]): { styles: StyleForm[]; twice: string[] } {
  const styles = now.filter(styleUsed), twice: string[] = [];
  for (const s of next) {
    const at = styles.findIndex((x) => s.styleNo && low(x.styleNo) === low(s.styleNo)); if (at < 0) { styles.push(s); continue; }
    const old = styles[at], fresh = s.pos.filter((p) => { const has = old.pos.some((o) => low(o.poNumber) === low(p.poNumber)); if (has) twice.push(p.poNumber); return !has; }); if (!old.pictures?.front && s.pictures?.front) styles[at] = { ...old, pictures: { ...old.pictures, ...s.pictures } }; if (s.files?.length) styles[at] = { ...styles[at], files: [...new Set([...(old.files || []), ...s.files])] }; if (!fresh.length) continue;
    // One PO keeps its table at the style; with a second PO each gets its own.
    const mine = old.perPo || old.pos.length > 1 ? old.pos : old.pos.map((p) => ({ ...p, cells: old.cells })), theirs = s.perPo || s.pos.length > 1 ? fresh : fresh.map((p) => ({ ...p, cells: s.cells }));
    styles[at] = { ...styles[at], perPo: [...mine, ...theirs].some((p) => cellTotal(p.cells) > 0), pos: [...mine, ...theirs] };
  }
  return { styles, twice };
}
