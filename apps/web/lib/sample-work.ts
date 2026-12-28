/** The work of the sample room, step by step: what can be done now, what comes, what was done. Pages Sample Room > Dashboard and Daily Work. */
import { SampleLine, soonDay } from './sample-list';
import type { TrackTask } from './tracking';

/** What is saved with a tick: the ROOM_STEPS of apps/api/src/samples/schedule.rules.ts. */
export type RoomStep = 'pattern' | 'knit' | 'dye' | 'fabric' | 'trims' | 'cut' | 'printOut' | 'printIn' | 'embOut' | 'embIn' | 'sewStart' | 'sewn' | 'finish' | 'handover' | 'send';
type Queue = { /** task of the sample tracking */ key: string; name: string; /** the ticks, in the order of the work */ steps: [RoomStep, string][]; /** day of the T&A it has to be ready on */ due: (r: SampleLine) => string | null | undefined };
const T = (r: SampleLine) => r.tna || {};
/** The last day knitting or dyeing wrote for its own work; without it the T&A of the sample counts. */
const own = (r: SampleLine, k: 'knitEnd' | 'dyeEnd') => r.colours.map((c) => c.cloth?.[k] || '').sort().at(-1) || null;
export const QUEUES: Queue[] = [
  { key: 'pattern', name: 'Pattern', steps: [['pattern', 'Pattern ready']], due: (r) => T(r).Cutting?.s },
  { key: 'knit', name: 'Knitting', steps: [['knit', 'Knitted']], due: (r) => own(r, 'knitEnd') || T(r).Knitting?.e },
  { key: 'dye', name: 'Dyeing', steps: [['dye', 'Dyed']], due: (r) => own(r, 'dyeEnd') || T(r).Dyeing?.e },
  { key: 'fabric', name: 'Fabric in', steps: [['fabric', 'Fabric received']], due: (r) => (T(r).AOP || T(r).Dyeing)?.e },
  { key: 'trims', name: 'Trims in', steps: [['trims', 'Trims received']], due: (r) => T(r).Sewing?.s },
  { key: 'cut', name: 'Cutting', steps: [['cut', 'Cut']], due: (r) => T(r).Cutting?.e },
  { key: 'print', name: 'Print', steps: [['printOut', 'Sent'], ['printIn', 'Back']], due: (r) => T(r).Print?.e },
  { key: 'emb', name: 'Embroidery', steps: [['embOut', 'Sent'], ['embIn', 'Back']], due: (r) => T(r).Print?.e },
  { key: 'sew', name: 'Sewing', steps: [['sewStart', 'Started'], ['sewn', 'Sewn']], due: (r) => T(r).Sewing?.e },
  { key: 'finish', name: 'Finishing', steps: [['finish', 'Finished']], due: (r) => r.due },
  { key: 'sent', name: 'Send to buyer', steps: [['handover', 'Given to merchandiser'], ['send', 'Sent to buyer']], due: (r) => r.due },
];
export type Work = { row: SampleLine; queue: string; state: 'todo' | 'coming' | 'done'; /** the next tick, or the one to take back */ step: RoomStep; due: string | null; /** the T&A is not approved: its days are worked out */ est: boolean; late: boolean; /** day of the last tick */ on: string | null };
export const isPriority = (r: SampleLine) => r.colours.some((c) => c.priority);
/** Which sample goes first: special priority, then PP (the file handover waits for it), then what is late against its T&A, then by day. */
export const rankOf = (r: SampleLine, late: boolean) => (isPriority(r) ? 0 : r.group === 'PP' ? 1 : late ? 2 : 3);
export const RANK = ['Special', 'PP', 'Delayed', ''];
export const byUrgency = (a: Pick<Work, 'row' | 'late' | 'due'>, b: Pick<Work, 'row' | 'late' | 'due'>) => rankOf(a.row, a.late) - rankOf(b.row, b.late) || (a.due || '9').localeCompare(b.due || '9') || a.row.styleNo.localeCompare(b.row.styleNo);
/** Days a finished step stays in the list. */
export const DONE_DAYS = 7;
const NOT_YET = ['To order', 'T&A pending', 'Returned by Planning', 'Cancelled', 'Dropped'], OUTSIDE = ['order', 'tna', 'yarn', 'trimsOrder'], ENOUGH = ['IN_HOUSE', 'NOT_NEEDED'];

/** Every step of every sample that is in the sample room, one entry each. */
export function workOf(rows: SampleLine[], tasks: TrackTask[], today: string): Work[] {
  const at = new Map(tasks.map((t, i) => [t.key, i])), from = soonDay(today, -DONE_DAYS), out: Work[] = [];
  for (const row of rows) {
    if (NOT_YET.includes(row.status)) continue;
    const cell = (k: string) => row.cells[at.get(k)!], done = (k: string) => ['done', 'na'].includes(cell(k)[0]);
    // SMS, PP and APP get fabric of their own; every other sample is made from fabric that is there, unless Planning approved knitting days for it.
    const own = row.from === 'ERP' || ['SMS', 'PP'].includes(row.group) || /\bapp\b/i.test(row.kind) || !['', 'TO_APPROVE'].includes(row.tnaState);
    // The monthly report says nothing about pattern and trims until they hold the sample up; SMS and PP are sewn with the real trims, so these are asked for until the cutting.
    const silent = (k: string) => row.from === 'REPORT' && (((k === 'knit' || k === 'dye') && !own) || (k === 'pattern' && row.status !== 'Pattern due') || (k === 'trims' && !row.trims && row.status !== 'Trims due')), asks = (k: string) => !silent(k) || (k === 'trims' && ['SMS', 'PP'].includes(row.group) && !done('cut'));
    for (const q of QUEUES) {
      const [state] = cell(q.key), track = row.track, first = q.steps[0][0], last = q.steps.at(-1)![0], began = first !== last && (first === 'sewStart' ? !!track.sewStart || row.status === 'Sewing running' || (row.from === 'ERP' && row.sewn > 0) : !!track[first as 'printOut'] || (state !== 'plan' && row.status === 'Print / Emb out' && !track.printOut && !track.embOut));
      if (state === 'na' || (q.key === 'trims' && row.trims && ENOUGH.includes(row.trims) && !track.trims)) continue;
      const base = { row, queue: q.key, est: row.tnaState === 'TO_APPROVE' };
      if (state === 'done') { const on = last === 'send' ? row.sentAt : last === 'sewn' ? cell('sew')[1] : track[last as 'cut'] || null; if (on && on >= from) out.push({ ...base, state: 'done', step: last, due: null, late: false, on }); continue; }
      if (row.ended || !asks(q.key)) continue;
      const needs = tasks[at.get(q.key)!].needs || [], ready = began || needs.every((k) => OUTSIDE.includes(k) || done(k) || silent(k)), due = q.due(row) || cell(q.key)[1] || row.due;
      out.push({ ...base, state: ready ? 'todo' : 'coming', step: began ? last : first, due, late: !!due && due < today, on: (began && track[first as 'printOut']) || null });
    }
  }
  return out;
}
export type QueueSum = { key: string; name: string; todo: number; /** delayed and to do now */ todoLate: number; late: number; today: number; week: number; coming: number; done: number; pcs: number };
/** One line per section for the dashboard. Late, today and the next seven days count what is to do and what still comes: the section has to plan for both. */
export function sumWork(work: Work[], today: string): QueueSum[] {
  const soon = soonDay(today, 7);
  return QUEUES.map((q) => { const l = work.filter((w) => w.queue === q.key), todo = l.filter((w) => w.state === 'todo'), open = l.filter((w) => w.state !== 'done'); return { key: q.key, name: q.name, todo: todo.length, todoLate: todo.filter((w) => w.late).length, pcs: todo.reduce((n, w) => n + w.row.qty, 0), late: open.filter((w) => w.late).length, today: open.filter((w) => w.due === today).length, week: open.filter((w) => w.due && w.due > today && w.due <= soon).length, coming: open.length - todo.length, done: l.length - open.length }; });
}
/** Work of one step by the day it is due: what is late in one bar, each of the next days, and the rest. */
export function dueDays(open: Work[], today: string, days = 10) {
  const end = soonDay(today, days - 1), one = (id: string, l: Work[]) => ({ id, n: l.length, pcs: l.reduce((n, w) => n + w.row.qty, 0) });
  return [one('late', open.filter((w) => w.late)), ...Array.from({ length: days }, (_, i) => soonDay(today, i)).map((d) => one(d, open.filter((w) => w.due === d))), one('later', open.filter((w) => !w.due || w.due > end))];
}
export const inDay = (w: Work, id: string, today: string, days = 10) => (id === 'late' ? w.late : id === 'later' ? !w.due || w.due > soonDay(today, days - 1) : w.due === id);
