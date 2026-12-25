/** Reads the factory's daily machine use statement: machine types in rows, factory total, breakdown, rent and floor use in columns. */
type Cells = unknown[][];
export type SheetRow = { type: string; key: string; total: number | null; broken: number; rent: number; used: number; unused: number; working: number | null; floors: Record<string, number>; remarks: string };
export const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const qty = (v: unknown) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0; };
const plain = (v: unknown) => txt(v).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

const SAME: [RegExp, string][] = [
  [/(^| )snls( |$)|single needle.*lock|1 ?needle.*lock|lock ?stitch/, 'snls'], [/4 ?t(hread)?.*over ?lock|over ?lock.*4 ?t(hread)?|(^| )4 ?t? ?ol( |$)/, '4t ol'], [/5 ?t(hread)?.*over ?lock|over ?lock.*5 ?t(hread)?|(^| )5 ?t? ?ol( |$)/, '5t ol'],
  [/flat ?lock|flatseam|flat seam/, 'flatlock'], [/kansai|multi ?needle|multi ?n/, 'kansai'], [/bar ?tack/, 'bartack'], [/button ?hole/, 'buttonhole'], [/button ?attach|button ?sew/, 'button attach'], [/zig ?zag/, 'zigzag'], [/feed.*arm|f o a/, 'feed off arm'],
];
/** Short names of the factory's operation bulletin. It writes every overlock as O/L; its data bank has the 4-thread one. */
const SHORT: Record<string, string> = { snd: 'snls', 'o l': '4t ol', 'f l': 'flatlock', btk: 'bartack', bth: 'buttonhole', bta: 'button attach' };
/** One machine has many spellings in the bulletins and the reports. */
export const machineKey = (v: unknown) => { const k = plain(v); return SHORT[k] || SAME.find(([re]) => re.test(k))?.[1] || k; };

const HEAD = ['machine', 'm c', 'break down', 'breakdown', 'factory utilize', 'factory total', 'unused', 'rent', 'sewing 01', 'sewing 02', 'sewing 03'];
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) : null);
/** The date written above the table, if there is one. */
export function sheetDate(rows: Cells): string | null {
  for (const row of rows.slice(0, 20)) for (const c of row || []) {
    if (c instanceof Date && !Number.isNaN(+c)) return new Date(+c + 12 * 3600_000).toISOString().slice(0, 10);
    const s = txt(c), a = s.match(/\b(\d{1,2})[.\-/](\d{1,2})[.\-/](20\d{2}|\d{2})\b/), b = s.match(/\b(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})\b/);
    const d = b ? iso(+b[1], +b[2], +b[3]) : a ? iso(a[3].length === 2 ? 2000 + +a[3] : +a[3], +a[2], +a[1]) : null; if (d) return d;
  }
  return null;
}
export function readSheet(rows: Cells): SheetRow[] {
  let head = -1, best = 1;
  rows.slice(0, 35).forEach((r, i) => { const s = plain((r || []).map(txt).join(' | ')), n = HEAD.filter((x) => s.includes(x)).length; if (n > best) { best = n; head = i; } });
  if (head < 0) return [];
  const width = Math.max(0, ...rows.slice(Math.max(0, head - 1), head + 3).map((r) => (r || []).length));
  const labels = Array.from({ length: width }, (_, c) => { const parts: string[] = []; for (let r = Math.max(0, head - 1); r <= Math.min(rows.length - 1, head + 2); r++) { const v = txt(rows[r]?.[c]); if (v && !parts.includes(v)) parts.push(v); } return plain(parts.join(' ')); });
  const col = (...res: RegExp[]) => labels.findIndex((l) => res.some((re) => re.test(l)));
  let name = col(/machine.*(type|name)/, /name.*machine/, /^machine( |$)/, /m c.*(type|name)/);
  if (name < 0) { const words = (c: number) => rows.slice(head + 1, head + 30).filter((r) => { const v = txt(r?.[c]); return /[A-Za-z]/.test(v) && !/^(total|sl\.?)$/i.test(v); }).length; name = [0, 1, 2, 3, 4, 5].reduce((a, c) => (words(c) > words(a) ? c : a), 0); }
  const at = { broken: col(/break ?down/), used: col(/factory.*utili[sz]/, /utili[sz].*factory/, /machine.*use(?!d)/), rent: col(/rent/), total: col(/factory.*total/, /total.*m c/, /total.*machine/), unused: col(/factory.*unused/, /unused.*m c/, /idle/), working: col(/working.*available/, /available.*machine/), remarks: col(/remark/, /comment/) };
  const floor = [1, 2, 3].map((n) => [`Sewing-0${n}`, col(new RegExp(`sew(ing)? ?0?${n}`))] as const).filter(([, c]) => c >= 0);
  const out = new Map<string, SheetRow>(); let blank = 0;
  for (const row of rows.slice(head + 1)) {
    const type = txt(row?.[name]);
    if (!type) { blank += 1; if (blank > 8 && out.size) break; continue; } blank = 0;
    if (/^(sl|s\/l|serial|total|grand total|confidential|machine)$/i.test(type) || /total\s*$/i.test(type) || !/[A-Za-z]/.test(type)) continue;
    const n = (c: number) => (c >= 0 ? qty(row?.[c]) : 0), key = machineKey(type), had = out.get(key);
    if (![at.broken, at.used, at.rent, at.total, at.unused, at.working, ...floor.map(([, c]) => c)].some((c) => c >= 0 && txt(row?.[c]) !== '')) continue; // a heading between the rows
    const r: SheetRow = { type, key, total: at.total >= 0 ? n(at.total) : null, broken: n(at.broken), rent: n(at.rent), used: n(at.used), unused: n(at.unused), working: at.working >= 0 ? n(at.working) : null, floors: Object.fromEntries(floor.map(([f, c]) => [f, n(c)])), remarks: at.remarks >= 0 ? txt(row?.[at.remarks]) : '' };
    // Two rows of one type, for example two brands, are one type here.
    if (!had) out.set(key, r); else out.set(key, { ...had, total: had.total === null ? r.total : had.total + (r.total || 0), broken: had.broken + r.broken, rent: had.rent + r.rent, used: had.used + r.used, unused: had.unused + r.unused, working: had.working === null ? r.working : had.working + (r.working || 0), floors: Object.fromEntries(floor.map(([f]) => [f, had.floors[f] + r.floors[f]])), remarks: [had.remarks, r.remarks].filter(Boolean).join(' · ') });
  }
  return [...out.values()];
}
