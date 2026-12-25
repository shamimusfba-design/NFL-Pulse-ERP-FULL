import * as XLSX from 'xlsx';

/** Cells of the factory's own workbooks, always counted from A1. */
export type Row = any[];
export const text = (v: unknown) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return /^#(REF|N\/A|VALUE|DIV\/0|NAME|NULL|NUM)[!?]?$/i.test(t) ? '' : t;
};
/** A number typed as text, with commas, or as a sum: 1,200 or 226+15. */
export const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const t = text(v).replace(/,/g, '');
  if (!/^-?[\d.]+(\s*\+\s*[\d.]+)*$/.test(t)) return 0;
  const n = t.split('+').reduce((a, x) => a + Number(x), 0);
  return Number.isFinite(n) ? n : 0;
};
export const int = (v: unknown) => Math.max(0, Math.round(num(v)));
export const kg = (v: unknown) => Math.round(num(v) * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthNo = (t: string) => MONTHS.indexOf(t.slice(0, 3).toLowerCase()) + 1;
const real = (y: number, m: number, d: number) => {
  if (y < 2020 || y > 2040 || m < 1 || m > 12 || d < 1) return '';
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : '';
};
/** Day of a cell as 2026-12-24, or ''. The factory writes the day first. */
export function day(v: unknown): string {
  if (v instanceof Date) { const x = new Date(+v + 12 * 3600_000); return real(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()); }
  if (typeof v === 'number') { const p = v > 40000 && v < 55000 ? XLSX.SSF.parse_date_code(v) : null; return p ? real(p.y, p.m, p.d) : ''; }
  const t = text(v), iso = t.match(/(20\d\d)-(\d\d)-(\d\d)/), m = t.match(/(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})(?!\d)/), w = t.match(/(\d{1,2})[\s-]*([a-z]{3,9})[\s,'’-]*(20\d{2}|\d{2})/i);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  if (m) return real(+m[3] % 100 + 2000, +m[2], +m[1]);
  return w && monthNo(w[2]) ? real(+w[3] % 100 + 2000, monthNo(w[2]), +w[1]) : '';
}
/** Month in a name: "Sept-26", "December'26", "Janu-27", "December, 2026" → 2026-12. */
export function monthIn(name: string): string {
  const m = name.match(/([a-z]{3,9})[^a-z0-9]*(20\d{2}|\d{2})(?!\d)/i), i = m ? monthNo(m[1]) : 0;
  return i ? `20${m![2].slice(-2)}-${pad(i)}` : '';
}
export function addDays(d: string, n: number) { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

export type Book = { names: string[]; rows: (name: string) => Row[]; merges: (name: string) => XLSX.Range[] };
/** Opens a workbook. Only the asked sheets are read, because some files hold years of sheets. */
export function openBook(buffer: Buffer, dates = false): Book {
  const names = XLSX.read(buffer, { type: 'buffer', bookSheets: true }).SheetNames, read = new Map<string, XLSX.WorkSheet>();
  const sheet = (name: string) => {
    if (!read.has(name)) read.set(name, XLSX.read(buffer, { type: 'buffer', dense: true, cellFormula: false, cellHTML: false, cellText: false, cellDates: dates, sheets: name }).Sheets[name]);
    return read.get(name) as any;
  };
  return {
    names,
    rows: (name) => { const s = sheet(name), out: Row[] = []; for (let r = 0; r < (s?.length || 0); r++) { const from = s[r] || [], row: any[] = []; for (let c = 0; c < from.length; c++) row.push(from[c] && from[c].t !== 'e' ? from[c].v ?? '' : ''); out.push(row); } return out; },
    merges: (name) => sheet(name)?.['!merges'] || [],
  };
}

/** The job number and its repeat: "45964 20th" → 45964|20. The first lot has no number of its own: "49369 1st" is 49369. */
const lotNo = (t: string) => { const m = t.match(/^\s*\(?\s*(\d{1,3})\s*(?:st|nd|rd|th|\))/i); return m ? +m[1] : 0; };
export const jobKey = (base: string, lot = 0) => (lot > 1 ? `${base}|${lot}` : base);
const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** The job as the factory writes it: 45964 20th. */
export const jobName = (key: string) => { const [b, l] = key.split('|'); return l ? `${b} ${ORD(+l)}` : b; };
/** Every job of a cell: "49087+088", "45964 20th+23th", "BSONS 43210(57)", "NMT. 49307 rev". */
export function jobKeys(v: unknown): string[] {
  const t = text(typeof v === 'number' ? Math.trunc(v) : v).replace(/\.0$/, ''), out: string[] = [];
  let base = '';
  for (const part of t.split(/[+&,;]|\/(?=\s*\d)/)) {
    const m = part.match(/(?:^|[^\d])(\d{5})(?!\d)(.*)$/);
    if (m) { base = m[1]; out.push(jobKey(base, lotNo(m[2]))); continue; }
    if (!base) continue;
    const only = lotNo(part.replace(/^\s+/, '')), short = part.match(/^\s*(\d{2,4})(?!\d)\s*(.*)$/);
    if (only && /^\s*\(?\d{1,3}\s*(st|nd|rd|th|\))/i.test(part)) out.push(jobKey(base, only));
    else if (short) { base = base.slice(0, 5 - short[1].length) + short[1]; out.push(jobKey(base, lotNo(short[2]))); }
  }
  return [...new Set(out)];
}
export const firstJob = (v: unknown) => jobKeys(v)[0] || '';
/** One spelling of a colour for comparing: "Lt. Grey  Mel" = "lt grey mel". */
export const colourKey = (v: unknown) => text(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
