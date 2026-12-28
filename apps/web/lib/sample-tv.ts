/** What stands on the TV of the sample room. Every figure comes from lib/room.ts, so the TV and the dashboard never differ. */
import { addDays, byExpected, cutLoads, isLive, isPlanned, monthBefore, planDays, planPcs, RoomData, RoomRow, runningBy, samplesIn, sewDays, sewMonths, sumOf, targetRows, Work } from './room';

const sum = <T>(l: T[], g: (x: T) => number) => l.reduce((n, x) => n + g(x), 0), pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const left = (r: RoomRow) => r.qty - r.sent, uniq = (l: (string | null | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))];
export type Count = { styles: number; pcs: number };
const count = (l: RoomRow[], pcs = left): Count => ({ styles: samplesIn(l), pcs: sum(l, pcs) });
/** One sample (style, type and round) on one line; its colours stand together. */
export type TvRow = { id: string; buyer: string; style: string; kind: string; colours: string; pcs: number; date: string | null; days: number; status: string; reason: string; line: string };
function lines(d: RoomData, l: RoomRow[], pcs = left): TvRow[] {
  const by = new Map<string, RoomRow[]>(); for (const r of [...l].sort(byExpected)) by.set(r.rowId, [...(by.get(r.rowId) || []), r]);
  return [...by].map(([id, x]) => ({ id, buyer: x[0].buyer, style: x[0].styleNo, kind: `${x[0].kind}${x[0].round > 1 ? ` ${x[0].round}` : ''}`, colours: uniq(x.map((r) => r.color)).join(', '), pcs: sum(x, pcs), date: x[0].expected, days: x[0].expected ? Math.max(0, Math.round((Date.parse(d.today) - Date.parse(x[0].expected)) / 864e5)) : 0, status: uniq(x.flatMap((r) => r.now)).join(' + '), reason: uniq(x.map((r) => r.delayReason)).join(', '), line: uniq(x.map((r) => shortLine(d.lines.find((n) => n.id === r.plan.SEW?.line)?.name || ''))).join(', ') }));
}
export const shortLine = (name: string) => name.replace('Salesman, Sample ', '').replace('Others from ', '');
/** The last working day before today: the one with a sewing target, or with pieces. */
function dayBefore(d: RoomData): { day: string; made: Map<string, number>; rows: ReturnType<typeof targetRows> } | null {
  for (let i = 1; i <= 7; i++) {
    const day = addDays(d.today, -i), told = d.produced.filter((p) => p.day === day), made = new Map<string, number>(), rows = targetRows(d, day), add = (id: string | null, n: number) => made.set(id || '', (made.get(id || '') || 0) + n);
    if (told.length) for (const p of told) add(p.line, p.pcs); else for (const m of d.made) if (m.what === 'SEW' && m.day === day) add(m.line, m.qty);
    if (made.size || sum(rows, (r) => r.target)) return { day, made, rows };
  }
  return null;
}
/** Load of the next days in % of the capacity; null where nothing can be made, a Sunday for example. */
function loadOn(d: RoomData, day: string, work: Work): number | null {
  if (work === 'SEW') { const l = targetRows(d, day); return pct(sum(l, (r) => r.plan), sum(l, (r) => r.target)); }
  const l = cutLoads(d, day, d.rows.filter((r) => isPlanned(d, r, 'CUT', day))); return pct(sum(l, (t) => t.used), sum(l, (t) => t.can));
}
const DATES = 11, DAYS = 7;
export function tvOf(d: RoomData) {
  const { today } = d, live = d.rows.filter(isLive), late = live.filter((r) => r.late), due = live.filter((r) => r.expected === today), planned = (w: Work) => d.rows.filter((r) => isPlanned(d, r, w, today)), sew = planned('SEW'), cut = planned('CUT'), sewLeft = (r: RoomRow) => planPcs(r, 'SEW');
  const coming = [...new Set(live.map((r) => r.expected).filter((x): x is string => !!x && x > today))].sort(), dates = [today, ...coming.slice(0, DATES)], after = live.filter((r) => r.expected && r.expected > dates.at(-1)!);
  const kinds = runningBy(live, (r) => r.kind), buyers = runningBy(live, (r) => r.buyer);
  const before = dayBefore(d), now = targetRows(d, today), extra = before && sum([...before.made].filter(([id]) => !d.lines.some((l) => l.id === id)), ([, n]) => n);
  const months = sewMonths(d, today.slice(0, 7)), month = [...new Set(d.produced.map((p) => p.day.slice(0, 7)))].sort().at(-1) || today.slice(0, 7), days = sewDays(d, month), made = sum(days, (x) => x.made), target = d.months[month]?.pcs || 0;
  // Delivered samples are counted in the month they were due; the last month that has any is shown.
  const quality = [0, 1, 2].map((n) => monthBefore(today.slice(0, 7), n)).map((m) => sumOf(d.rows.filter((r) => r.expected?.startsWith(m)), today, m)).find((s) => s.outStyles) || null;
  const words = uniq(live.flatMap((r) => r.now));
  return {
    running: count(live), due: count(due), late: count(late),
    dates: [{ id: 'late', ...count(late) }, ...dates.map((id) => ({ id, ...count(live.filter((r) => r.expected === id)) }))], after: count(after),
    kinds, buyers, stages: words.map((id) => ({ id, n: samplesIn(live.filter((r) => r.now.includes(id))) })),
    day: before && { day: before.day, target: sum(before.rows, (r) => r.target), made: sum([...before.made.values()], (n) => n) },
    lines: [...now.map((l, i) => ({ name: shortLine(l.name), today: l.target, target: before?.rows[i].target || 0, made: before?.made.get(l.line) || 0 })), ...(extra ? [{ name: 'PP and others', today: 0, target: 0, made: extra }] : [])],
    today: sum(now, (r) => r.target), load: planDays([], 'SEW', today, DAYS).map(({ day }) => ({ day, sew: loadOn(d, day, 'SEW'), cut: loadOn(d, day, 'CUT') })),
    tables: { due: lines(d, due), late: lines(d, late), sew: lines(d, sew, sewLeft), cut: lines(d, cut, (r) => r.qty) },
    month: { id: month, made, target, pct: pct(made, target), days }, months: months.filter((m) => m.target && m.made && m.month !== today.slice(0, 7)).slice(-6).map((m) => ({ ...m, pct: pct(m.made, m.target)! })), quality,
  };
}
export type Tv = ReturnType<typeof tvOf>;
/** The first ones, and the rest together. */
export const topOf = (l: Tv['kinds'], n: number) => (l.length <= n ? l : [...l.slice(0, n - 1), l.slice(n - 1).reduce((a, x) => ({ id: 'Others', n: a.n + x.n, late: a.late + x.late, pcs: a.pcs + x.pcs }), { id: 'Others', n: 0, late: 0, pcs: 0 })]);
/** The next table with rows, or the next part of this one. `at` counts parts of `size` rows. */
export function nextPart<K extends string>(sizes: [K, number][], tab: K, at: number, size: number): { tab: K; at: number } {
  const n = sizes.findIndex(([k]) => k === tab); if ((at + 1) * size < sizes[n][1]) return { tab, at: at + 1 };
  const next = [...sizes.slice(n + 1), ...sizes.slice(0, n + 1)].find(([, rows]) => rows); return { tab: next ? next[0] : tab, at: 0 };
}
