/** The load of the sewing floors by ship date, seen by week, by slot of ten days or by month. */
import { isOff } from './gantt';
import { addDays, type PlanRow, slotDays } from './planning';
import { slotName, slotOf } from './ta';
import { fmtDate } from './format';
import { monthOf, monthText, weekEnd, weekName, weekOf } from './week';

export type LoadView = 'Week' | 'Slot' | 'Month';
export const LOAD_VIEWS: LoadView[] = ['Week', 'Slot', 'Month'];
export type Period = { key: string; from: string; to: string; name: string };

export const toSew = (j: PlanRow) => (j.shipped ? 0 : Math.max(0, j.orderQty - j.sewn));
export const floorOf = (j: PlanRow) => (j.floor ? `${String(j.factory || 'NFL').toUpperCase()}|${j.floor}` : '');
export const workdays = (from: string, to: string, off: Set<string>) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (!isOff(d, off)) n++; return n; };

/** The week, slot or month a ship date falls in; '' without a date. */
export const periodOf = (v: LoadView, d: string | null | undefined) => (!d || Number.isNaN(Date.parse(d.slice(0, 10))) ? '' : v === 'Week' ? weekOf(d) : v === 'Slot' ? slotOf(d) : monthOf(d));
/** `n` periods, the first one holds `day`. */
export function periods(v: LoadView, day: string, n: number): Period[] {
  const out: Period[] = [];
  for (let d = day; out.length < n; d = addDays(out[out.length - 1].to, 1)) {
    const key = periodOf(v, d);
    if (v === 'Week') out.push({ key, from: key, to: weekEnd(key), name: weekName(key) });
    else if (v === 'Slot') out.push({ key, ...slotDays(key), name: slotName(key) });
    else out.push({ key, from: `${key}-01`, to: slotDays(`${key}-3`).to, name: monthText(key) });
  }
  return out;
}
/** 20-Dec: the first day, under the name of a week or slot. */
export const periodNote = (v: LoadView, p: Period) => (v === 'Month' ? '' : fmtDate(p.from).slice(0, 6));
/** Pieces the floor can still make in the period: its working days, the days that are over left out. */
export const periodCapacity = (p: Period, perDay: number, off: Set<string>, today: string) => perDay * Math.max(1, workdays(p.from > today ? p.from : today, p.to, off));
/** Pieces still to sew, by "floor~period" of the ship date. */
export function floorLoad(jobs: PlanRow[], v: LoadView, skip?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const j of jobs) { const f = floorOf(j), p = periodOf(v, j.ccd), q = toSew(j); if (f && p && q && j.id !== skip) out.set(`${f}~${p}`, (out.get(`${f}~${p}`) || 0) + q); }
  return out;
}
