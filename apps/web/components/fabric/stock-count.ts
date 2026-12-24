/** Counting the whole store with an Excel sheet: the ERP writes the sheet, the store fills "Counted" and "New shelf", and the ERP reads it back. */
import { buyerName } from '../../lib/buyer';
import { Rack, shelfKeys, shelfName, Take } from './shelves';

type Row = Record<string, any>;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
export const COUNT_HEAD = ['Line', 'Buyer', 'Job', 'Lot', 'Colour', 'Fabric', 'GSM', 'Dia', 'Shelf', 'Stock (kg)', 'Counted (kg)', 'New shelf'];
const r2 = (v: number) => Math.round(v * 100) / 100, T = (v: unknown) => String(v ?? '').trim();
const plain = (v: unknown) => T(v).toUpperCase().replace(/\s+/g, ' ');

/** One row for every shelf a line lies on, so the sheet can be walked rack by rack. */
export function countSheet(rows: Row[]): (string | number)[][] {
  const out: { shelf: string; cells: (string | number)[] }[] = [];
  for (const r of rows) {
    if (!(r.physical > 0.5)) continue;
    const at: { name: string; kg: number }[] = [...r.at.map((x: Take) => ({ name: shelfName(x.k), kg: x.kg })), ...(r.noShelf > 0 || !r.at.length ? [{ name: '', kg: r.noShelf || r.physical }] : [])];
    for (const x of at) out.push({ shelf: x.name, cells: [r.i + 1, buyerName(r.b), r.j || '', r.sl || '', r.c || '', r.fabric || '', r.gsm || '', r.dia || '', x.name, r2(x.kg), '', ''] });
  }
  return [COUNT_HEAD, ...out.sort((a, b) => (a.shelf ? 0 : 1) - (b.shelf ? 0 : 1) || a.shelf.localeCompare(b.shelf, undefined, { numeric: true })).map((x) => x.cells)];
}

export type Counted = { i: number; rows: { shelf?: string; kg: number }[] };
export type CountRead = { lines: Counted[]; blank: number; errors: string[] };
/** "10.3", "13C3" or "NCL ST" → the shelf. Undefined when there is no such shelf. */
export function shelfOf(text: string, racks: Rack[]): string | undefined {
  const t = plain(text).replace(/^13 ([A-I])/, '13$1');
  for (const r of racks) { if (r.shelves === 1 && (plain(r.id) === t || plain(r.place) === t)) return shelfKeys(r)[0]; for (const k of shelfKeys(r)) if (plain(shelfName(k)) === t) return k; }
  return undefined;
}
/** Reads the filled sheet. A blank "Counted" means the row was not counted, or, when `blankIsGone`, that the fabric is not there. */
export function readCount(sheet: unknown[][], rows: Row[], racks: Rack[], blankIsGone: boolean): CountRead {
  const h = sheet.findIndex((r) => r.some((c) => plain(c) === 'LINE') && r.some((c) => /^COUNTED/.test(plain(c))));
  if (h < 0) throw new Error('Use the count sheet of this store: the columns "Line" and "Counted (kg)" are missing');
  const head = sheet[h].map(plain), col = (n: string) => head.findIndex((c) => c === plain(n)), at = { line: col('Line'), job: col('Job'), colour: col('Colour'), shelf: col('Shelf'), counted: head.findIndex((c) => /^COUNTED/.test(c)), to: col('New shelf') };
  const byLine = new Map(rows.map((r) => [r.i, r])), lines = new Map<number, Counted>(), partly = new Set<number>(), errors: string[] = []; let blank = 0;
  sheet.slice(h + 1).forEach((c, k) => {
    const no = h + k + 2, line = Number(T(c[at.line])); if (!T(c[at.line])) return;
    const r = byLine.get(line - 1), cell = T(c[at.counted]).replace(/,/g, '');
    if (!r) { errors.push(`Row ${no}: line ${T(c[at.line])} is not in this store`); return; }
    if ((at.job >= 0 && plain(c[at.job]) !== plain(r.j)) || (at.colour >= 0 && plain(c[at.colour]) !== plain(r.c))) { errors.push(`Row ${no}: line ${line} is ${r.j} ${r.c}`); return; }
    if (cell === '' && !blankIsGone) { blank += 1; partly.add(r.i); return; }
    const kg = Number(cell || 0);
    if (!Number.isFinite(kg) || kg < 0) { errors.push(`Row ${no}: "${T(c[at.counted])}" is not a quantity`); return; }
    const said = T(c[at.to] ?? '') || (at.shelf >= 0 ? T(c[at.shelf]) : ''), shelf = said ? shelfOf(said, racks) : undefined;
    if (said && !shelf && kg > 0) { errors.push(`Row ${no}: there is no shelf "${said}"`); return; }
    const x = lines.get(r.i) || ({ i: r.i, rows: [] } as Counted);
    x.rows.push({ shelf, kg }); lines.set(r.i, x);
  });
  for (const i of partly) if (lines.has(i)) { const r = byLine.get(i)!; errors.push(`Line ${i + 1}, ${r.j} ${r.c}: fill "Counted" on all its rows`); }
  return { lines: [...lines.values()], blank, errors };
}

/** What the count changes: the difference in stock first, then fabric that lies on another shelf than the ERP says. */
export function countChanges(lines: Counted[], rows: Row[], why: string, by: Row): { adj: Row[]; mv: Row[]; less: number; more: number } {
  const byLine = new Map(rows.map((r) => [r.i, r])), adj: Row[] = [], mv: Row[] = []; let less = 0, more = 0;
  for (const l of lines) {
    const r = byLine.get(l.i)!, total = r2(l.rows.reduce((a, x) => a + x.kg, 0)), diff = r2(total - r.booked);
    const now = new Map<string, number>(r.at.map((x: Take) => [x.k, x.kg])), want = new Map<string, number>();
    for (const x of l.rows) if (x.shelf) want.set(x.shelf, r2((want.get(x.shelf) || 0) + x.kg));
    const gap = new Map([...new Set([...now.keys(), ...want.keys()])].map((k) => [k, r2((want.get(k) || 0) - (now.get(k) || 0))]));
    const from: Take[] = []; let left = Math.abs(diff);
    if (Math.abs(diff) >= 0.01) {
      for (const [k, g] of gap) { if (Math.sign(g) !== Math.sign(diff) || left <= 0) continue; const q = r2(Math.min(Math.abs(g), left)); from.push({ k, kg: q * Math.sign(diff) }); gap.set(k, r2(g - q * Math.sign(diff))); left = r2(left - q); }
      adj.push({ id: `a${newId()}`, i: l.i, kg: diff, why, ...(from.length ? { from } : {}), ...by });
      if (diff < 0) less -= diff; else more += diff;
    }
    const over = [...gap].filter(([, g]) => g < 0).map(([k, g]) => ({ k: k as string | undefined, kg: -g })), need = [...gap].filter(([, g]) => g > 0).map(([k, g]) => ({ k, kg: g }));
    for (const n of need) while (n.kg > 0.009) { const o = over.find((x) => x.kg > 0.009), q = r2(o ? Math.min(o.kg, n.kg) : n.kg); mv.push({ id: `m${newId()}`, i: l.i, ...(o ? { from: o.k } : {}), to: n.k, kg: q, ...by }); if (o) o.kg = r2(o.kg - q); n.kg = r2(n.kg - q); }
    for (const o of over) if (o.kg > 0.009) mv.push({ id: `m${newId()}`, i: l.i, from: o.k, kg: o.kg, ...by });
  }
  return { adj, mv, less: r2(less), more: r2(more) };
}
