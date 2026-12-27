/** The figures of the merchandising dashboard: where the jobs stand, who they are stuck on, and orders against shipments by month. */
import { isShipped, MerchRow, monthName } from './merch';
import { stageCell, TrackRow, TrackTask } from './tracking';

/** The stage a job is in: where it is stuck, else where work is open, else the first stage that is not finished. -1 when all are. */
export function stageNow(row: TrackRow, tasks: TrackTask[], stages: string[]) {
  if (row.hold >= 0) return tasks[row.hold].stage;
  const open = row.cells.findIndex((c) => c[0] === 'run');
  return open >= 0 ? tasks[open].stage : stages.findIndex((_, s) => !['done', 'na'].includes(stageCell(row, tasks, s).state));
}
export type StageLine = { stage: string; jobs: number; qty: number; late: number };
export function byStage(rows: TrackRow[], tasks: TrackTask[], stages: string[]): StageLine[] {
  const out = stages.map((stage) => ({ stage, jobs: 0, qty: 0, late: 0 }));
  for (const r of rows) { const s = stageNow(r, tasks, stages); if (s < 0) continue; out[s].jobs++; out[s].qty += r.qty; if (r.hold >= 0) out[s].late++; }
  return out;
}
export type StuckLine = { owner: string; jobs: number; qty: number; /** the most days a job is late there */ worst: number };
/** The sections that jobs are stuck on, the one with the most jobs first. */
export function stuckBy(rows: TrackRow[], tasks: TrackTask[]): StuckLine[] {
  const by = new Map<string, StuckLine>();
  for (const r of rows) { if (r.hold < 0) continue; const owner = tasks[r.hold].owner, l = by.get(owner) || { owner, jobs: 0, qty: 0, worst: 0 }; l.jobs++; l.qty += r.qty; l.worst = Math.max(l.worst, r.cells[r.hold][2]); by.set(owner, l); }
  return [...by.values()].sort((a, b) => b.jobs - a.jobs || b.worst - a.worst);
}
/** A buyer's answer is open or late on the job: approval of a sample, a lab dip, a strike-off, or the order itself. */
export const withBuyer = (row: TrackRow, tasks: TrackTask[]) => tasks.some((t, i) => t.owner === 'Buyer' && ['run', 'late'].includes(row.cells[i][0]));

export type MonthLine = { id: string; name: string; /** orders confirmed in the month */ inJobs: number; inQty: number; inValue: number; /** shipments due in the month */ dueJobs: number; dueQty: number; dueValue: number; shipped: number; left: number };
/** This year from January, and every later month that has a shipment. Value counts the jobs whose price this login may see. */
export function monthLines(jobs: MerchRow[], today: string): MonthLine[] {
  const by = new Map<string, MonthLine>(), from = `${today.slice(0, 4)}-01`, line = (id: string) => { let l = by.get(id); if (!l) by.set(id, (l = { id, name: monthName(id), inJobs: 0, inQty: 0, inValue: 0, dueJobs: 0, dueQty: 0, dueValue: 0, shipped: 0, left: 0 })); return l; };
  for (const r of jobs) {
    const got = r.orderDate?.slice(0, 7), due = r.shipDate?.slice(0, 7);
    if (got && got >= from) { const l = line(got); l.inJobs++; l.inQty += r.qty; l.inValue += r.orderValue || 0; }
    if (due && due >= from) { const l = line(due); l.dueJobs++; l.dueQty += r.qty; l.dueValue += r.orderValue || 0; l.shipped += Math.min(r.shipped, r.qty); l.left += isShipped(r) ? 0 : Math.max(0, r.qty - r.shipped); }
  }
  return [...by.values()].sort((a, b) => a.id.localeCompare(b.id));
}
