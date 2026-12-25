/** Line plan: words and small rules that the board and its panels share. */
export const ZOOM = { DAY: 50, WEEK: 22, MONTH: 10 } as const;
export type Zoom = keyof typeof ZOOM;

/** Same codes as DELAY_REASONS in apps/api/src/planning.ts. */
export const DELAY_REASONS: [string, string][] = [
  ['FABRIC', 'Fabric late'], ['TRIMS', 'Trims late'], ['PRINT_EMB', 'Print or embroidery late'], ['CUTTING', 'Cutting late'], ['SAMPLE_PP', 'PP sample or size set'], ['FILE', 'File handover late'],
  ['BUYER', 'Buyer change or approval'], ['LINE_BUSY', 'Line still busy'], ['LOW_OUTPUT', 'Low output'], ['MACHINE', 'Machine'], ['MANPOWER', 'Manpower'], ['OTHER', 'Other'],
];
export const delayName = (code?: string | null) => DELAY_REASONS.find(([k]) => k === code)?.[1] || '';

/** Bars of one line that share a day go under each other. Gives the row of every bar, in the order of the list, and the number of rows. */
export function stackBars(bars: { start: string; finish: string }[]) {
  const order = bars.map((b, i) => ({ ...b, i })).sort((a, b) => a.start.localeCompare(b.start) || a.finish.localeCompare(b.finish)), ends: string[] = [], at: number[] = [];
  for (const b of order) { let k = ends.findIndex((e) => e < b.start); if (k < 0) k = ends.length; ends[k] = b.finish; at[b.i] = k; }
  return { at, rows: Math.max(1, ends.length) };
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
