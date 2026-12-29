/** Line plan: words and small rules that the board and its panels share. */
export const ZOOM = { DAY: 50, WEEK: 22, MONTH: 10 } as const;
export type Zoom = keyof typeof ZOOM;

/** Same codes as DELAY_REASONS in apps/api/src/planning.ts. */
export const DELAY_REASONS: [string, string][] = [
  ['FABRIC', 'Fabric late'], ['TRIMS', 'Trims late'], ['PRINT_EMB', 'Print or embroidery late'], ['CUTTING', 'Cutting late'], ['SAMPLE_PP', 'PP sample or size set'], ['FILE', 'File handover late'],
  ['BUYER', 'Buyer change or approval'], ['LINE_BUSY', 'Line still busy'], ['LOW_OUTPUT', 'Low output'], ['MACHINE', 'Machine'], ['MANPOWER', 'Manpower'], ['OTHER', 'Other'],
];
export const delayName = (code?: string | null) => DELAY_REASONS.find(([k]) => k === code)?.[1] || '';

/**
 * Bars of one line, all in one thin row. A later start lies over an earlier one; bars that start on the same day share the height (`at` of `of`),
 * else one would hide the other. `clashes` are the days with more than one job.
 */
export function placeBars<T>(rows: T[], days: (r: T) => { start: string; finish: string }) {
  const list = rows.map((row) => ({ row, ...days(row), at: 0, of: 1 })).sort((a, b) => a.start.localeCompare(b.start) || b.finish.localeCompare(a.finish)), clashes: { start: string; finish: string }[] = [];
  let end = '';
  for (const b of list) {
    const same = list.filter((x) => x.start === b.start); b.at = same.indexOf(b); b.of = same.length;
    if (b.start <= end) {
      const finish = b.finish < end ? b.finish : end, last = clashes.at(-1);
      if (last && b.start <= last.finish) { if (finish > last.finish) last.finish = finish; } else clashes.push({ start: b.start, finish });
    }
    if (b.finish > end) end = b.finish;
  }
  return { bars: list, clashes };
}

export type FollowStep = { key: string; label: string; start: string | null; end: string | null; taStart: string | null; taEnd: string | null };
export type Follow = { days: number; steps: FollowStep[] };
export type TrialPlan = { styleId: string; ganttPlan: any; follow: Follow };
/** A what-if: the changes in the order they were made, what the server calculated from them, and the rows as they are saved. */
export type Trial = { changes: any[]; plans: Map<string, TrialPlan>; saved: Map<string, any> };
export const newTrial = (): Trial => ({ changes: [], plans: new Map(), saved: new Map() });
/** The rows with the plans of the trial on them; a job that the trial moved here from other days is added. */
export function withTrial(rows: any[], t: Trial | null) {
  if (!t?.plans.size) return rows;
  const here = new Set(rows.map((r) => r.styleId)), away = [...t.saved.values()].filter((r) => !here.has(r.styleId));
  return [...rows, ...away].map((r) => { const p = t.plans.get(r.styleId); return p ? { ...r, ganttPlan: { ...p.ganttPlan, actualQty: r.ganttPlan?.actualQty ?? p.ganttPlan.actualQty }, follow: p.follow, trial: true } : r; });
}
const late = (rows: any[]) => rows.filter((r) => r.ganttPlan?.risk === 'CRITICAL').length;
export const lateBefore = (t: Trial) => late([...t.saved.values()]);
export const lateAfter = (t: Trial) => late([...t.plans.values()]);
