/** Line plan: words and small rules that the board and its panels share. */
export const DAY_RANGES = [7, 15, 30, 60] as const;
/** The days that were chosen fill the width; on a small screen they keep a width that can be read and the chart scrolls. */
export const dayWidth = (room: number, columns: number, days: number) => Math.max(days <= 7 ? 40 : days <= 15 ? 32 : days <= 30 ? 20 : days <= 60 ? 10 : 6, Math.floor((room / Math.max(1, columns)) * 10) / 10);
/** As many whole words as fit into a bar, the first ones first: nothing is cut in the middle. */
export function fitText(parts: (string | null | undefined | false)[], room: number, charWidth: number) {
  const list = parts.filter(Boolean) as string[], fits = (t: string) => t.length * charWidth <= room; if (!list.length) return '';
  let out = list[0]; if (!fits(out)) { out = out.split(' ')[0]; return fits(out) ? out : ''; }
  for (const p of list.slice(1)) { if (!fits(`${out} · ${p}`)) break; out += ` · ${p}`; }
  return out;
}
/** The plan with the days it has on one line; a job on several lines can have other dates on each. The same rule as `lineSpan` on the server. */
export function planOn(g: any, factory: string, line: string) { const own = g?.lineDates?.[`${factory}|${line}`.toUpperCase()]; return own ? { ...g, startDate: own[0], finishDate: own[1] } : g; }
/** "T-shirt 5, Polo 2" */
export function itemMix(rows: { itemGroup?: string }[]) { const m = new Map<string, number>(); for (const r of rows) { const k = (r.itemGroup || 'Other').split(' / ')[0]; m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join(', '); }
/** How a line suits a job: g = same item and in time, a = in time, x = too late or no machines left. */
export const suitOf = (l: { spare: number | null; barred?: boolean; parts: { key: string; got: number; max: number }[] }) => { const item = l.parts.find((p) => p.key === 'item'); return l.barred || (l.spare !== null && l.spare < 0) ? 'x' : item && item.got >= item.max * 0.7 ? 'g' : 'a'; };

/** Same codes as DELAY_REASONS in apps/api/src/planning.ts. */
export const DELAY_REASONS: [string, string][] = [
  ['FABRIC', 'Fabric late'], ['TRIMS', 'Trims late'], ['PRINT_EMB', 'Print or embroidery late'], ['CUTTING', 'Cutting late'], ['SAMPLE_PP', 'PP sample or size set'], ['FILE', 'File handover late'],
  ['BUYER', 'Buyer change or approval'], ['LINE_BUSY', 'Line still busy'], ['LOW_OUTPUT', 'Low output'], ['MACHINE', 'Machine'], ['MANPOWER', 'Manpower'], ['OTHER', 'Other'],
];
export const delayName = (code?: string | null) => DELAY_REASONS.find(([k]) => k === code)?.[1] || '';

const DAY = 864e5, dayNo = (d: string) => Math.round(Date.parse(d.slice(0, 10)) / DAY);
export type Bar<T> = { row: T; start: string; finish: string; /** days from 1 January 1970, with the part of the day */ from: number; to: number; lane: number };
/**
 * Bars of one line, one after another. A line that ends one job and starts the next on the same day splits that day between them.
 * Jobs with more days in common are a clash: the second gets a lane of its own, so two jobs never lie in one place. A line that is shared on purpose has lanes and no clash.
 */
export function lineBars<T>(rows: T[], days: (r: T) => { start: string; finish: string; shared?: boolean }) {
  const list = rows.map((row) => { const { start, finish, shared } = days(row); return { row, start: start.slice(0, 10), finish: finish.slice(0, 10), shared: !!shared, from: dayNo(start), to: dayNo(finish) + 1, lane: 0 }; }).sort((a, b) => a.start.localeCompare(b.start) || a.finish.localeCompare(b.finish)), clashes: [T, T][] = [], lanes: (typeof list)[] = [];
  const both = (a: (typeof list)[number], b: (typeof list)[number]) => { const n = Math.min(a.to, b.to) - Math.max(a.from, b.from); return n >= 2 || (n === 1 && b.to < a.to); };
  list.forEach((b, i) => {
    for (const a of list.slice(0, i)) if (both(a, b) && !(a.shared && b.shared)) clashes.push([a.row, b.row]);
    const at = lanes.findIndex((l) => !l.some((a) => both(a, b))); b.lane = at < 0 ? lanes.length : at; (lanes[b.lane] ||= []).push(b);
  });
  for (const lane of lanes) {
    const on = new Map<number, (typeof list)>(); for (const b of lane) for (const d of new Set([b.from, b.to - 1])) on.set(d, lane.filter((x) => x.from <= d && x.to > d));
    const cut = lane.map((b) => { const first = on.get(b.from)!, last = on.get(b.to - 1)!; return [b.from + first.indexOf(b) / first.length, b.to - 1 + (last.indexOf(b) + 1) / last.length]; });
    lane.forEach((b, i) => { [b.from, b.to] = cut[i]; });
  }
  return { bars: list as Bar<T>[], clashes, lanes: Math.max(1, lanes.length) };
}
export type DayEntry = { date: string; name?: string; factor?: number; work?: 'GENERAL' | 'OT'; hours?: number; floor?: string };
/** Closed days and "+day" for opened ones, with the hours worked on an opened day. */
export type Calendar = Set<string> & { hours?: Map<string, number> };
/** The days of the factory, or of one sewing floor ("NFL|Sewing-01"): closed days, and "+day" for a Sunday or holiday that was opened. The same rule as `closedSet` on the server. */
export const closedDays = (list: DayEntry[] = [], floor?: string): Calendar => {
  const hours = new Map<string, number>(), out = Object.assign(new Set<string>(), { hours }), put = (h: DayEntry) => { const day = h.date.slice(0, 10), f = Number(h.factor ?? 0), open = f > 0, n = h.hours || (open && f < 1 ? f * 8 : 0); if (open && n) hours.set(day, n); else hours.delete(day); out.delete(open ? day : `+${day}`); out.add(open ? `+${day}` : day); };
  list.filter((h) => !h.floor).forEach(put); if (floor) list.filter((h) => h.floor === floor).forEach(put); return out;
};
export const isOff = (day: string, closed: { has(d: string): boolean }) => closed.has(day) || (new Date(day).getUTCDay() === 0 && !closed.has(`+${day}`));
/** What a day counts for in a plan of so many hours a day: a whole day, or the part that is worked on an opened Sunday. The same rule as `holidaysOn` on the server. */
export const dayPart = (day: string, closed: Calendar, jobHours: number) => Math.min(1, (closed.hours?.get(day) || jobHours) / jobHours);
/** The pieces of each day, when some days count only in part. */
export function spreadTargets(targets: number[], parts: number[]) {
  let at = 0; return parts.map((part) => { let left = part, q = 0; while (left > 1e-6) { const i = Math.floor(at + 1e-6), step = Math.min(left, i + 1 - at); q += (targets[i] || 0) * step; at += step; left -= step; } return Math.round(q); });
}
/** Machines in use on every day of a floor: the lines added up; of two jobs on one line on a day the larger. The same rule as `floorTable` on the server. Keys: "floor~day". */
export function floorLoads(jobs: { floor: string; line: string; machines: number; start: string; finish: string }[], from: string, to: string) {
  const lines = new Map<string, Map<string, number>>();
  for (const j of jobs) for (let n = dayNo(j.start > from ? j.start : from), end = dayNo(j.finish < to ? j.finish : to); n <= end; n++) { const key = `${j.floor}~${new Date(n * DAY).toISOString().slice(0, 10)}`, m = lines.get(key) || new Map<string, number>(); m.set(j.line, Math.max(m.get(j.line) || 0, j.machines)); lines.set(key, m); }
  return new Map([...lines].map(([k, m]) => [k, Math.ceil([...m.values()].reduce((a, b) => a + b, 0) - 1e-6)] as const));
}
/** The days of the chart without the days off, and the place of a date (days since 1970, with the part of the day) among them. */
export function dayColumns(from: string, count: number, off: (day: string) => boolean) {
  const first = dayNo(from), days: string[] = [], before: number[] = [], on: boolean[] = [];
  for (let i = 0; i < count; i++) { const d = new Date((first + i) * DAY).toISOString().slice(0, 10), shown = !off(d); before.push(days.length); on.push(shown); if (shown) days.push(d); }
  const at = (x: number) => { const p = x - first, i = Math.floor(p); return p <= 0 ? 0 : p >= count ? days.length : before[i] + (on[i] ? p - i : 0); };
  return { days, at };
}
/** Free working days between the jobs of a line, from `from` on. */
export function lineGaps(bars: { start: string; finish: string }[], from: string, closed: { has(d: string): boolean }) {
  const out: { start: string; finish: string; days: number }[] = [], iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10); let end = dayNo(from) - 1;
  for (const b of [...bars].sort((a, x) => a.start.localeCompare(x.start))) {
    let days = 0; for (let d = end + 1; d < dayNo(b.start); d++) if (!isOff(iso(d), closed)) days++;
    if (days) out.push({ start: iso(end + 1), finish: iso(dayNo(b.start) - 1), days });
    end = Math.max(end, dayNo(b.finish));
  }
  return out;
}
export type FollowStep = { key: string; label: string; start: string | null; end: string | null; taStart: string | null; taEnd: string | null };
export type Follow = { days: number; steps: FollowStep[] };
export type TrialPlan = { styleId: string; ganttPlan: any; follow: Follow };
/** A what-if: the changes in the order they were made, what the server calculated from them, and the rows as they are saved. */
export type Trial = { changes: any[]; plans: Map<string, TrialPlan>; saved: Map<string, any> };
export const newTrial = (): Trial => ({ changes: [], plans: new Map(), saved: new Map() });
/** The rows with the plans of the trial on them; a job that the trial moved here from other days is added. */
export function withTrial(rows: any[], t: Trial | null) {
  if (!t?.plans.size) return rows;
  const here = new Set(rows.map((r) => r.styleId)), away = [...t.saved.values()].filter((r) => !here.has(r.styleId));
  return [...rows, ...away].map((r) => { const p = t.plans.get(r.styleId); return p ? { ...r, ganttPlan: { ...p.ganttPlan, actualQty: r.ganttPlan?.actualQty ?? p.ganttPlan.actualQty }, follow: p.follow, trial: true } : r; });
}
const late = (rows: any[]) => rows.filter((r) => r.ganttPlan?.risk === 'CRITICAL').length;
export const lateBefore = (t: Trial) => late([...t.saved.values()]);
export const lateAfter = (t: Trial) => late([...t.plans.values()]);
