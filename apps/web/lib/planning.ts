import { group, sum } from './cutting';
import { Tone } from './quality';
import { LIMIT } from './limits';
import { fmtDate } from './format';
import { slotOf } from './ta';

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
export const toShip = (j: PlanRow) => (j.shipped ? 0 : Math.max(0, j.orderQty - j.ship));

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
export type LoadRow = { styleId: string; section: string; start: string; end: string; qty: number; slot: string; part: number; /** still to be done */ left?: number; /** at a supplier: takes no capacity of ours */ out?: true; vendor?: string; /** asked for by Planning */ asked?: number; /** free days between the steps before and after */ min?: string; max?: string };
export type Head = { jobNo: string; buyer: string; styleNo: string; orderQty: number; merchandiser: string | null; ccd: string | null; factory?: string | null };
export type Section = { section: string; label: string; unit: string; daily: number; /** taken from what the floor made, not written by Planning */ auto?: boolean; sundayFactor: number; undated: number; slots: { slot: string; days: number; capacity: number }[] };
export type CapacityData = { from: string; months: number; thresholds: { greenMax: number; amberMax: number }; holidays: { date: string; name: string; factor?: number }[]; sections: Section[]; slots: string[]; rows: LoadRow[]; jobs: Record<string, Head>; samples: { section: string; label: string; unit: string; limit: number; slots: { slot: string; qty: number }[] }[]; can: boolean };

/** Open work whose last day has passed: no slot of its own. */
export const BEHIND = 'behind';
/** "2027-01-3" → 21.01 to 31.01 */
export const slotTitle = (slot: string) => { const d = slotDays(slot); return `${fmtDate(d.from)} to ${fmtDate(d.to)}`; };
export function slotDays(slot: string) {
  const [y, m, n] = slot.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate(), mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-${['01', '11', '21'][n - 1]}`, to: `${y}-${mm}-${['10', '20', String(last)][n - 1]}` };
}
export const loadPct = (demand: number, capacity: number) => (capacity > 0 ? Math.round((demand / capacity) * 1000) / 10 : null);
export const loadTone = (pct: number | null, t: CapacityData['thresholds']): Tone => (pct === null || pct === 0 ? '' : pct > t.amberMax ? 'due' : pct > t.greenMax ? 'mid' : 'done');
/** Days of full work that a quantity takes. */
export const workDays = (qty: number, daily: number) => (daily > 0 && qty > 0 ? Math.max(1, Math.round(qty / daily)) : 0);
export type Cell = { demand: number; capacity: number; days: number; pct: number | null; mine: number; jobs: number; tone: Tone };
/** The row of a section for what its suppliers do. */
export const outside = (section: string) => `${section}~out`;
/** Every cell of the plan: all jobs, and the part of the jobs that the filter has found. Work outside has cells of its own. A period before `now` has no colour: it cannot be planned any more. */
export function cells(d: CapacityData, found: Set<string> | null, now = ''): Map<string, Cell> {
  const by = group(d.rows, (r) => `${r.out ? outside(r.section) : r.section}|${r.slot}`);
  return new Map(d.sections.flatMap((s) => [s.section, outside(s.section)].flatMap((name) => [{ slot: BEHIND, days: 0, capacity: 0 }, ...s.slots].map((c) => {
    const rows = by.get(`${name}|${c.slot}`) || [], demand = sum(rows, (r) => r.part), mine = found ? rows.filter((r) => found.has(r.styleId)) : rows, capacity = name === s.section ? c.capacity : 0, pct = loadPct(demand, capacity);
    return [`${name}|${c.slot}`, { demand, capacity, days: c.days, pct, mine: sum(mine, (r) => r.part), jobs: new Set(mine.map((r) => r.styleId)).size, tone: c.slot < now ? '' : loadTone(pct, d.thresholds) }] as [string, Cell];
  }))));
}

/** Open work of a section on its slots, over the days it works, as the server does it (spread in actuals.rules.ts). */
export function spreadOpen(left: number, start: string, end: string, s: Pick<Section, 'sundayFactor'>, holidays: CapacityData['holidays'], today: string): Map<string, number> {
  if (!(left > 0)) return new Map();
  if (end < today) return new Map([[BEHIND, left]]);
  const off = new Map(holidays.map((h) => [h.date.slice(0, 10), Number(h.factor ?? 0)])), days: [string, number][] = [], out = new Map<string, number>();
  for (let d = start > today ? start : today, i = 0; d <= end && i < 800; d = addDays(d, 1), i++) days.push([slotOf(d), off.get(d) ?? (new Date(d).getUTCDay() === 0 ? s.sundayFactor : 1)]);
  const total = sum(days, ([, w]) => w);
  for (const [slot, w] of days) { const q = left * (total ? w / total : 1 / days.length); if (q > 0) out.set(slot, (out.get(slot) || 0) + q); }
  return out;
}

/** The last day of the period in which the work behind is caught up beside the planned work; null: nothing is behind, '': not in the months on the screen. */
export function clearBy(s: Section, map: Map<string, Cell>, now: string): string | null {
  let carry = map.get(`${s.section}|${BEHIND}`)?.demand || 0; if (carry <= 0) return null;
  for (const c of s.slots) if (c.slot >= now) { carry = Math.max(0, carry + map.get(`${s.section}|${c.slot}`)!.demand - c.capacity); if (carry < 0.5) return slotDays(c.slot).to; }
  return '';
}

export type Change = { start?: string; end?: string; /** goes to a supplier */ outQty?: number };
export type Effect = { slot: string; capacity: number; before: number; after: number };
/** The periods that a change of one job touches, before and after. */
export function effectOf(d: CapacityData, map: Map<string, Cell>, section: string, styleId: string, c: Change, today: string): Effect[] {
  const s = d.sections.find((x) => x.section === section), l = d.rows.find((r) => r.styleId === styleId && r.section === section && !r.out); if (!s || !l) return [];
  const open = l.left ?? l.qty, was = spreadOpen(open, l.start, l.end, s, d.holidays, today), next = spreadOpen(Math.max(0, open - (c.outQty || 0)), c.start || l.start, c.end || l.end, s, d.holidays, today);
  return [...new Set([...was.keys(), ...next.keys()])].filter((slot) => map.has(`${section}|${slot}`)).sort((a, b) => Number(b === BEHIND) - Number(a === BEHIND) || a.localeCompare(b)).flatMap((slot) => {
    const cell = map.get(`${section}|${slot}`)!, by = (next.get(slot) || 0) - (was.get(slot) || 0); return Math.abs(by) < 0.5 ? [] : [{ slot, capacity: cell.capacity, before: cell.demand, after: Math.max(0, cell.demand + by) }];
  });
}

export type Advice = { styleId: string; kind: 'DATE' | 'OUT'; start: string; end: string; qty: number; /** what it takes off the period */ gain: number };
const MOST = 5;
/**
 * How a period over its capacity gets back under it. First dates: a job goes into its free days, between its own steps before and after and not past the
 * ship date, where no other period gets over. What is still too much goes to a supplier: first from jobs that have not started, the largest first.
 */
export function suggest(d: CapacityData, map: Map<string, Cell>, section: string, slot: string, today: string): Advice[] {
  const s = d.sections.find((x) => x.section === section), here = map.get(`${section}|${slot}`); if (!s || !here || slot === BEHIND || slot < slotOf(today) || here.demand <= here.capacity) return [];
  const load = new Map(s.slots.map((c) => [c.slot, map.get(`${section}|${c.slot}`)!.demand])), room = new Map(s.slots.map((c) => [c.slot, c.capacity])), out: Advice[] = [], least = here.capacity * 0.01;
  let over = here.demand - here.capacity;
  const jobs = d.rows.filter((r) => r.section === section && r.slot === slot && !r.out && r.part > least).sort((a, b) => b.part - a.part);
  for (const l of jobs.slice(0, 60)) {
    if (over < 1 || out.length >= MOST) break;
    const ship = d.jobs[l.styleId]?.ccd, max = [l.max || l.end, ...(ship ? [ship] : [])].sort()[0], min = [l.min || l.start, today].sort()[1], open = l.left ?? l.qty, was = spreadOpen(open, l.start, l.end, s, d.holidays, today), running = l.start <= today;
    let best: (Advice & { put: Map<string, number> }) | null = null;
    // A running job keeps its start and gets more days at the end; the others move as they are.
    for (let n = 1; n <= 60; n++) for (const by of running ? [n] : [n, -n]) {
      const start = running ? l.start : addDays(l.start, by), end = addDays(l.end, by); if (end > max || (!running && start < min)) continue;
      const put = spreadOpen(open, start, end, s, d.holidays, today), gain = l.part - (put.get(slot) || 0);
      if (gain <= least || gain <= (best?.gain || 0) + least || (best && best.gain >= over)) continue;
      if ([...put].some(([k, q]) => k !== slot && q > (was.get(k) || 0) && (!room.has(k) || load.get(k)! - (was.get(k) || 0) + q > room.get(k)!))) continue;
      best = { styleId: l.styleId, kind: 'DATE', start, end, qty: open, gain, put };
    }
    if (!best) continue;
    const { put, ...advice } = best;
    for (const k of new Set([...was.keys(), ...put.keys()])) if (load.has(k)) load.set(k, load.get(k)! - (was.get(k) || 0) + (put.get(k) || 0));
    over -= advice.gain; out.push(advice);
  }
  const step = s.unit === 'KG' ? 10 : 100, moved = new Set(out.map((a) => a.styleId));
  for (const l of [...jobs].sort((a, b) => Number(a.start <= today) - Number(b.start <= today))) {
    if (over < 1 || out.length >= MOST + 2) break; if (moved.has(l.styleId)) continue;
    const open = l.left ?? l.qty, qty = Math.min(open, Math.ceil((over * open) / l.part / step) * step), gain = (qty * l.part) / open;
    over -= gain; out.push({ styleId: l.styleId, kind: 'OUT', start: l.start, end: l.end, qty: Math.round(qty), gain });
  }
  return out;
}

/** Load of the slot a step ends in and of `reach` slots before and after it, in our own factory: without and with this job, as its dates stand on the screen. */
export type Near = { slot: string; before: number | null; after: number | null };
export function nearSlots(d: CapacityData, map: Map<string, Cell>, section: string, styleId: string, p: { start: string; end: string; qty: number; outside?: boolean }, today: string, reach = 1): Near[] {
  const s = d.sections.find((x) => x.section === section); if (!s || !p.start || !p.end || p.end < p.start) return [];
  const own = d.rows.filter((r) => r.styleId === styleId && r.section === section && !r.out), mine = spreadOpen(p.outside ? 0 : own.length ? own[0].left ?? own[0].qty : p.qty, p.start, p.end, s, d.holidays, today), at = d.slots.indexOf(slotOf(p.end)); if (at < 0) return [];
  return Array.from({ length: 2 * reach + 1 }, (_, i) => at - reach + i).map((i) => { const slot = d.slots[i], c = slot && map.get(`${section}|${slot}`); if (!c || slot < slotOf(today)) return { slot: slot || '', before: null, after: null }; const base = Math.max(0, c.demand - sum(own.filter((r) => r.slot === slot), (r) => r.part)); return { slot, before: loadPct(base, c.capacity), after: loadPct(base + (mine.get(slot) || 0), c.capacity) }; });
}
type Dates = Record<string, { s: string; e: string }>;
/** The T&A row of the order workflow of each section. */
export const LOAD_ROW: Record<string, string> = { knit: 'knitting', dye: 'dyeing', cut: 'cutting', print: 'printing', emb: 'embroidery', sew: 'sewing', fin: 'finishing' };
const kgRow = (k: string) => k === 'knit' || k === 'dye';
/** Sections whose slot is over its limit with this job. */
export const fullRows = (d: CapacityData, map: Map<string, Cell>, id: string, rows: Dates, qty: number, kg: number, today: string) => Object.keys(rows).filter((k) => LOAD_ROW[k] && (nearSlots(d, map, LOAD_ROW[k], id, { start: rows[k].s, end: rows[k].e, qty: kgRow(k) ? kg : qty }, today)[1]?.after || 0) > d.thresholds.amberMax);
/** The dates some working days earlier, when that leaves fewer sections over their limit. A little early, never late: at most eight days, and never into the past. */
export function earlier(d: CapacityData, map: Map<string, Cell>, id: string, rows: Dates, qty: number, kg: number, today: string): { days: number; rows: Dates; over: number; was: number } | null {
  const off = new Set(d.holidays.filter((h) => !(Number(h.factor ?? 0) > 0)).map((h) => h.date.slice(0, 10))), back = (day: string, n: number) => { let x = day; while (n > 0) { x = addDays(x, -1); if (new Date(x).getUTCDay() !== 0 && !off.has(x)) n--; } return x; };
  const was = fullRows(d, map, id, rows, qty, kg, today).length; let best: { days: number; rows: Dates; over: number; was: number } | null = null;
  for (let n = 1; n <= 8 && was; n++) { const next = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.s && r.e && !['prefinal', 'final', 'exf'].includes(k) ? { ...r, s: back(r.s, n), e: back(r.e, n) } : r])); if (Object.values(next).some((r) => r.s && r.s < today)) break; const over = fullRows(d, map, id, next, qty, kg, today).length; if (over < (best?.over ?? was)) best = { days: n, rows: next, over, was }; }
  return best;
}
