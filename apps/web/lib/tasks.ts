/** Tasks of all departments: which are late, waiting or stopped. */
import { LIMIT } from './limits';
import { filterQuality, QualityFilter, Tone } from './quality';

export type Task = {
  id: string; title: string; module: string; role: string | null; /** the department may do it, not only one person */ shared: boolean; ownerId: string | null; owner: string | null; status: 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED'; priority: string; blockedReason: string | null;
  jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; dueOn: string | null; createdAt: string; completedAt: string | null; by: string | null; closedBy: string | null; closeNote: string | null;
  /** this user may change it */ mine: boolean; /** it is this user's own work */ own: boolean; /** it closes when the work is saved */ auto: boolean;
  /** step of the production flow */ flow?: string | null; /** what the section before has delivered and still waits here */ qty?: number | null; unit?: string | null; /** the section it comes from */ from?: string | null; readyAt?: string | null;
};
export type TaskData = { me: string; rows: Task[]; roles: { code: string; name: string }[]; people: { id: string; name: string; roles: string[] }[] };
export type TaskState = 'LATE' | 'BLOCKED' | 'SOON' | 'OPEN' | 'COMING' | 'DONE';
const DAY = 86400_000, dayIn = (t: string) => new Date(Date.parse(t) + 6 * 3600_000).toISOString().slice(0, 10), days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export const isOpen = (t: Task) => t.status !== 'COMPLETED';
/** The section before has not delivered yet: planned work, nothing to do now. */
export const isComing = (t: Task) => isOpen(t) && !!t.flow && !t.readyAt;
/** Days since the work arrived. */
export const waited = (t: Task, today: string) => Math.max(0, days(dayIn(t.readyAt || t.createdAt), today));
/** Days over the due date; minus is still to go. */
export const over = (t: Task, today: string) => (t.dueOn ? days(t.dueOn, today) : null);
export function taskState(t: Task, today: string): TaskState {
  if (!isOpen(t)) return 'DONE';
  if (t.status === 'BLOCKED') return 'BLOCKED';
  if (isComing(t)) return 'COMING';
  const o = over(t, today);
  if (o !== null) return o > 0 ? 'LATE' : o >= -LIMIT.taskAmber ? 'SOON' : 'OPEN';
  const w = waited(t, today); return w > LIMIT.taskRed ? 'LATE' : w > LIMIT.taskAmber ? 'SOON' : 'OPEN';
}
export const STATE_TONE: Record<TaskState, Tone> = { LATE: 'due', BLOCKED: 'due', SOON: 'mid', OPEN: 'done', COMING: '', DONE: '' };
const RANK: Record<TaskState, number> = { BLOCKED: 0, LATE: 1, SOON: 2, OPEN: 3, COMING: 4, DONE: 5 };
const hurry = (t: Task) => ({ CRITICAL: 0, HIGH: 1 })[t.priority] ?? 2;
/** What to do first: stopped, late, then the nearest date, the more urgent and the longest waiting. */
export const byUrgency = (today: string) => (a: Task, b: Task) => RANK[taskState(a, today)] - RANK[taskState(b, today)] || hurry(a) - hurry(b) || (a.dueOn || '9').localeCompare(b.dueOn || '9') || a.createdAt.localeCompare(b.createdAt);

/** `floor` of the filter is the department, `line` the state. */
export function cutTasks(rows: Task[], f: QualityFilter, today: string, nameOf: (role: string | null) => string) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return filterQuality(rows, { ...f, floor: '', line: '', q: '' }).filter((t) => (!f.floor || nameOf(t.role) === f.floor) && (!f.line || taskState(t, today) === f.line)
    && (!words.length || (() => { const s = `${t.jobNo} ${t.styleNo} ${t.buyer} ${t.title} ${t.owner || ''} ${nameOf(t.role)}`.toLowerCase(); return words.every((w) => s.includes(w)); })()));
}
/** What a user sees: work to do now, and work that is still with the section before. */
export const nowOf = (rows: Task[]) => rows.filter((t) => isOpen(t) && !isComing(t));
export const comingOf = (rows: Task[]) => { const all = rows.filter(isComing), own = all.filter((t) => t.own); return own.length ? own : all; };
export const qtyText = (t: Task) => (t.qty ? `${Math.round(t.qty).toLocaleString('en-US')} ${t.unit || ''}`.trim() : '');
export type DeptTile = { name: string; open: number; late: number; blocked: number; soon: number; done: number; /** average days from given to done */ took: number | null };
export function deptTiles(rows: Task[], today: string, nameOf: (role: string | null) => string): DeptTile[] {
  const m = new Map<string, DeptTile & { sum: number }>();
  for (const t of rows) {
    if (isComing(t)) continue;
    const name = nameOf(t.role), x = m.get(name) || { name, open: 0, late: 0, blocked: 0, soon: 0, done: 0, took: null, sum: 0 }, s = taskState(t, today);
    if (s === 'DONE') { x.done++; x.sum += Math.max(0, Date.parse(t.completedAt!) - Date.parse(t.createdAt)) / DAY; } else { x.open++; if (s === 'LATE') x.late++; if (s === 'BLOCKED') x.blocked++; if (s === 'SOON') x.soon++; }
    m.set(name, x);
  }
  return [...m.values()].map(({ sum, ...x }) => ({ ...x, took: x.done ? Math.round((sum / x.done) * 10) / 10 : null })).sort((a, b) => b.late + b.blocked - (a.late + a.blocked) || b.open - a.open || a.name.localeCompare(b.name));
}
export const tileTone = (x: DeptTile): Tone => (x.late || x.blocked ? 'due' : x.soon ? 'mid' : x.open ? 'done' : '');
