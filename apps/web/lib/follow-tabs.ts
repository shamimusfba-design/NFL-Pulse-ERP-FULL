/** Follow-up of Central Planning: jobs before cutting, jobs on the lines, the time each step takes and the messages of the day. */
import { group, sum } from './cutting';
import type { DashRow } from './plan-dash';
import { addDays, daysBetween, isLateStep, passed, PlanRow, planSteps, STEP_NAME } from './planning';
import type { Cell, TrackRow, TrackTask } from './tracking';

export type TrackData = { today: string; tasks: TrackTask[]; rows: TrackRow[] };
/** The tasks of the paper and the trims, by job. */
export function cellsOf(d: TrackData | null) {
  const at = new Map((d?.tasks || []).map((t, i) => [t.key, i])), rows = new Map((d?.rows || []).flatMap((r) => (r.styleId ? [[r.styleId, r]] : [])));
  return (id: string, key: string): Cell | null => { const i = at.get(key), r = rows.get(id); return r && i !== undefined ? r.cells[i] : null; };
}
export type CellOf = ReturnType<typeof cellsOf>;
const done = (c: Cell | null) => !!c && (c[0] === 'done' || c[0] === 'na');

export type Before = DashRow & { cutOn: string | null; ppSample: 'OK' | 'SENT' | 'NOT'; file: Cell | null; trimsIn: Cell | null; cad: Cell | null; sizeSet: Cell | null; meeting: Cell | null; ready: boolean };
/** Jobs that can still ship in time and have not been cut, the first cutting day on top. Ready for the PP meeting: sample approved, file given, trims in house and fabric in. */
export function beforeCutting(jobs: DashRow[], at: CellOf, today: string): Before[] {
  return jobs.filter((j) => !j.shipped && !passed(j, today) && j.cut < j.orderQty * 0.03 && !j.sewn).map((j) => {
    const file = at(j.id, 'file'), trimsIn = at(j.id, 'trims'), meeting = at(j.id, 'pp'), ppSample: Before['ppSample'] = done(at(j.id, 'ppsOk')) ? 'OK' : done(at(j.id, 'pps')) ? 'SENT' : 'NOT', cut = j.steps.find((s) => s.key === 'cutting');
    return { ...j, cutOn: cut?.start || cut?.end || null, ppSample, file, trimsIn, meeting, cad: at(j.id, 'cad'), sizeSet: at(j.id, 'sizeSet'), ready: ppSample === 'OK' && done(file) && (j.trimsNow === 'IN' || done(trimsIn)) && (j.fabricPct ?? 0) >= 97 && meeting?.[0] !== 'done' };
  }).sort((a, b) => (a.cutOn || '9').localeCompare(b.cutOn || '9'));
}

/** Days without a sewing entry after which a job counts as stopped. */
const STOPPED = 10;
export type Running = DashRow & { /** begun, not finished, and no longer sewn */ stopped: boolean; onLine: number; left: number; average: number | null; achieved: number | null; due: string | null; need: number; second: { line: string; floor: string; from: string } | null };
/** `days`: working days from one day to another, both included. */
export function runningJobs(jobs: DashRow[], today: string, days: (from: string, to: string) => number): Running[] {
  return jobs.filter((j) => !j.shipped && j.sewn > 0 && j.sewn < j.orderQty * 0.97).map((j) => {
    const end = j.steps.find((s) => s.key === 'sewing')?.end || null, due = end && end >= today ? end : j.ccd, left = j.orderQty - j.sewn, average = j.run?.days ? Math.round(j.run.made / j.run.days) : null, late = j.slip > 0 || passed(j, today);
    const stopped = !!j.run && daysBetween(j.run.last, today) > STOPPED;
    return { ...j, stopped, onLine: j.run ? days(j.run.first, today) : 0, left, average, achieved: average !== null && j.target ? Math.round((average / j.target) * 100) : null, due, need: Math.ceil(left / Math.max(1, due && due >= today ? days(today, due) : 1)), second: late && !stopped ? secondLine(j, jobs, today) : null };
  }).sort((a, b) => Number(a.stopped) - Number(b.stopped) || (a.ccd || '9').localeCompare(b.ccd || '9'));
}
/** A line of the same factory that is free first, within two weeks and for three days or more; one that has the same item in its plan goes before the others. */
export function secondLine(j: PlanRow, jobs: PlanRow[], today: string) {
  const plan = jobs.filter((x) => x.lineName && x.floor && x.factory === j.factory && !x.shipped && x.start && x.finish && x.sewn < x.orderQty * 0.97 && !passed(x, today)), last = addDays(today, 14), found: { line: string; floor: string; from: string; same: boolean }[] = [];
  for (const [, l] of group(plan, (x) => `${x.floor}|${x.lineName}`)) {
    if (l[0].lineName === j.lineName && l[0].floor === j.floor) continue;
    let from = today; for (const x of [...l].sort((a, b) => a.start!.localeCompare(b.start!))) { if (daysBetween(from, x.start!) >= 3) break; const end = [x.finish!, x.forecast || ''].sort().at(-1)!; if (end >= from) from = addDays(end, 1); }
    if (from <= last) found.push({ line: l[0].lineName!, floor: l[0].floor!, from, same: !!j.item && l.some((x) => x.item === j.item) });
  }
  const best = found.sort((a, b) => Number(b.same) - Number(a.same) || a.from.localeCompare(b.from))[0]; return best ? { line: best.line, floor: best.floor, from: best.from } : null;
}

export const TIME_STEPS = ['knitting', 'dyeing', 'trims', 'file', 'pp', 'cutting', 'printing', 'embroidery', 'sewing', 'finishing'];
export type TimeLine = { id: string; jobs: number; lead: number | null; steps: Record<string, { taken: number | null; given: number; late: number; n: number }> };
/** Days a step took from its first T&A day to the day it was really finished, beside the days the T&A gave it. Only steps with a real last day count. */
export function timeTaken(jobs: DashRow[], key: (j: DashRow) => string): TimeLine[] {
  return [...group(jobs, key)].map(([id, l]) => {
    const lead = l.filter((j) => j.orderedOn && j.ccd && j.ccd > j.orderedOn), steps: TimeLine['steps'] = {};
    for (const k of TIME_STEPS) { const x = l.flatMap((j) => j.steps.filter((s) => s.key === k && s.on && s.start)); if (x.length) steps[k] = { n: x.length, taken: sum(x, (s) => Math.max(1, daysBetween(s.start!, s.on!) + 1)) / x.length, given: sum(x, (s) => Math.max(1, daysBetween(s.start!, s.end) + 1)) / x.length, late: x.filter((s) => s.on! > s.end).length }; }
    return { id, jobs: l.length, lead: lead.length ? Math.round(sum(lead, (j) => daysBetween(j.orderedOn!, j.ccd!)) / lead.length) : null, steps };
  }).sort((a, b) => b.jobs - a.jobs);
}
export const stepsWithTime = (l: TimeLine[]) => TIME_STEPS.filter((k) => l.some((x) => x.steps[k])).map((k) => [k, STEP_NAME[k]] as const);

export type Message = { id: string; job: DashRow; to: string; task: string; text: string; why: 'LATE' | 'SOON'; days: number; date: string };
const SAY: [key: string, what: string][] = [['fabric', 'Fabric order sheet'], ['lab', 'Lab dip'], ['pps', 'PP sample'], ['file', 'File handover'], ['trims', 'Trims in-house'], ['sizeSet', 'Size set'], ['pp', 'PP meeting'], ['final', 'Final inspection']];
/** What a person must hear today: a T&A day that has passed, and one that is one to three days away. Merchandising work goes to the merchandiser of the job, the rest to its section. */
export function messagesOf(jobs: DashRow[], d: TrackData | null, today: string, name: (j: DashRow) => string, day: (d: string) => string): Message[] {
  const at = cellsOf(d), owner = new Map((d?.tasks || []).map((t) => [t.key, t.owner]));
  return jobs.filter((j) => !j.shipped && !passed(j, today)).flatMap((j) => SAY.flatMap(([key, what]): Message[] => {
    const c = at(j.id, key), date = c?.[1]; if (!c || !date || done(c)) return [];
    const left = daysBetween(today, date), who = owner.get(key) || '', to = ['Merchandising', 'Buyer', 'Sample', 'Trims Store'].includes(who) ? j.merchandiser || 'Merchandising' : who, base = { id: `${j.id}|${key}`, job: j, to, task: what, date };
    return left < 0 ? [{ ...base, why: 'LATE', days: -left, text: `${name(j)}: ${what} is ${-left} ${left === -1 ? 'day' : 'days'} late (${day(date)}).` }] : left >= 1 && left <= 3 ? [{ ...base, why: 'SOON', days: left, text: `${name(j)}: ${what} is due on ${day(date)}.` }] : [];
  })).sort((a, b) => Number(b.why === 'LATE') - Number(a.why === 'LATE') || (a.job.ccd || '9').localeCompare(b.job.ccd || '9') || b.days - a.days);
}

/** Every job, the ones that are behind first: the first open step whose day has passed, its days, and the other late steps. Trims nobody wrote on are not what holds a job that is already being sewn. */
export type BehindRow = DashRow & { at: string; behind: number; also: string[] };
export const behindRows = (jobs: DashRow[], today: string): BehindRow[] => jobs.map((j) => {
  const late = j.shipped ? [] : planSteps(j).filter((s) => isLateStep(s, today) && !(s.key === 'trims' && !j.trims && j.sewn > 0));
  return { ...j, at: late[0]?.key || '', behind: late[0] ? daysBetween(late[0].end, today) : 0, also: late.slice(1).map((s) => s.key) };
}).sort((a, b) => Number(a.shipped) - Number(b.shipped) || Number(passed(a, today)) - Number(passed(b, today)) || Number(!a.at) - Number(!b.at) || (a.ccd || '9').localeCompare(b.ccd || '9') || b.behind - a.behind);
