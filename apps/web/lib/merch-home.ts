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

/** The choices of the work dashboard: a click on a card, a bar or a line sets one of them (lib/cross-filter.ts). */
export type WorkFilter = { stage: string; due: string; section: string; team: string; merchandiser: string };
export const NO_WORK_FILTER: WorkFilter = { stage: '', due: '', section: '', team: '', merchandiser: '' };
export const NO_MERCH = 'No merchandiser', NO_TEAM = 'No team';
/** Work order sheets to make stand among the pending work as `wo:<kind>`; the step each kind is for says whether it is delayed. */
export const WO: Record<string, [name: string, step: string]> = { TRIMS: ['Trims work order', 'trims'], PRINTING: ['Printing work order', 'printing'], EMBROIDERY: ['Embroidery work order', 'embroidery'] };
export const dueName = (key: string, tasks: TrackTask[]) => (key.startsWith('wo:') ? WO[key.slice(3)]?.[0] : tasks.find((t) => t.key === key)?.name) || key;
const openOrLate = (row: TrackRow, i: number) => row.cells[i][0] === 'run' || row.cells[i][0] === 'late';
/** Does the job fit every choice? `skip` leaves one out, for the chart of that kind. */
export function fitsWork(row: TrackRow, tasks: TrackTask[], stages: string[], f: WorkFilter, skip?: keyof WorkFilter) {
  const on = (k: keyof WorkFilter) => (k === skip ? '' : f[k]);
  if (on('stage') && stages[stageNow(row, tasks, stages)] !== on('stage')) return false;
  if (on('due').startsWith('wo:')) { if (!row.woDue?.includes(on('due').slice(3))) return false; }
  else if (on('due')) { const i = tasks.findIndex((t) => t.key === on('due')); if (i < 0 || !openOrLate(row, i)) return false; }
  if (on('team') && (row.team || NO_TEAM) !== on('team')) return false;
  if (on('section') && (row.hold < 0 || tasks[row.hold].owner !== on('section'))) return false;
  if (on('merchandiser') && (row.merchandiser || NO_MERCH) !== on('merchandiser')) return false;
  return true;
}
export type DueLine = { key: string; name: string; jobs: number; qty: number; late: number };
/** Work that is open on the jobs for one section, task by task (also the tasks in `more`, e.g. trims in-house for a merchandiser). Tasks nobody has open are left out. */
export function dueLines(rows: TrackRow[], tasks: TrackTask[], owner: string, more: string[] = []): DueLine[] {
  return tasks.map((t, i): DueLine | null => {
    if (t.owner !== owner && !more.includes(t.key)) return null;
    const l: DueLine = { key: t.key, name: t.name, jobs: 0, qty: 0, late: 0 };
    for (const r of rows) if (openOrLate(r, i)) { l.jobs++; l.qty += r.qty; if (r.cells[i][0] === 'late') l.late++; }
    return l.jobs ? l : null;
  }).filter((l): l is DueLine => !!l);
}
/** Work order sheets still to make, per kind. Delayed: the day of the step itself is over. */
export function woLines(rows: TrackRow[], tasks: TrackTask[]): DueLine[] {
  return Object.entries(WO).map(([kind, [name, step]]) => {
    const i = tasks.findIndex((t) => t.key === step), l: DueLine = { key: `wo:${kind}`, name, jobs: 0, qty: 0, late: 0 };
    for (const r of rows) if (r.woDue?.includes(kind)) { l.jobs++; l.qty += r.qty; if (i >= 0 && r.cells[i][0] === 'late') l.late++; }
    return l;
  }).filter((l) => l.jobs);
}
export type PersonLine = { name: string; jobs: number; qty: number; late: number };
/** Jobs in hand per merchandiser (or per team, with `of`), and how many of them are delayed anywhere; the one with the most delayed jobs first. */
export function byPerson(rows: TrackRow[], of: (r: TrackRow) => string = (r) => r.merchandiser || NO_MERCH): PersonLine[] {
  const by = new Map<string, PersonLine>();
  for (const r of rows) { const name = of(r), l = by.get(name) || { name, jobs: 0, qty: 0, late: 0 }; l.jobs++; l.qty += r.qty; if (r.hold >= 0) l.late++; by.set(name, l); }
  return [...by.values()].sort((a, b) => b.late - a.late || b.jobs - a.jobs);
}
