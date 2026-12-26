// NOS format standard (docs/UX-STANDARD.md): one date format, numbers always with commas and a unit.

/** Ways to write a date and a shipment week. The factory picks one on the Settings page; the first is the standard.
 *  apps/api/src/settings/formats.ts checks what is saved against the same names. */
export const DATE_FORMATS = ['DD-MMM-YY', 'DD-MMM-YYYY', 'DD MMM YYYY', 'DD.MM.YY', 'DD/MM/YYYY', 'YYYY-MM-DD'] as const;
export const WEEK_FORMATS = ['W1', 'W01', 'Week 1', '1W'] as const;
export type Formats = { date: (typeof DATE_FORMATS)[number]; week: (typeof WEEK_FORMATS)[number] };
export const DEFAULT_FORMATS: Formats = { date: 'DD-MMM-YY', week: 'W1' };
export const FORMAT: Formats = { ...DEFAULT_FORMATS };
export const cleanFormats = (v: any): Formats => ({ date: DATE_FORMATS.includes(v?.date) ? v.date : DEFAULT_FORMATS.date, week: WEEK_FORMATS.includes(v?.week) ? v.week : DEFAULT_FORMATS.week });
/** Returns true when something changed, so that the page is drawn again. */
export function setFormats(v: unknown) { const next = cleanFormats(v), changed = next.date !== FORMAT.date || next.week !== FORMAT.week; Object.assign(FORMAT, next); return changed; }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
type DateValue = string | number | Date | null | undefined;
function write(value: DateValue, pattern: string): string {
  if (value === null || value === undefined || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = (n: number) => String(n).padStart(2, '0'), y = String(d.getFullYear());
  return pattern.replace(/YYYY|YY|MMM|MM|DD/g, (k) => (k === 'YYYY' ? y : k === 'YY' ? y.slice(-2) : k === 'MMM' ? MONTHS[d.getMonth()] : p(k === 'MM' ? d.getMonth() + 1 : d.getDate())));
}
/** 26-Dec-26: the factory's own date format, used everywhere on screen and on paper. */
export const fmtDate = (value: DateValue, as: string = FORMAT.date) => write(value, as);
/** 26-Dec: the same without the year, for charts and small lists. */
export const fmtDay = (value: DateValue) => write(value, FORMAT.date.replace(/[-./ ]?YY(YY)?[-./ ]?/, ''));
/** 26-Dec-26 18:05 in the factory's own time. */
export function fmtTime(value: DateValue): string {
  if (!value) return ''; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value);
  const v = new Date(d.getTime() + 6 * 3600_000).toISOString(); return `${fmtDate(`${v.slice(0, 10)}T00:00:00`)} ${v.slice(11, 16)}`;
}
/** What to sort a written date by. Null for any other text: "26-Dec-26" must not stand by its day. */
export function dateOrder(text: string): number | null {
  const parts = FORMAT.date.match(/[A-Z]+/g)!, m = text.match(/^(\w+)[-./ ](\w+)[-./ ](\w+)$/); if (!m) return null;
  const at = (k: string) => m[1 + parts.findIndex((x) => x[0] === k)], month = parts.includes('MMM') ? MONTHS.indexOf(at('M')) + 1 : Number(at('M')), day = Number(at('D')), year = Number(at('Y'));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 0 ? (year < 100 ? year + 2000 : year) * 10000 + month * 100 + day : null;
}

/** Thousands commas; decimals only where they carry meaning. */
export function fmtNum(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Number plus its unit: fmtQty(1477.3, 't', 1) -> "1,477.3 t". Units stay short: t, kg, pcs. */
export function fmtQty(value: number | null | undefined, unit: string, decimals = 0): string {
  const n = fmtNum(value, decimals);
  return n === '' ? '' : `${n} ${unit}`;
}

/** Both counts the owner always wants together: "42 jobs · 1,477 t". */
export function fmtJobsQty(jobs: number, qty: number, unit: string, decimals = 0): string {
  return `${fmtNum(jobs)} ${jobs === 1 ? 'job' : 'jobs'} · ${fmtQty(qty, unit, decimals)}`;
}

export function fmtPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return `${fmtNum(value, decimals)}%`;
}

/** "▲ 4.2%" / "▼ 8" against the previous period. */
export function fmtDelta(value: number, opts: { unit?: string; decimals?: number } = {}): string {
  const { unit = '%', decimals = 1 } = opts;
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : '—';
  return `${arrow} ${fmtNum(Math.abs(value), decimals)}${unit}`;
}
