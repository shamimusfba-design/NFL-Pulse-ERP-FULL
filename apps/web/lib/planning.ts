import { group, sum } from './cutting';
import { Tone, weekOf } from './quality';
import { LIMIT } from './limits';

export type Step = { key: string; start: string | null; end: string; done: boolean; on: string | null; days: number; reason?: string };
export type PlanRow = {
  id: string; orderId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; merchandiser: string | null; ccd: string | null; factory?: string | null; orderQty: number; stage: string; /** present status: every step that is running */ now: string[]; shipped: boolean;
  ta: 'APPROVED' | 'DRAFT' | 'NONE'; version: number; /** made by the ERP, not yet looked at by Planning */ auto?: boolean; /** days that are missing to the ship date */ short?: number; slip: number; exFactory: string | null; floor: string | null; lineId: string | null; lineName: string | null; planState: string | null; start: string | null; finish: string | null; forecast: string | null; sewingStatus: string;
  fabricRequired: number; fabricDelivered: number; fabricPct: number | null; trims: { items: number; inHouse: number } | null; cut: number; input: number; sewn: number; packed: number; ship: number; made?: Record<string, number>; steps: Step[];
};
export type Meeting = { id: string; styleId: string; jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; meetingDate: string; bottleneck: string; decision: string; revisedCommitmentDate: string; actionItems: { owner: string; department: string; action: string; dueDate: string; status: string }[]; recordedBy: string | null };
export type PlanData = { today: string; jobs: PlanRow[]; meetings: Meeting[]; can: boolean; canMeet: boolean };

/** Steps of the T&A in their order, with the department that does them. */
export const STEPS: [key: string, name: string, dept: string][] = [
  ['yarnDyeing', 'Yarn dyeing', 'Yarn'], ['knitting', 'Knitting', 'Knitting'], ['dyeing', 'Dyeing', 'Dyeing'], ['aop', 'AOP / brush', 'Dyeing'], ['trims', 'Trims in house', 'Trims store'], ['file', 'File handover', 'Merchandising'],
  ['testCutting', 'Size set', 'Technical'], ['pp', 'PP meeting', 'Merchandising'], ['cutting', 'Cutting', 'Cutting'], ['printing', 'Printing', 'Printing'], ['stone', 'Stone attach', 'Printing'], ['embroidery', 'Embroidery', 'Embroidery'], ['sewing', 'Sewing', 'Sewing'],
  ['garmentWash', 'Garment wash', 'Wash'], ['finishing', 'Finishing', 'Finishing'], ['preFinal', 'Pre-final inspection', 'Quality'], ['final', 'Final inspection', 'Quality'], ['exFactory', 'Ex-factory', 'Shipment'],
];
export const STEP_NAME = Object.fromEntries(STEPS.map(([k, n]) => [k, n])) as Record<string, string>;
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/** What Planning must look at before a T&A is approved. The factory's two rules: no PP meeting without trims, and the fabric at least a week before it. */
export function planChecks(end: Record<string, string | null | undefined>, start: Record<string, string | null | undefined>, short = 0) {
  const out: string[] = [], pp = end.pp, last = end.aop || end.dyeing;
  if (short > 0) out.push(`${short} days too short`);
  if (pp && end.trims && end.trims >= pp) out.push('Trims come after the PP meeting');
  if (pp && last && daysBetween(last, pp) < 7) out.push(daysBetween(last, pp) < 0 ? 'Fabric comes after the PP meeting' : `Fabric only ${daysBetween(last, pp)} days before the PP meeting`);
  if (pp && end.file && end.file > pp) out.push('File comes after the PP meeting');
  if (pp && start.cutting && start.cutting < pp) out.push('Cutting starts before the PP meeting');
  if (start.cutting && start.sewing && start.sewing < start.cutting) out.push('Sewing starts before cutting');
  if (end.sewing && end.exFactory && end.exFactory < end.sewing) out.push('Ex-factory is before the end of sewing');
  return out;
}
export const jobChecks = (j: PlanRow) => (j.shipped || j.cut > 0 ? [] : planChecks(Object.fromEntries(j.steps.map((s) => [s.key, s.end])), Object.fromEntries(j.steps.map((s) => [s.key, s.start])), j.short));
/** Jobs for which the ERP can make the T&A: no dates yet, a ship date ahead, nothing cut. */
export const canMake = (j: PlanRow, today: string) => !j.shipped && j.ta !== 'APPROVED' && !!j.ccd && j.ccd > today && !j.cut && !j.sewn && !j.ship && !j.steps.some((s) => s.key === 'cutting');

export const passed = (j: PlanRow, today: string) => !j.shipped && !!j.ccd && j.ccd < today;
/** Late and due steps. A step stands for its last day. */
export const isLateStep = (s: Step, today: string) => !s.done && s.end < today;
export const isDueStep = (s: Step, today: string) => !s.done && s.end >= today && s.end <= addDays(today, LIMIT.stepDue);
export const planSteps = (j: PlanRow) => j.steps.filter((s) => STEP_NAME[s.key]);
export const nextStep = (j: PlanRow) => (j.shipped ? null : planSteps(j).find((s) => !s.done) || null);
export const stepTone = (s: Step, today: string): Tone => (s.done ? (s.days > 0 ? 'mid' : 'done') : isLateStep(s, today) ? 'due' : isDueStep(s, today) ? 'mid' : '');

export type JobState = 'PASSED' | 'MISS' | 'LATE' | 'APPROVE' | 'NONE' | 'OK' | 'SHIPPED';
/** One word for a job, the worst first. */
export function stateOf(j: PlanRow, today: string): JobState {
  if (j.shipped) return 'SHIPPED';
  if (passed(j, today)) return 'PASSED';
  if (j.slip > 0) return 'MISS';
  if (j.ta === 'NONE') return 'NONE';
  if (planSteps(j).some((s) => isLateStep(s, today))) return 'LATE';
  return j.ta === 'DRAFT' ? 'APPROVE' : 'OK';
}
export const STATE_TONE: Record<JobState, Tone> = { PASSED: 'due', MISS: 'due', LATE: 'mid', APPROVE: 'mid', NONE: 'mid', OK: 'done', SHIPPED: 'done' };
export const toShip = (j: PlanRow) => (j.shipped ? 0 : Math.max(0, j.orderQty - j.ship));

/** The coming shipment weeks: pieces to ship, how far they are, and the worst job of the week. */
export function byWeek(jobs: PlanRow[], today: string) {
  const first = weekOf(today);
  return [...group(jobs.filter((j) => j.ccd && weekOf(j.ccd) >= first), (j) => weekOf(j.ccd))].map(([week, list]) => {
    const open = list.filter((j) => !j.shipped), states = open.map((j) => stateOf(j, today)), order = sum(list, (j) => j.orderQty), tone: Tone = states.some((s) => s === 'MISS' || s === 'PASSED') ? 'due' : states.some((s) => s !== 'OK') ? 'mid' : 'done';
    return { week, jobs: list.length, order, left: sum(list, toShip), sewn: order ? Math.min(100, Math.round((sum(list, (j) => Math.min(j.sewn, j.orderQty)) / order) * 100)) : 0, miss: states.filter((s) => s === 'MISS' || s === 'PASSED').length, late: states.filter((s) => s === 'LATE').length, tone };
  }).sort((a, b) => a.week.localeCompare(b.week));
}
/** Late and due work of every department, for jobs that can still ship in time. */
export function byStep(jobs: PlanRow[], today: string) {
  const live = jobs.filter((j) => !j.shipped && !passed(j, today));
  return STEPS.flatMap(([key, name, dept]) => {
    const rows = live.flatMap((j) => j.steps.filter((s) => s.key === key).map((s) => ({ j, s }))); if (!rows.length) return [];
    const late = rows.filter((r) => isLateStep(r.s, today)), due = rows.filter((r) => isDueStep(r.s, today)), open = rows.filter((r) => !r.s.done);
    return [{ key, name, dept, late: late.length, due: due.length, open: open.length, next: open.map((r) => r.s.end).filter((d) => d >= today).sort()[0] || null, worst: Math.max(0, ...late.map((r) => r.s.days)), tone: (late.length ? 'due' : due.length ? 'mid' : 'done') as Tone }];
  });
}
/** Jobs on which this step is open and late or due soon, the earliest first. */
export const withStep = (jobs: PlanRow[], key: string, today: string) => jobs.flatMap((j) => { const s = j.steps.find((x) => x.key === key); return s && !j.shipped && !passed(j, today) && !s.done ? [{ j, s }] : []; }).sort((a, b) => a.s.end.localeCompare(b.s.end));


// ---------- capacity ----------
export type LoadRow = { styleId: string; section: string; start: string; end: string; qty: number; slot: string; part: number };
export type Head = { jobNo: string; buyer: string; styleNo: string; orderQty: number; merchandiser: string | null; ccd: string | null; factory?: string | null };
export type Section = { section: string; label: string; unit: string; daily: number; sundayFactor: number; undated: number; slots: { slot: string; days: number; capacity: number }[] };
export type CapacityData = { from: string; months: number; thresholds: { greenMax: number; amberMax: number }; holidays: { date: string; name: string; factor?: number }[]; sections: Section[]; slots: string[]; rows: LoadRow[]; jobs: Record<string, Head>; samples: { section: string; label: string; unit: string; limit: number; slots: { slot: string; qty: number }[] }[]; can: boolean };

/** "2027-01-3" → 21.01 to 31.01 */
export function slotDays(slot: string) {
  const [y, m, n] = slot.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate(), mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-${['01', '11', '21'][n - 1]}`, to: `${y}-${mm}-${['10', '20', String(last)][n - 1]}` };
}
export const loadPct = (demand: number, capacity: number) => (capacity > 0 ? Math.round((demand / capacity) * 1000) / 10 : null);
export const loadTone = (pct: number | null, t: CapacityData['thresholds']): Tone => (pct === null || pct === 0 ? '' : pct > t.amberMax ? 'due' : pct > t.greenMax ? 'mid' : 'done');
/** Every cell of the plan: all jobs, and the part of the jobs that the filter has found. */
export function cells(d: CapacityData, found: Set<string> | null) {
  const by = group(d.rows, (r) => `${r.section}|${r.slot}`);
  return new Map(d.sections.flatMap((s) => s.slots.map((c) => { const rows = by.get(`${s.section}|${c.slot}`) || [], demand = sum(rows, (r) => r.part), mine = found ? rows.filter((r) => found.has(r.styleId)) : rows, pct = loadPct(demand, c.capacity); return [`${s.section}|${c.slot}` as string, { demand, capacity: c.capacity, days: c.days, pct, mine: sum(mine, (r) => r.part), jobs: new Set(mine.map((r) => r.styleId)).size, tone: loadTone(pct, d.thresholds) }] as const; })));
}
