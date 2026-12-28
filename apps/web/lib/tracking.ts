/** Order tracking: what the cells of the list say. The state of every task comes from the server (apps/api/src/merch/tracking.rules.ts). */
export type TrackState = 'done' | 'late' | 'run' | 'plan' | 'na';
/** plan = last day of the T&A where the job has one; real = the day a section really finished it */
export type Cell = [state: TrackState, date: string | null, late: number, pct: number | null, plan?: string | null, real?: string | null];
export type TrackTask = { key: string; stage: number; name: string; owner: string; /** keys of the tasks before it */ needs?: string[]; /** counted, but no column of Order Tracking: its page shows it */ hidden?: boolean };
export type TrackRow = { id: string; styleId: string | null; jobNo: string; buyer: string; styleNo: string; item: string | null; image?: string | null; qty: number; merchandiser: string | null; /** team of the job's sub-brand (quota lines) */ team?: string | null; /** kinds of work order sheet still to make: TRIMS, PRINTING, EMBROIDERY */ woDue?: string[]; merchandiserId?: string | null; mine: boolean; shipDate: string | null; cells: Cell[]; /** place of the task the job is stuck on, -1 for none */ hold: number; /** a style without a job: an order is expected, so its yarn is due; and the estimated requisition is sent */ yarnDue?: boolean; yarnAsked?: boolean };

export type StageCell = { state: TrackState; /** the task the cell speaks of */ task: number; late: number; date: string | null; done: number; of: number };
/** One stage of a job in one cell: the task that is late, else the one that is open, else the day the stage ends. */
export function stageCell(row: TrackRow, tasks: TrackTask[], stage: number): StageCell {
  const at = tasks.map((t, i) => (t.stage === stage && !t.hidden ? i : -1)).filter((i) => i >= 0 && row.cells[i][0] !== 'na'), is = (s: TrackState) => at.filter((i) => row.cells[i][0] === s);
  const done = is('done').length, late = is('late'), run = is('run'), last = at.map((i) => row.cells[i][1]).filter(Boolean).sort().at(-1) || null, base = { done, of: at.length, late: 0, date: last };
  if (!at.length) return { ...base, state: 'na', task: -1 };
  if (done === at.length) return { ...base, state: 'done', task: -1 };
  if (late.length) { const i = late.includes(row.hold) ? row.hold : late.reduce((a, b) => (row.cells[b][2] > row.cells[a][2] ? b : a)); return { ...base, state: 'late', task: i, late: row.cells[i][2] }; }
  if (run.length) return { ...base, state: 'run', task: run[0] };
  return { ...base, state: 'plan', task: -1 };
}
/** Work of this section that is open or late on the job. */
export const dueFor = (row: TrackRow, tasks: TrackTask[], section: string | null) => (section ? tasks.map((t, i) => i).filter((i) => tasks[i].owner === section && ['run', 'late'].includes(row.cells[i][0])) : []);
/** The job is late at another section. */
export const stuckElsewhere = (row: TrackRow, tasks: TrackTask[], section: string | null) => row.hold >= 0 && tasks[row.hold].owner !== section;
/** In one line: who the job is stuck on, or what is open now. */
export function standing(row: TrackRow, tasks: TrackTask[]): { tone: 'late' | 'run' | 'done'; who: string; what: string; late: number } {
  if (row.hold >= 0) return { tone: 'late', who: tasks[row.hold].owner, what: tasks[row.hold].name, late: row.cells[row.hold][2] };
  const open = row.cells.findIndex((c) => c[0] === 'run');
  return open < 0 ? { tone: 'done', who: '', what: '', late: 0 } : { tone: 'run', who: tasks[open].owner, what: tasks[open].name, late: 0 };
}
