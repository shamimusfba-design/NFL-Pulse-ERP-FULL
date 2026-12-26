/** Size set and PP meeting, pure rules. */
import { sizeSetChecks } from '../merch/merch.rules';

export type Result = '' | 'OK' | 'PROBLEM';
export type Check = { result: Result; note?: string; on?: string };
/** One problem of the size set, kept after it is solved. */
export type Found = { check: string; problem: string; foundOn: string; fixedOn: string | null };
export type Point = { point: string; tol: number; spec: Record<string, number>; got: Record<string, number> };
export type Route = 'FULL' | 'BULK';
export type SizeSet = { /** BULK: no size set, only the report is corrected before the PP meeting */ route: Route; checks: Record<string, Check>; log: Found[]; measure: Point[]; accepted?: string; note?: string };
const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max), num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };
export const MEASURE = 'Measurement check', CORRECTION = 'Report correction';

/** Reads what is saved. Before December 2026 a check was only true or false. `direct`: a further lot, which goes direct to bulk unless Technical chooses a size set. */
export function readSizeSet(data: any, printEmb?: string | null, direct = false): SizeSet {
  const saved = data?.checks || {}, one = (v: any): Check => (v === true ? { result: 'OK' } : v?.result ? v : { result: '' });
  const begun = Object.entries(saved).some(([k, v]) => k !== CORRECTION && one(v).result), route: Route = data?.route === 'BULK' || data?.route === 'FULL' ? data.route : direct && !begun ? 'BULK' : 'FULL';
  return { route, checks: Object.fromEntries((route === 'BULK' ? [CORRECTION] : sizeSetChecks(printEmb)).map((k) => [k, one(saved[k])])), log: Array.isArray(data?.log) ? data.log : [], measure: Array.isArray(data?.measure) ? data.measure : [], accepted: data?.accepted || '', note: data?.note || '' };
}
/** Sizes of a point whose garment is outside the tolerance. */
export const outOf = (p: Point) => Object.keys(p.got).filter((s) => p.spec[s] > 0 && Math.abs(p.got[s] - p.spec[s]) > p.tol + 1e-9);
export const outCount = (m: Point[]) => m.reduce((n, p) => n + outOf(p).length, 0);

export function cleanMeasure(rows: any): { measure: Point[]; error: string | null } {
  const measure: Point[] = [], figures = (v: any) => Object.fromEntries(Object.entries(v || {}).map(([s, x]) => [text(s, 20), num(x)] as const).filter(([s, x]) => s && x > 0 && x < 1000));
  for (const r of Array.isArray(rows) ? rows.slice(0, 80) : []) {
    const point = text(r?.point, 80), spec = figures(r?.spec), got = figures(r?.got); if (!point && !Object.keys(spec).length && !Object.keys(got).length) continue;
    if (!point) return { measure, error: 'Every measurement needs its point, such as Chest' };
    if (measure.some((m) => m.point.toLowerCase() === point.toLowerCase())) return { measure, error: `${point} is there twice` };
    const bare = Object.keys(got).find((s) => !spec[s]); if (bare) return { measure, error: `${point}, ${bare}: give the size on the sheet first` };
    const tol = num(r.tol); if (tol < 0 || tol > 20) return { measure, error: `${point}: the tolerance is not right` };
    measure.push({ point, tol, spec, got });
  }
  return { measure, error: null };
}

/** What a save makes of the size set. A problem that becomes OK stays in the log with the day it was solved. */
export function saveSizeSet(old: SizeSet, input: { checks?: any; measure?: any; accepted?: string; note?: string }, today: string): { next: SizeSet; error: string | null } {
  const checks: Record<string, Check> = {}, log = old.log.map((x) => ({ ...x })), stop = (error: string) => ({ next: old, error });
  for (const k of Object.keys(old.checks)) {
    const was = old.checks[k], x = input.checks?.[k] ?? was, result: Result = x.result === 'OK' || x.result === 'PROBLEM' ? x.result : '', note = text(x.note, 300), open = log.find((l) => l.check === k && !l.fixedOn);
    if (result === 'PROBLEM' && !note) return stop(`${k}: write what the problem is`);
    checks[k] = { result, ...(note ? { note } : {}), ...(result ? { on: result === was.result && was.on ? was.on : today } : {}) };
    if (result === 'PROBLEM') { if (open) open.problem = note; else log.push({ check: k, problem: note, foundOn: today, fixedOn: null }); } else if (open && result === 'OK') open.fixedOn = today;
  }
  const { measure, error } = input.measure === undefined ? { measure: old.measure, error: null } : cleanMeasure(input.measure); if (error) return stop(error);
  return { next: { route: old.route, checks, log, measure, accepted: text(input.accepted ?? old.accepted, 300), note: String(input.note ?? old.note ?? '').trim().slice(0, 2000) }, error: null };
}
/** Why the size set cannot be finished yet. */
export function sizeSetOpen(x: SizeSet): string | null {
  const bad = Object.entries(x.checks).filter(([, c]) => c.result === 'PROBLEM').map(([k]) => k), left = Object.entries(x.checks).filter(([, c]) => !c.result).map(([k]) => k), out = outCount(x.measure);
  if (bad.length) return `Solve first: ${bad.join(', ')}`;
  if (left.length) return `Not done yet: ${left.join(', ')}`;
  if (out && !x.accepted) return `${out} ${out === 1 ? 'measurement is' : 'measurements are'} outside the tolerance. Correct them or write who accepted them`;
  return x.note || x.route === 'BULK' ? null : 'Write the size set report';
}

/** The departments of the file handover and the PP meeting, with the role that works there. */
export const DEPARTMENT: Record<string, { role: string }> = {
  CAD: { role: 'CAD' }, Technical: { role: 'TECHNICAL' }, Sample: { role: 'SAMPLE' }, 'Trims store': { role: 'TRIMS_STORE' }, Cutting: { role: 'CUTTING' }, Print: { role: 'PRINTING' }, Embroidery: { role: 'EMBROIDERY' },
  Sewing: { role: 'SEWING' }, Finishing: { role: 'FINISHING' }, Quality: { role: 'QUALITY' }, IE: { role: 'IE' }, Merchandising: { role: 'MERCH_BULK' }, Planning: { role: 'PLANNING' },
};
/** A department ticks that it has the file. Planning ticks for the others, but not for CAD: that tick is CAD's status of the job. */
export const mayTick = (roles: string[], dept: string) => roles.includes('ADMIN') || roles.includes(DEPARTMENT[dept]?.role) || (dept !== 'CAD' && roles.includes('PLANNING'));
export type Todo = { text: string; owner: string; due: string | null };
export function cleanPoints(rows: any, isDay: (v: string) => boolean): { points: Todo[]; error: string | null } {
  const points: Todo[] = [];
  for (const r of Array.isArray(rows) ? rows.slice(0, 40) : []) {
    const t = text(r?.text, 200); if (!t) continue;
    if (!DEPARTMENT[r.owner]) return { points, error: `Who does it: ${t}` };
    if (r.due && !isDay(r.due)) return { points, error: `The date is not right: ${t}` };
    points.push({ text: t, owner: r.owner, due: r.due || null });
  }
  return { points, error: null };
}
