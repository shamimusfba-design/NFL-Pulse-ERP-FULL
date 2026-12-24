/** Reads the yarn store's "Yarn Stock Summary" workbook (sheets "Yarn Stock" and "safety stock") or the blank sheet of this screen. */
const T = (v: unknown) => String(v ?? '').trim();
const code = (v: unknown) => T(v).replace(/\.0$/, '');
const num = (v: unknown) => Math.round((Number(String(v ?? '').replace(/,/g, '')) || 0) * 100) / 100;
export function cellDay(v: unknown): string | undefined {
  if (v instanceof Date) return v.getFullYear() < 2000 ? undefined : new Date(v.getTime() + 12 * 3600_000).toISOString().slice(0, 10);
  const m = T(v).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(T(v)) ? T(v).slice(0, 10) : undefined;
}
/** Finds the MOQ count of a yarn description, for example "30/1 Combed BCI" → "30/1 BCI W". */
export function guessCount(desc: string, codes: string[]): string | undefined {
  const t = desc.toUpperCase();
  const denier = t.match(/(\d+)\s*D\b/);
  if (denier && codes.includes(`${denier[1]}D`)) return `${denier[1]}D`;
  const m = t.match(/(\d+)\s*(?:S\b|\/1|'S)/);
  if (!m) return undefined;
  const tag = ['ORG', 'BCI', 'CVC'].find((x) => t.includes(x)) || (/MEL|GM/.test(t) ? 'GM' : t.includes('VIS') ? 'VIS' : '');
  const same = codes.filter((c) => c.toUpperCase().startsWith(`${m[1]}/1`));
  return (tag && same.find((c) => c.toUpperCase().includes(tag))) || same.find((c) => /\bW\b/.test(c.toUpperCase())) || same[0];
}
export type YarnLotRow = { yarnDesc: string; countCode?: string; supplier?: string; lotNo: string; lpNo: string; receivedAt?: string; lcNo?: string; location?: string; closingKg: number };
/** Column positions: the store's own sheet has the description in column C; the blank sheet has it in column A. */
const STORE = { desc: 2, supplier: 3, lot: 4, received: 5, lc: 6, closing: 13, lp: 14, location: 15, count: -1 };
const BLANK = { desc: 0, count: 1, supplier: 2, lot: 3, lp: 4, received: 5, lc: 6, location: 7, closing: 8 };
export function toYarnImport(stock: unknown[][], safety: unknown[][]) {
  const counts = safety.slice(1).filter((r) => T(r[0]) && !/^(yarn cou?nt|yarn cout|total)$/i.test(T(r[0]))).map((r) => ({ code: T(r[0]), moqKg: num(r[2]) }));
  const codes = counts.map((c) => c.code);
  const at = stock.findIndex((r) => r.some((c) => /^description of/i.test(T(c))));
  if (at < 0) throw new Error('The "Yarn Stock" sheet needs a "Description of yarn" column');
  const col = stock[at].findIndex((c) => /^description of/i.test(T(c))) === 0 ? BLANK : STORE;
  const lots = new Map<string, YarnLotRow>();
  for (const r of stock.slice(at + 1)) {
    const yarnDesc = T(r[col.desc]);
    if (!yarnDesc || /^(sub total|grand|total)/i.test(yarnDesc)) continue;
    const row: YarnLotRow = { yarnDesc, countCode: (col.count >= 0 && T(r[col.count])) || guessCount(yarnDesc, codes), supplier: T(r[col.supplier]) || undefined, lotNo: code(r[col.lot]) || '-', lpNo: code(r[col.lp]), receivedAt: cellDay(r[col.received]), lcNo: T(r[col.lc]) || undefined, location: T(r[col.location]) || undefined, closingKg: num(r[col.closing]) };
    const key = [row.yarnDesc, row.lotNo, row.lpNo].join('|');
    const had = lots.get(key); // the same yarn, lot and LP no. can be on two rows of the sheet
    if (had) had.closingKg = Math.round((had.closingKg + row.closingKg) * 100) / 100; else lots.set(key, row);
  }
  if (!lots.size) throw new Error('The sheet has no yarn rows');
  return { counts, lots: [...lots.values()] };
}
export async function readYarnBook(file: File) {
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const sheet = (name: string) => { const n = book.SheetNames.find((s) => s.trim().toLowerCase() === name); return n ? (XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true }) as unknown[][]) : null; };
  const stock = sheet('yarn stock');
  if (!stock) throw new Error('The file needs a sheet named "Yarn Stock"');
  return toYarnImport(stock, sheet('safety stock') || []);
}
export async function yarnTemplate() {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Description of yarn', 'Count', 'Supplier', 'Lot No', 'LP No', 'Received', 'LC No', 'Location', 'Closing stock (kg)']]), 'Yarn Stock');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Yarn count', 'Type', 'MOQ (kg)']]), 'safety stock');
  XLSX.writeFile(book, 'yarn-stock.xlsx');
}
