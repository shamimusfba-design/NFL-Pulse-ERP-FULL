/** Which sewing line suits a job, and the order of jobs on tables and machines. Pure calculations; the controller reads the data. */
export type Op = { key: string; people: number };
/** The machines of a layout from its start to its end, one entry for every operator. */
export const layout = (ops: Op[]) => ops.flatMap((o) => Array<string>(Math.max(1, Math.round(o.people))).fill(o.key));
/** Machines of the new layout that cannot stay where they stand: all less the longest common sequence of both layouts. */
export function machineMoves(now: string[], next: string[]) {
  let p = Array<number>(next.length + 1).fill(0);
  for (const u of now) { const q = [0]; next.forEach((v, i) => q.push(u === v ? p[i] + 1 : Math.max(p[i + 1], q[i]))); p = q; }
  return next.length - p[next.length];
}
/** Lines that usually sew a buyer, best first. A wish of Planning that only raises the rating, never a rule. */
const HOME: Record<string, string[]> = { ONLY: ['NFL|2'], 'Only & Sons': ['NFL|1'], 'Name It': ['NFL|3'], "Sainsbury's": ['NFL|3'], OVS: ['NCL', 'NFL|1'], UTG: ['NCL', 'NFL|1'] };
export const floorId = (factory: string, floor: string) => `${factory}|${floor.match(/\d+/)?.[0].replace(/^0+/, '') || ''}`;
export function floorFit(buyer: string, factory: string, floor: string) { const at = (HOME[buyer] || ['NCL']).findIndex((h) => h === factory || h === floorId(factory, floor)); return at < 0 ? 0 : at ? 0.6 : 1; }

export type Part = { key: string; label: string; got: number; max: number; text: string };
export type RateInput = {
  /** 1 same item and sub-item beside it, 0.7 same item, 0.4 sewn here before, 0 new; null = item not known */
  item: number | null; itemText: string; moves: { moved: number; all: number } | null; skill: { have: number; need: number } | null; /** pieces made against the target on this line, same item */ past: number | null; spare: number | null; floor: number;
};
/** Rating out of 100. A part without data is left out of the sum and shown as "No data". */
export function rateLine(x: RateInput): { score: number; parts: Part[] } {
  const all: (Omit<Part, 'got'> & { share: number | null })[] = [
    { key: 'item', label: 'Item', max: 20, share: x.item, text: x.item === null ? 'No data' : x.itemText },
    { key: 'machine', label: 'Machine and sequence', max: 20, share: x.moves && x.moves.all ? 1 - x.moves.moved / x.moves.all : null, text: x.moves ? `${x.moves.all - x.moves.moved} of ${x.moves.all} stay` : 'No data' },
    { key: 'skill', label: 'Skill', max: 20, share: x.skill && x.skill.need ? Math.min(1, x.skill.have / x.skill.need) : null, text: x.skill ? `${x.skill.have} of ${x.skill.need} operators` : 'No data' },
    { key: 'past', label: 'Past performance', max: 10, share: x.past === null ? null : Math.max(0, Math.min(1, (x.past - 0.5) / 0.5)), text: x.past === null ? 'No data' : `${Math.round(x.past * 100)}% of target` },
    { key: 'ship', label: 'Ship date', max: 15, share: x.spare === null ? null : x.spare >= 5 ? 1 : x.spare >= 2 ? 0.7 : x.spare >= 0 ? 0.4 : 0, text: x.spare === null ? 'No data' : x.spare < 0 ? `${-x.spare} days late` : `${x.spare} days in hand` },
    { key: 'floor', label: 'Usual floor', max: 15, share: x.floor, text: x.floor === 1 ? 'Yes' : x.floor > 0 ? 'Sometimes' : 'No' },
  ];
  const known = all.filter((p) => p.share !== null), max = known.reduce((a, p) => a + p.max, 0);
  return { score: max ? Math.round((known.reduce((a, p) => a + p.max * p.share!, 0) / max) * 100) : 0, parts: all.map(({ share, ...p }) => ({ ...p, got: share === null ? -1 : Math.round(p.max * share) })) };
}

export type Busy = { styleId: string; start: string; finish: string };
/** The first free place on a line that is long enough: a gap, else behind the last job. `days` gives the finish for a start. */
export function firstPlace(busy: Busy[], from: string, next: (day: string) => string, finishOf: (start: string, prev: Busy | null) => string) {
  let prev: Busy | null = null, start = from;
  for (const b of [...busy].sort((a, x) => a.start.localeCompare(x.start) || a.finish.localeCompare(x.finish))) {
    if (b.start > start) { const s = next(start), f = finishOf(s, prev); if (f < b.start) return { start: s, finish: f, prev, next: b as Busy | null }; }
    if (!prev || b.finish >= prev.finish) prev = b;
    if (b.finish >= start) start = new Date(Date.parse(b.finish) + 864e5).toISOString().slice(0, 10);
  }
  const s = next(start); return { start: s, finish: finishOf(s, prev), prev, next: null as Busy | null };
}

export type SectionJob = { id: string; /** working days on one row */ days: Record<string, number>; rows: string[]; want: number; /** the job that is needed first goes first */ due?: string; running?: boolean; first?: boolean };
/** Jobs one after another on tables or machines, never two at a time. Times are working days counted from day 0. A row chosen by hand is the only one in `rows`. */
export function placeJobs(jobs: SectionJob[]) {
  const free = new Map<string, number>(), out = new Map<string, { row: string; start: number; end: number }>();
  const list = [...jobs].sort((a, b) => Number(!!b.running) - Number(!!a.running) || a.want - b.want || (a.due || '').localeCompare(b.due || '') || Number(!!b.first) - Number(!!a.first) || a.id.localeCompare(b.id));
  for (const j of list) {
    const best = j.rows.map((row) => { const start = Math.max(0, j.want, free.get(row) || 0); return { row, start, end: start + Math.max(0.1, j.days[row]) }; }).sort((a, b) => a.end - b.end)[0];
    if (best) { out.set(j.id, best); free.set(best.row, best.end); }
  }
  return out;
}
