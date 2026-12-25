/** Lines, machines, days and skills that the released bulletins and the line plan ask for. The server gives the jobs; here they are only spread and added up. */
import { weekOf } from './quality';

export type Kind = { key: string; name: string };
export type PlanJob = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; merchandiser: string | null; qty: number; ccd: string | null; lines: { line: string; floor: string; factory: string; pct: number }[]; start: string; finish: string; days: [string, number][];
  smv: number | null; released: boolean; manpower: number | null; perHour: number | null; hours: number; efficiency: number | null; dailyTarget: number | null; changeover: number | null; machineQty: number | null; machines: (Kind & { qty: number })[]; untyped: number;
  operations: (Kind & { code: string; operation: string; people: number })[]; /** job whose bulletin is used: a repeat lot has none of its own */ operationsOf: string | null;
};
export type PlanData = { from: string; to: string; jobs: PlanJob[]; stock: (Kind & { factory: string; have: number })[]; skills: (Kind & { factory: string | null; person: string; who: string; line: string; operation: string; level: number })[] };
export type LineJob = PlanJob & { id: string; line: string; floor: string; factory: string; place: string; linePcs: number; lineDays: [string, number][]; /** working days between the job before and this one; below 0 they overlap */ gap: number | null; /** days from the last sewing day to the ship date */ margin: number | null };

const DAY = 864e5, between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Working days after a and before b; Sunday is off (0 = the next working day). Below 0: that many days are shared. */
export function gapDays(a: string, b: string) {
  if (b <= a) { let n = 0; for (let d = Date.parse(b); d <= Date.parse(a); d += DAY) if (new Date(d).getUTCDay() !== 0) n++; return -n; }
  let n = 0; for (let d = Date.parse(a) + DAY; d < Date.parse(b); d += DAY) if (new Date(d).getUTCDay() !== 0) n++; return n;
}
/** One row per job and line, in the order in which the line sews them. */
export function lineJobs(jobs: PlanJob[]): LineJob[] {
  const rows = jobs.flatMap((j) => { const most = Math.max(...j.lines.map((l) => l.pct), 1); return j.lines.map((l, i) => { const lineDays = j.days.map(([d, p]): [string, number] => [d, Math.round((p * l.pct) / most)]); return { ...j, ...l, id: `${j.styleId}|${i}`, place: `${l.factory}|${l.line}`, linePcs: Math.round((j.qty * l.pct) / 100), lineDays, gap: null as number | null, margin: j.ccd ? between(j.finish, j.ccd) : null }; }); });
  rows.sort((a, b) => a.factory.localeCompare(b.factory) || byName(a.floor || '~', b.floor || '~') || byName(a.line || '~', b.line || '~') || a.start.localeCompare(b.start) || a.finish.localeCompare(b.finish));
  let place = '', last = ''; for (const r of rows) { if (r.place !== place) { place = r.place; last = ''; } if (r.line && last) r.gap = gapDays(last, r.start); if (r.finish > last) last = r.finish; }
  return rows;
}

export type MachineRow = Kind & { have: number | null; weeks: Record<string, number>; most: number; short: number; jobs: { week: string; day: string; line: string; jobNo: string; buyer: string; qty: number }[] };
/** Without any machine list of the factory nothing is called short.
 * Machines of each type on the heaviest day of every week. Two jobs on one line on one day share the machines of the line. */
export function machinePlan(rows: LineJob[], stock: PlanData['stock'], factories: string[], from = '', to = '9'): { weeks: string[]; types: MachineRow[] } {
  const need = new Map<string, { name: string; days: Map<string, Map<string, { qty: number; job: LineJob }>> }>(), weeks = new Set<string>();
  for (const r of rows) for (const [d] of r.lineDays) if (d >= from && d <= to) {
    weeks.add(weekOf(d)); const list = [...r.machines, ...(r.untyped > 0 ? [{ key: '', name: 'Type not given', qty: r.untyped }] : [])];
    for (const m of list) { const t = need.get(m.key) || { name: m.name, days: new Map() }; need.set(m.key, t); const day = t.days.get(d) || new Map(); t.days.set(d, day); const at = r.line ? r.place : r.id, was = day.get(at); if (!was || was.qty < m.qty) day.set(at, { qty: m.qty, job: r }); }
  }
  const own = stock.filter((s) => factories.includes(s.factory)), types = [...need].map(([key, t]): MachineRow => {
    const best: Record<string, number> = {}, jobs: MachineRow['jobs'] = [], top = new Map<string, string>();
    for (const [d, lines] of t.days) { const w = weekOf(d), sum = [...lines.values()].reduce((a, x) => a + x.qty, 0); if (sum > (best[w] || 0)) { best[w] = sum; top.set(w, d); } }
    for (const [w, d] of [...top].sort()) for (const { qty, job } of t.days.get(d)!.values()) jobs.push({ week: w, day: d, line: job.line, jobNo: job.jobNo, buyer: job.buyer, qty });
    const mine = own.filter((s) => s.key === key), have = key && mine.length ? mine.reduce((a, s) => a + s.have, 0) : null, most = Math.max(0, ...Object.values(best));
    return { key, name: t.name, have, weeks: best, most, short: key && own.length ? Math.max(0, most - (have || 0)) : 0, jobs };
  });
  return { weeks: [...weeks].sort(), types: types.sort((a, b) => Number(!a.key) - Number(!b.key) || b.short - a.short || b.most - a.most) };
}

export type SkillRow = { id: string; job: LineJob; kind: Kind; need: number; /** null: nobody of the line is in the skill matrix */ have: number | null; short: number; people: string[]; operations: { operation: string; code: string; people: number; known: string[]; /** who should sit there; each person of the line only once in a job */ best: { who: string; level: number; /** knows this operation, not only the machine */ exact: boolean }[] }[] };
const GOOD = 3, plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Seats of a job filled from the skill matrix: first who knows the operation (operations that few people know come first, the highest level wins), then who knows the machine. */
export function seats(operations: PlanJob['operations'], line: PlanData['skills']) {
  const best = operations.map((): { who: string; level: number; exact: boolean }[] => []), taken = new Set<string>(), able = line.filter((s) => s.level >= GOOD).sort((a, b) => b.level - a.level || a.who.localeCompare(b.who));
  const knows = operations.map((o) => able.filter((s) => s.key === o.key && plain(s.operation) === plain(o.operation))), order = operations.map((_, i) => i).sort((a, b) => new Set(knows[a].map((s) => s.person)).size - new Set(knows[b].map((s) => s.person)).size);
  for (const exact of [true, false]) for (const i of order) for (const s of exact ? knows[i] : able.filter((x) => x.key === operations[i].key)) { if (best[i].length >= Math.max(1, Math.round(operations[i].people))) break; if (!taken.has(s.person)) { taken.add(s.person); best[i].push({ who: s.who, level: s.level, exact }); } }
  return best;
}
/** Operators that a job needs on each machine, against the people of its line who work alone on that machine (level 3 and up). */
export function skillPlan(rows: LineJob[], skills: PlanData['skills']): SkillRow[] {
  return rows.filter((r) => r.operations.length).flatMap((job) => {
    const line = skills.filter((s) => s.line === job.line && (!s.factory || s.factory === job.factory) && !!job.line), best = seats(job.operations, line), kinds = new Map(job.operations.map((o) => [o.key, { key: o.key, name: o.name }]));
    return [...kinds.values()].map((kind) => {
      const mine = job.operations.filter((o) => o.key === kind.key), need = Math.ceil(mine.reduce((a, o) => a + o.people, 0)), able = line.filter((s) => s.key === kind.key && s.level >= GOOD), people = [...new Map(able.map((s) => [s.person, s.who])).values()].sort();
      return { id: `${job.id}|${kind.key}`, job, kind, need, have: line.length ? people.length : null, short: line.length ? Math.max(0, need - people.length) : 0, people, operations: mine.map((o) => ({ operation: o.operation, code: o.code, people: o.people, known: [...new Set(able.filter((s) => plain(s.operation) === plain(o.operation)).map((s) => s.who))], best: best[job.operations.indexOf(o)] })) };
    });
  });
}
/** Pieces of every line and day. */
export const planDates = (rows: LineJob[], from: string, to: string) => [...new Set(rows.flatMap((r) => r.lineDays.map(([d]) => d)))].filter((d) => d >= from && d <= to).sort();
