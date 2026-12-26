/** Weeks as the factory counts them in its T&A report, Excel's WEEKNUM: Sunday to Saturday, and 1 January is always in W1. */
import { fmtDate, fmtDay, FORMAT } from './format';

const DAY = 86400_000, NONE = 'none', iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** First day of the week a date falls in. The week around New Year is cut in two, as in the report. */
export function weekOf(d: string | null | undefined): string {
  if (!d) return NONE;
  const t = Date.parse(d.slice(0, 10)); if (Number.isNaN(t)) return NONE;
  const x = new Date(t); return iso(Math.max(t - x.getUTCDay() * DAY, Date.UTC(x.getUTCFullYear(), 0, 1)));
}
export const isWeek = (w: string) => w !== NONE;
export const weekEnd = (w: string) => { const t = Date.parse(w), x = new Date(t); return iso(Math.min(t + (6 - x.getUTCDay()) * DAY, Date.UTC(x.getUTCFullYear(), 11, 31))); };
export function weekNo(d: string): number { const t = Date.parse(d.slice(0, 10)), first = new Date(Date.UTC(new Date(t).getUTCFullYear(), 0, 1)); return Math.floor(((t - first.getTime()) / DAY + first.getUTCDay()) / 7) + 1; }
/** W52 */
export function weekName(d: string | null | undefined): string {
  if (!d || !isWeek(d) || Number.isNaN(Date.parse(d.slice(0, 10)))) return '';
  const n = String(weekNo(d)); return FORMAT.week === '1W' ? `${n}W` : FORMAT.week === 'Week 1' ? `Week ${n}` : `W${FORMAT.week === 'W01' ? n.padStart(2, '0') : n}`;
}
/** Month a date falls in: 2026-12. */
export const monthOf = (d: string | null | undefined): string => (d && !Number.isNaN(Date.parse(d.slice(0, 10))) ? d.slice(0, 7) : NONE);
/** Dec-26 */
export const monthText = (m: string, none = 'No shipment date') => (/^\d{4}-\d{2}$/.test(m) ? fmtDate(`${m}-01T00:00:00`, 'MMM-YY') : none);
/** W52 (20-Dec to 26-Dec), for the lists to choose from: next year has a W52 too. */
export const weekText = (w: string, none = 'No shipment date') => (isWeek(w) ? `${weekName(w)} (${fmtDay(`${w}T00:00:00`)} to ${fmtDay(`${weekEnd(w)}T00:00:00`)})` : none);
