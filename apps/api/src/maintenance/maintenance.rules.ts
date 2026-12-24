import { machineKey, txt } from './sheet.rules';

export type Need = { name: string; key: string; qty: number };
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
/** Machines of a job: the released bulletin, otherwise the figures of the line plan. `untyped` is a total without machine types. */
export function jobMachines(meta: any): { machines: Need[]; untyped: number; released: boolean } {
  const ie = meta?.ieBulletin || {}, plan = meta?.ganttPlan || {}, released = ['RELEASED', 'COMPLETED'].includes(String(ie.status || '').toUpperCase());
  const src = released ? ie : plan, by = new Map<string, Need>();
  for (const x of Array.isArray(src.machineRequirements) ? src.machineRequirements : []) { const name = txt(x?.machineType), qty = num(x?.qty); if (!name || !qty) continue; const key = machineKey(name), had = by.get(key); if (had) had.qty += qty; else by.set(key, { name, key, qty }); }
  const machines = [...by.values()], typed = machines.reduce((a, m) => a + m.qty, 0);
  return { machines, untyped: Math.max(0, num(src.machineQty) - typed), released };
}

export type Times = { reportedAt: Date; startedAt?: Date | null; fixedAt?: Date | null };
/** Broken, then repair started, then fixed; never in the future. */
export function timeProblem(t: Times, now: Date): string | null {
  const late = new Date(+now + 5 * 60_000); // clocks of two PCs differ a little
  if ([t.reportedAt, t.startedAt, t.fixedAt].some((x) => x && x > late)) return 'The time is in the future';
  if (t.startedAt && t.startedAt < t.reportedAt) return 'The repair cannot start before the machine broke down';
  if (t.fixedAt && (!t.startedAt || t.fixedAt < t.startedAt)) return 'The repair cannot end before it started';
  return null;
}
