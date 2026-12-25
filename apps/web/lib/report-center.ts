/** The one format of every report. A report is a list of rows with plain sums and a list of columns; a percentage is always worked out from the sums of what is shown, so a total never averages averages. */
import { fmtDate, fmtNum } from './format';

export type Period = 'day' | 'week' | 'month' | 'year';
export const PERIOD_NAME: Record<Period, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = 86400_000, iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(Date.parse(d) + n * DAY);
export type Span = { from: string; to: string };
/** The day, the week from Monday to Sunday, the calendar month or the calendar year that holds this date. */
export function spanOf(p: Period, date: string): Span {
  if (p === 'day') return { from: date, to: date };
  if (p === 'week') { const from = addDays(date, -((new Date(Date.parse(date)).getUTCDay() + 6) % 7)); return { from, to: addDays(from, 6) }; }
  if (p === 'year') return { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
  const from = `${date.slice(0, 8)}01`, t = new Date(Date.parse(from)); return { from, to: iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)) };
}
export const step = (p: Period, date: string, by: 1 | -1) => (p === 'day' ? addDays(date, by) : by > 0 ? addDays(spanOf(p, date).to, 1) : p === 'week' ? addDays(spanOf(p, date).from, -7) : spanOf(p, addDays(spanOf(p, date).from, -1)).from);
export const spanText = (s: Span) => (s.from === s.to ? fmtDate(s.from) : `${fmtDate(s.from)} to ${fmtDate(s.to)}`);
/** What a figure is compared with. For a period that still runs, only as many days of the one before. */
export function before(p: Period, date: string, today: string): Span {
  const now = spanOf(p, date), was = spanOf(p, step(p, date, -1));
  if (today < now.from || today >= now.to) return was;
  const to = addDays(was.from, Math.round((Date.parse(today) - Date.parse(now.from)) / DAY)); return { from: was.from, to: to < was.to ? to : was.to };
}
export const daysOf = (s: Span) => Array.from({ length: Math.round((Date.parse(s.to) - Date.parse(s.from)) / DAY) + 1 }, (_, i) => addDays(s.from, i));
/** The points of a trend: the days of a week or a month, the months of a year. */
export function slotsOf(s: Span) {
  const long = daysOf(s).length > 62, of = (d: string) => (long ? d.slice(0, 7) : d);
  const name = (k: string) => (long ? `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}` : fmtDate(k).slice(0, 5));
  return { long, word: long ? 'month' : 'day', of, name, keys: [...new Set(daysOf(s).map(of))], /** the column of a table with one row for each point */ col: long ? text('slot', 'Month', 90) : date(), first: (d: string): Record<string, string> => (long ? { date: of(d), slot: name(of(d)) } : { date: d }) };
}
/** Sunday is the weekly holiday of the factory. */
export const workingDays = (s: Span) => daysOf(s).filter((d) => new Date(Date.parse(d)).getUTCDay() !== 0).length;

export type Cell = string | number | null | undefined;
export type Row = Record<string, Cell> & { id: string };
export type Col = {
  key: string; header: string; width?: number;
  /** text and date are written, sum is added up, plain is a figure that cannot be added, ratio is worked out from two sums */
  type: 'text' | 'date' | 'sum' | 'plain' | 'ratio';
  dec?: number; /** ratio: a × times ÷ b */ of?: [a: string, b: string, times?: number]; pct?: boolean;
  /** red above (max) or below (min) this */ max?: number; min?: number; /** the limit stands in this field of the row */ maxOf?: string;
  /** opens the job */ job?: boolean; /** whole numbers without decimals: counts and rates in one column */ loose?: boolean; /** turned on paper: one of many narrow columns */ narrow?: boolean;
};
export type Tone = 'plan' | 'done' | 'mid' | 'balance' | 'ink';
export type Kpi = { label: string; value: number | null; prev?: number | null; unit?: string; dec?: number; tone: Tone; better?: 'up' | 'down' };
export type Chart = { title: string; line?: boolean; stack?: boolean; data: Record<string, any>[]; series: [key: string, name: string, tone: 'BLUE' | 'GREEN' | 'AMBER' | 'RED'][] };
export type Report = { kpis: Kpi[]; charts: Chart[]; columns: Col[]; rows: Row[]; /** rows of different units are not added up */ total: boolean };

export const text = (key: string, header: string, width = 130): Col => ({ key, header, width, type: 'text' });
export const date = (key = 'date', header = 'Date'): Col => ({ key, header, width: 90, type: 'date' });
export const sum = (key: string, header: string, dec = 0): Col => ({ key, header, type: 'sum', dec, width: 90 });
export const plain = (key: string, header: string, dec = 0): Col => ({ key, header, type: 'plain', dec, width: 90 });
export const share = (key: string, header: string, a: string, b: string, limit: { max?: number; min?: number } = {}): Col => ({ key, header, type: 'ratio', of: [a, b, 100], pct: true, dec: 1, width: 90, ...limit });
export const per = (key: string, header: string, a: string, b: string, dec = 2, times = 1): Col => ({ key, header, type: 'ratio', of: [a, b, times], dec, width: 90 });
export const JOB: Col[] = [text('buyer', 'Buyer', 125), { ...text('job', 'Job', 115), job: true }];

const n = (v: Cell) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
export const ratio = (a: number, b: number, times = 100) => (b > 0 ? (a / b) * times : null);
const add = (rows: Row[], key: string) => rows.reduce((s, r) => s + n(r[key]), 0);
export function valueOf(c: Col, r: Row): Cell { return c.type === 'ratio' ? ratio(n(r[c.of![0]]), n(r[c.of![1]]), c.of![2] ?? 1) : r[c.key]; }
export function totalOf(c: Col, rows: Row[]): number | null { return c.type === 'sum' ? add(rows, c.key) : c.type === 'ratio' ? ratio(add(rows, c.of![0]), add(rows, c.of![1]), c.of![2] ?? 1) : null; }
export const isNumber = (c: Col) => c.type === 'sum' || c.type === 'plain' || c.type === 'ratio';
export function show(c: Col, v: Cell): string {
  if (v === null || v === undefined || v === '') return c.type === 'ratio' ? '—' : '';
  if (c.type === 'date') return fmtDate(v); if (!isNumber(c) || typeof v !== 'number') return String(v);
  return `${fmtNum(v, c.loose && Number.isInteger(v) ? 0 : c.dec ?? 0)}${c.pct ? '%' : ''}`;
}
export const isOver = (c: Col, v: Cell, r?: Row) => typeof v === 'number' && ((c.maxOf && typeof r?.[c.maxOf] === 'number' && v > Number(r[c.maxOf]) + 1e-9) || (c.max !== undefined && v > c.max + 1e-9) || (c.min !== undefined && v < c.min - 1e-9));

/** Adds rows with the same key up. `first` columns are taken from the first row; several different values become a list. */
export function roll<T>(rows: T[], key: (r: T) => string, first: (r: T) => Record<string, Cell>, sums: (r: T) => Record<string, number>): Row[] {
  const m = new Map<string, { head: Map<string, Set<string>>; one: Record<string, Cell>; add: Record<string, number> }>();
  for (const r of rows) {
    const k = key(r), f = first(r); let g = m.get(k);
    if (!g) m.set(k, (g = { head: new Map(), one: f, add: {} }));
    for (const [c, v] of Object.entries(f)) if (v !== null && v !== undefined && v !== '') { const s = g.head.get(c) || new Set(); s.add(String(v)); g.head.set(c, s); }
    for (const [c, v] of Object.entries(sums(r))) g.add[c] = (g.add[c] || 0) + v;
  }
  const order = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [...m].map(([id, g]) => ({ ...Object.fromEntries(Object.keys(g.one).map((c) => { const s = [...(g.head.get(c) || [])]; return [c, s.length > 1 ? s.sort(order).join(', ') : g.one[c] ?? s[0] ?? null]; })), ...g.add, id }) as Row);
}
export const sortBy = (...keys: string[]) => (a: Row, b: Row) => { for (const k of keys) { const down = k.startsWith('-'), c = down ? k.slice(1) : k, x = a[c], y = b[c], d = typeof x === 'number' || typeof y === 'number' ? n(x) - n(y) : !x !== !y ? (x ? -1 : 1) * (down ? -1 : 1) : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }); if (d) return down ? -d : d; } return 0; };

/** Change against the period before, in the unit of the figure. Null when there is nothing to compare. */
export function change(k: Kpi): { text: string; good: boolean | null } | null {
  if (k.value === null || k.prev === null || k.prev === undefined) return null;
  const dec = k.dec ?? 0, d = Number((k.value - k.prev).toFixed(dec)); if (!d) return { text: 'Same as before', good: null };
  return { text: `${d > 0 ? '▲' : '▼'} ${fmtNum(Math.abs(d), dec)}${k.unit === '%' ? '%' : ''}`, good: k.better ? (d > 0) === (k.better === 'up') : null };
}
