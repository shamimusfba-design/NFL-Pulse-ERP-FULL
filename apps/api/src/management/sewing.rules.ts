/** Line plan follow-up, pure rules: what the plan expected by now, and when sewing will finish at the present speed. */
import { isOffDay } from '../planning.rules';

export type SewingStatus = 'DONE' | 'NO_LINE' | 'LATE' | 'BEHIND' | 'RUNNING' | 'TO_START';
export type SewingInput = { orderQty: number; sewn: number; input: number; ccd: string | null; start: string | null; finish: string | null; dailyTarget: number; rate: number | null; today: string; closed: Set<string> };

const next = (d: string, n = 1) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
/** Sunday is the weekly holiday of the factory's capacity rules. */
const working = (d: string, closed: Set<string>) => !isOffDay(d, closed);
export function workDays(from: string, to: string, closed: Set<string>) { let c = 0; for (let d = from, i = 0; d <= to && i < 1500; d = next(d), i++) if (working(d, closed)) c++; return c; }
/** The day on which the given number of working days, counted from "from", is used up. */
export function dayAfter(from: string, days: number, closed: Set<string>) { let d = from; for (let left = days, i = 0; i < 3000; d = next(d), i++) if (working(d, closed) && --left <= 0) return d; return d; }

export function sewingFollowUp(p: SewingInput) {
  const left = Math.max(0, p.orderQty - p.sewn);
  if (!left) return { status: 'DONE' as SewingStatus, plannedToDate: p.orderQty, behind: 0, forecast: null };
  if (!p.start) return { status: 'NO_LINE' as SewingStatus, plannedToDate: 0, behind: 0, forecast: null };
  const target = p.dailyTarget || Math.ceil(p.orderQty / Math.max(1, workDays(p.start, p.finish || p.start, p.closed)));
  const plannedToDate = p.start < p.today ? Math.min(p.orderQty, target * workDays(p.start, next(p.today, -1), p.closed)) : 0;
  const behind = Math.max(0, plannedToDate - p.sewn), from = p.start > p.today && !p.sewn ? p.start : p.today;
  const forecast = dayAfter(from, Math.max(1, Math.ceil(left / (p.rate || target))), p.closed);
  const status: SewingStatus = p.ccd && forecast > p.ccd ? 'LATE' : behind > target ? 'BEHIND' : p.sewn || p.input ? 'RUNNING' : 'TO_START';
  return { status, plannedToDate, behind, forecast };
}
