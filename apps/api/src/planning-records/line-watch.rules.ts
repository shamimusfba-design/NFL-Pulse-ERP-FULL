import { sewingDays } from '../planning.curve';
import { addWorkingDays, dateOnly, lineSpan, riskOf, workingDays, type HolidayEntry } from '../planning.rules';
import { Busy, firstPlace } from './line.rules';

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; }, utc = (d: string) => new Date(`${d}T00:00:00.000Z`), gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Pieces a day at full speed from the bulletin, as a change of the plan calculates it; 0 when nobody gave one. */
export function dayTarget(g: any, ie: any = {}) {
  const hours = num(g.totalHours) || num(g.workingHours) + num(g.overtimeHours) || 8, eff = num(ie.achievableEfficiencyPct) || num(g.efficiencyPct) || 65, smv = num(ie.smv) || num(g.smv), people = num(ie.manpower) || num(g.manpower);
  return Math.round(smv && people ? (people * hours * 60 * eff) / 100 / smv : num(ie.dailyTarget) || (num(g.targetPerHour) * hours * eff) / 100);
}
/**
 * A plan from the line plan sheet lasts until the next filled cell of the sheet. Here every line gets the days its pieces need at the day target.
 * Only shorter, never longer: the sheet gave the line to the next job from there on. Null when there is nothing to change.
 */
export function fitPlan(g: any, job: { qty: number; sewn: number; ie?: any; ccd: Date | null }, holidaysOf: (factory: string, line: string) => HolidayEntry[], today: string) {
  const target = dayTarget(g, job.ie), sheetFinish = dateOnly(g?.finishDate); if (!g?.fromLinePlan || g.sheetFinish || g.reviewedAt || g.locked || !target || !sheetFinish || sheetFinish < today || ['COMPLETED', 'CANCELLED'].includes(String(g.planningStatus || '').toUpperCase())) return null;
  const eff = num(job.ie?.achievableEfficiencyPct) || num(g.efficiencyPct) || 65, split: any[] = Array.isArray(g.splitPlan) ? g.splitPlan : [], left = Math.max(0, job.qty - job.sewn), first = 100 - split.reduce((a, x) => a + num(x.pct), 0); if (!left) return null;
  const lineDates: Record<string, [string, string]> = {}; let dayTargets: number[] = [];
  for (const x of [{ factoryCode: g.factoryCode, lineCode: g.lineCode, pct: first }, ...split]) {
    const factory = String(x.factoryCode || g.factoryCode || 'NFL').toUpperCase(), span = lineSpan(g, factory, x.lineCode), from = span.start! < today ? today : span.start!;
    const days = sewingDays({ qty: (left * num(x.pct)) / 100, fullTarget: target, startPct: num(g.learningEfficiencyPct) || eff, fullPct: eff, learningDays: job.sewn ? 0 : num(g.learningDays) }); if (!dayTargets.length) dayTargets = days;
    const end = dateOnly(addWorkingDays(utc(from), days.length, holidaysOf(factory, String(x.lineCode || '')), g.skipSunday ?? true))!;
    lineDates[`${factory}|${String(x.lineCode || '').toUpperCase()}`] = [span.start!, span.finish! < from || end > span.finish! ? span.finish! : end];
  }
  const ends = Object.values(lineDates), finish = ends.map((d) => d[1]).sort().pop()!, start = ends.map((d) => d[0]).sort()[0];
  return { ...g, startDate: utc(start).toISOString(), finishDate: utc(finish).toISOString(), sheetFinish, lineDates: split.length ? lineDates : undefined, dailyTarget: target, baseDailyTarget: target, dayTargets, requiredDays: dayTargets.length, ...riskOf(job.ccd, utc(finish)) };
}

export type Watch = {
  id: string; jobNo: string; /** '' = the item is not known */ item: string; sub: string; qty: number; sewn: number; /** pieces a day, the last days with output */ pace: number; ccd: string | null; start: string; finish: string;
  /** lines it keeps busy, with the days on each */ lines: { key: string; start: string; finish: string }[]; locked: boolean; begun: boolean; /** sews on Sundays too */ sundays?: boolean;
  /** what must be there before sewing: needed on that day, and whether it is */ before: { key: 'FABRIC' | 'PRINT' | 'EMB'; due: string | null; ready: boolean; text: string }[];
};
export type Reason = { key: 'SHIP' | 'FABRIC' | 'PRINT' | 'EMB' | 'OUTPUT'; days?: number; text?: string; finish?: string };
/** When the pieces that are left are done at the pace of the last days. */
export const forecast = (j: Watch, today: string, holidays: HolidayEntry[]) => (j.begun && j.pace > 0 && j.sewn < j.qty ? dateOnly(addWorkingDays(utc(today), Math.ceil((j.qty - j.sewn) / j.pace), holidays, !j.sundays)) : null);
/** Why a job needs another plan. A ship date that has passed needs a new date, not a new line, so such a job is not here. */
export function reasonsOf(j: Watch, today: string, holidays: HolidayEntry[]): Reason[] {
  if (j.sewn >= j.qty * 0.97 || (j.ccd && j.ccd < today)) return [];
  const out: Reason[] = [], done = forecast(j, today, holidays);
  if (j.ccd && j.finish > j.ccd) out.push({ key: 'SHIP', days: gap(j.ccd, j.finish) });
  // Two days behind, or behind the ship date: a smaller difference is made up on the line.
  if (done && done > j.finish && (gap(j.finish, done) >= 2 || (!!j.ccd && done > j.ccd))) out.push({ key: 'OUTPUT', finish: done, days: j.ccd ? Math.max(0, gap(j.ccd, done)) : 0, text: `${Math.round(j.pace).toLocaleString('en-US')} a day, ${j.finish < today ? 'plan is over' : `needs ${Math.ceil((j.qty - j.sewn) / workingDays(utc(today), utc(j.finish), holidays, !j.sundays)).toLocaleString('en-US')}`}` });
  if (!j.begun) for (const b of j.before) if (!b.ready && (b.due ? b.due < today : gap(today, j.start) <= 3)) out.push({ key: b.key, text: b.text, days: b.due ? gap(b.due, today) : undefined });
  return out;
}

export type Better = { id: string; line: string; start: string; finish: string; /** changeovers less than now */ saved: number; /** the job beside it, with the same item */ beside: string };
/** 0 the same item, 0.3 the same item of another kind, 1 another item. Nobody knows what stands on a line without a job. */
const change = (a?: Watch | null, b?: Watch | null) => (!b ? 0 : !a || a.item !== b.item ? 1 : a.sub !== b.sub ? 0.3 : 0);
/**
 * Jobs that have not started and would stand beside the same item on another line of their factory: free days there, no job moved, in time for the ship date.
 * One line for each job, the one that saves most; then its own floor, then the earliest finish.
 */
export function betterLines(jobs: Watch[], lines: { key: string; factory: string; floor: string }[], today: string, holidaysOf: (key: string) => HolidayEntry[], fits: (j: Watch, key: string, start: string, finish: string) => boolean): Better[] {
  const byId = new Map(jobs.map((j) => [j.id, j])), on = new Map<string, (Busy & { styleId: string })[]>(), at = new Map(lines.map((l) => [l.key, l])), out: Better[] = [];
  for (const j of jobs) for (const l of j.lines) on.set(l.key, [...(on.get(l.key) || []), { styleId: j.id, start: l.start, finish: l.finish }]);
  for (const l of on.values()) l.sort((a, b) => a.start.localeCompare(b.start) || a.finish.localeCompare(b.finish));
  for (const j of jobs) {
    const here = j.lines.length === 1 && at.get(j.lines[0].key); if (!here || !j.item || j.begun || j.locked || j.start <= today || (j.ccd && j.ccd < today)) continue;
    const own = on.get(here.key)!, i = own.findIndex((b) => b.styleId === j.id), prev = byId.get(own[i - 1]?.styleId), next = byId.get(own[i + 1]?.styleId), now = change(prev, j) + change(j, next) - change(prev, next); if (now < 0.7) continue;
    const length = workingDays(utc(j.start), utc(j.finish), holidaysOf(here.key), !j.sundays), found: (Better & { far: number })[] = [];
    for (const l of lines) {
      if (l.key === here.key || l.factory !== here.factory) continue;
      const days = holidaysOf(l.key), p = firstPlace((on.get(l.key) || []).filter((b) => b.finish >= today), j.start, (d) => dateOnly(addWorkingDays(utc(d), 1, days, !j.sundays))!, (s) => dateOnly(addWorkingDays(utc(s), length, days, !j.sundays))!);
      const last = p.prev || (on.get(l.key) || []).filter((b) => b.finish < p.start).pop(), a = last && byId.get(last.styleId), b = p.next && byId.get(p.next.styleId), same = [a, b].find((x) => x?.item === j.item), saved = now - (change(a, j) + change(j, b) - change(a, b));
      if (!same || saved < 0.7 || p.finish > (j.ccd || j.finish) || !fits(j, l.key, p.start, p.finish)) continue;
      found.push({ id: j.id, line: l.key, start: p.start, finish: p.finish, saved, beside: same.id, far: l.floor === here.floor ? 0 : 1 });
    }
    const best = found.sort((x, y) => y.saved - x.saved || x.far - y.far || x.finish.localeCompare(y.finish))[0]; if (best) { const { far: _, ...b } = best; out.push(b); }
  }
  return out;
}
