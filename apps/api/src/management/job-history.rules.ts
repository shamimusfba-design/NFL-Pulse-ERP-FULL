/** Job 360: the T&A against what happened, and every day of a job, pure rules. */
import type { Actuals } from '../planning-records/actuals.rules';

type Step = { label: string; start?: string; end: string; on?: string };
/** Step of the T&A, its date fields, and the switch that turns it on. */
const STEPS: Record<string, Step> = {
  yarn: { label: 'Yarn in-house', end: 'yarnInhouseDate' }, yarnDyeing: { label: 'Yarn dyeing', start: 'yarnDyeingStart', end: 'yarnDyeingEnd', on: 'yarnDyeing' },
  knitting: { label: 'Knitting', start: 'knittingStart', end: 'knittingEnd', on: 'knitting' }, dyeing: { label: 'Dyeing', start: 'dyeingFinishingStart', end: 'dyeingFinishingEnd', on: 'dyeing' }, aop: { label: 'AOP / brush', start: 'aopStart', end: 'aopEnd', on: 'aop' },
  trims: { label: 'Trims in house', end: 'trimsInhouseDate' }, file: { label: 'File handover', end: 'fileHandoverDate' }, testCutting: { label: 'Size set', end: 'testCuttingDate' }, pp: { label: 'PP meeting', end: 'ppMeetingDate' },
  cutting: { label: 'Cutting', start: 'cuttingStart', end: 'cuttingEnd' }, printing: { label: 'Printing', start: 'printingStart', end: 'printingEnd', on: 'printing' }, embroidery: { label: 'Embroidery', start: 'embroideryStart', end: 'embroideryEnd', on: 'embroidery' },
  sewing: { label: 'Sewing', start: 'sewingStartDate', end: 'sewingEnd' }, garmentWash: { label: 'Garment wash', start: 'garmentWashStart', end: 'garmentWashEnd', on: 'wash' }, finishing: { label: 'Finishing', start: 'finishingStart', end: 'finishingEnd' },
  preFinal: { label: 'Pre-final inspection', end: 'preFinalInspection' }, final: { label: 'Final inspection', end: 'finalInspection' }, exFactory: { label: 'Ex-factory', end: 'exFactoryDate' },
};
export type TaRow = { key: string; label: string; start: string | null; end: string | null; first: string | null; actualStart: string | null; actualEnd: string | null; done: boolean; late: number; reason: string | null; outside: string | null };
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/** Every step with a date or an entry: the plan, the first plan when it was moved, what happened, and the days late. A date typed in the T&A wins over the entries. */
export function taRows(planning: Record<string, any> | null | undefined, actuals: Actuals, today: string): TaRow[] {
  const p = planning || {};
  return Object.entries(STEPS).flatMap(([key, s]) => {
    const start = s.start ? day(p[s.start]) : null, end = day(p[s.end]), a = actuals[key], track = p.activityTracking?.[key] || {};
    if (s.on && p.applicableProcesses?.[s.on] === false) return [];
    if (!start && !end && !a?.start && !a?.finish) return [];
    const typed = day(track.actualFinish) || day(p.actualDates?.[s.end]), actualEnd = typed || a?.finish || null, done = !!actualEnd || !!a?.done, was = day(p.baselinePlan?.[s.end]), out = p.outsideProcesses?.[key];
    // A step that is done without a known day has no delay to show.
    const late = !end ? 0 : actualEnd ? between(end, actualEnd) : !done && end < today ? between(end, today) : 0;
    return [{ key, label: s.label, start, end, first: was && was !== end ? was : null, actualStart: day(track.actualStart) || a?.start || null, actualEnd, done, late, reason: track.delayReason || null, outside: out?.outside ? out.vendor || 'Outside' : null }];
  });
}

export type Move = { date: string; process: string; qty: number; reject: number };
/** One row per day with the pieces of every process. */
export function dayRows(moves: Move[]) {
  const by = new Map<string, Record<string, number>>();
  for (const m of moves) { const r = by.get(m.date) || { reject: 0 }; by.set(m.date, r); r[m.process] = (r[m.process] || 0) + m.qty; r.reject += m.reject; }
  return [...by].filter(([, r]) => Object.values(r).some(Boolean)).sort((a, b) => a[0].localeCompare(b[0])).map(([date, r]) => ({ date, ...r }));
}
