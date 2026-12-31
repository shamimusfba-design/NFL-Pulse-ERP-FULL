/** Figures of the Planning Dashboard (Production). Every figure is of the jobs that the filters leave. */
import { group, sum } from './cutting';
import { addDays, daysBetween, passed, planSteps, isLateStep, PlanRow, slotDays, STEP_NAME, toShip } from './planning';
import { slotOf } from './ta';
import { monthOf, weekEnd, weekOf } from './week';

export type Insight = { today: string; jobs: { id: string; orderedOn: string | null; trims: string | null; trimsOrdered: boolean | null; target: number | null; run: { first: string; last: string; days: number; made: number } | null }[]; ships: { id: string; date: string; mode: string; qty: number }[] };
/** From the merchandising dashboard: the price is estimated from the CM where no FOB is entered. */
export type Money = { id: string; value: number; est: boolean; smv: number | null; cm: number | null };
export type TrimsState = 'IN' | 'ORDERED' | 'DUE' | 'NONE';
export const TRIMS_NAME: Record<TrimsState, string> = { IN: 'In-house', ORDERED: 'Ordered', DUE: 'Due', NONE: 'Not updated' };
export type DashRow = PlanRow & { value: number; smv: number | null; cm: number | null; orderedOn: string | null; trimsNow: TrimsState; trimsText: string; target: number | null; run: Insight['jobs'][number]['run'] };

export function trimsState(t: PlanRow['trims'], report: string | null, ordered: boolean | null): TrimsState {
  if (t?.items ? t.inHouse >= t.items : /^ok\b\.?$/i.test((report || '').trim())) return 'IN';
  return ordered ? 'ORDERED' : report?.trim() || t?.items || ordered === false ? 'DUE' : 'NONE';
}
export function joinRows(jobs: PlanRow[], money: Money[], insight: Insight | null): DashRow[] {
  const m = new Map(money.map((x) => [x.id, x])), f = new Map((insight?.jobs || []).map((x) => [x.id, x]));
  return jobs.map((j) => { const a = m.get(j.id), b = f.get(j.id), now = trimsState(j.trims, b?.trims || null, b?.trimsOrdered ?? null); return { ...j, value: a?.value || 0, smv: a?.smv || null, cm: a?.cm || null, orderedOn: b?.orderedOn || null, trimsNow: now, trimsText: now === 'DUE' ? b?.trims?.trim() || '' : '', target: b?.target || null, run: b?.run || null }; });
}

export type Period = 'month' | 'week' | 'slot';
export const periodOf = (p: Period, d: string | null | undefined) => (!d ? '' : p === 'month' ? monthOf(d) : p === 'week' ? weekOf(d) : slotOf(d));
/** The days of a month, a week or a slot. */
export const periodDays = (p: Period, id: string) => (p === 'week' ? { from: id, to: weekEnd(id) } : p === 'slot' ? slotDays(id) : { from: `${id}-01`, to: slotDays(`${id}-3`).to });

export type Line = { id: string; jobs: number; pcs: number; value: number; onLine: number; cut: number; sewn: number; packed: number; shipped: number; left: number; late: number; avgQty: number; smv: number | null; cm: number | null; lead: number | null };
/** Weighted by pieces, over the jobs that have the figure. */
const mean = (l: DashRow[], f: (j: DashRow) => number | null) => { const x = l.filter((j) => f(j) !== null && j.orderQty > 0), q = sum(x, (j) => j.orderQty); return q ? sum(x, (j) => f(j)! * j.orderQty) / q : null; };
export const isLate = (j: PlanRow, today: string) => !j.shipped && (j.slip > 0 || passed(j, today));
export function lineOf(id: string, l: DashRow[], today: string): Line {
  const lead = l.filter((j) => j.orderedOn && j.ccd && j.ccd > j.orderedOn), pcs = sum(l, (j) => j.orderQty);
  return { id, jobs: l.length, pcs, value: sum(l, (j) => j.value), onLine: sum(l, (j) => (j.lineName || j.shipped ? j.orderQty : 0)), cut: sum(l, (j) => j.cut), sewn: sum(l, (j) => j.sewn), packed: sum(l, (j) => j.packed), shipped: sum(l, (j) => j.ship), left: sum(l, toShip), late: l.filter((j) => isLate(j, today)).length,
    avgQty: l.length ? Math.round(pcs / l.length) : 0, smv: mean(l, (j) => j.smv), cm: mean(l, (j) => j.cm), lead: lead.length ? Math.round(sum(lead, (j) => daysBetween(j.orderedOn!, j.ccd!)) / lead.length) : null };
}
export const linesBy = <T extends DashRow>(rows: T[], key: (j: T) => string, today: string) => [...group(rows, key)].map(([id, l]) => lineOf(id, l, today));

/** A shipment this many days late goes by air to reach the buyer in time. A later ship date still leaves time to catch up. */
export const AIR_DAYS = 7, AIR_WITHIN = 45;
export const airRisk = (j: PlanRow, today: string) => !j.shipped && !!j.ccd && j.ccd >= today && j.ccd <= addDays(today, AIR_WITHIN) && j.slip >= AIR_DAYS;
/** The first open step that is past its day: what a late job waits for. */
export const waitsFor = (j: PlanRow, today: string) => { const s = planSteps(j).find((x) => isLateStep(x, today)); return s ? STEP_NAME[s.key] : ''; };

export type FloorWeek = { floor: string; week: string; load: number; can: number };
export type Overload = FloorWeek & { over: number; pct: number };
/** Floor weeks over their capacity, the fullest first. */
export const overloads = (cells: FloorWeek[]): Overload[] => cells.filter((c) => c.can > 0 && c.load > c.can).sort((a, b) => b.load / b.can - a.load / a.can).map((c) => ({ ...c, over: Math.round(c.load - c.can), pct: Math.round((c.load / c.can) * 100) }));
