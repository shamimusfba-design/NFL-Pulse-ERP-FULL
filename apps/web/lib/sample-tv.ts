/** What stands on the TV of the sample room. Every figure comes from lib/room.ts, so the TV and the dashboard never differ. */
import { fmtDay, fmtNum } from './format';
import { addDays, byExpected, cutLoads, isLive, isPlanned, kpiOf, monthBefore, planDays, planPcs, RoomData, RoomRow, runningBy, samplesIn, sewDays, sewMonths, targetRows, Work } from './room';
import { monthText } from './week';

const sum = <T>(l: T[], g: (x: T) => number) => l.reduce((n, x) => n + g(x), 0), pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const left = (r: RoomRow) => r.qty - r.sent, uniq = (l: (string | null | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))];
export type Count = { styles: number; pcs: number };
const count = (l: RoomRow[], pcs = left): Count => ({ styles: samplesIn(l), pcs: sum(l, pcs) });
/** One sample (style, type and round) on one line; its colours stand together. */
export type TvRow = { id: string; buyer: string; style: string; kind: string; pcs: number; days: number; status: string; reason: string };
function lines(d: RoomData, l: RoomRow[], pcs = left): TvRow[] {
  const by = new Map<string, RoomRow[]>(); for (const r of [...l].sort(byExpected)) by.set(r.rowId, [...(by.get(r.rowId) || []), r]);
  return [...by].map(([id, x]) => ({ id, buyer: x[0].buyer, style: x[0].styleNo, kind: `${x[0].kind}${x[0].round > 1 ? ` ${x[0].round}` : ''}`, pcs: sum(x, pcs), days: x[0].expected ? Math.max(0, Math.round((Date.parse(d.today) - Date.parse(x[0].expected)) / 864e5)) : 0, status: uniq(x.flatMap((r) => r.now)).join(' + '), reason: uniq(x.map((r) => r.delayReason)).join(', ') }));
}
/** The plan of today, what is still open first. A sample that was cut or sewn today stays in the list as done, so that the floor sees how far it is. */
function planRows(d: RoomData, w: Work): TvRow[] {
  const over = (r: RoomRow) => !!r.plan[w] && (w === 'CUT' ? r.track.cut === d.today : r.sewnOn === d.today && r.sewn >= r.qty), l = d.rows.filter((r) => isPlanned(d, r, w, d.today) || over(r));
  const word = (x: RoomRow[]) => (x.every(over) ? (w === 'CUT' ? 'Cut ok' : 'Complete') : w === 'CUT' ? 'Need Cut' : x.some((r) => r.sewn > 0 || r.now.includes('Sewing Running')) ? 'Running' : 'Ready');
  return lines(d, l, (r) => (over(r) ? r.qty : planPcs(r, w))).map((t) => ({ ...t, status: word(l.filter((r) => r.rowId === t.id)) })).sort((a, b) => Number(DONE.includes(a.status)) - Number(DONE.includes(b.status)));
}
export const DONE = ['Cut ok', 'Complete'];
/** The stages of the board; the planned ones count with the ones that wait. */
const STAGE: [string, string[]][] = [['Fabric Due', []], ['Comments Due', []], ['Pattern Due', []], ['Need Cut', ['Cutting Plan']], ['Cut ok', []], ['Print Send', []], ['Emb Send', []], ['Print / Emb. ok', []], ['Ready for Sewing', ['Sewing Plan']], ['Sewing Running', []], ['Sewing Complete', []], ['Partial Delivery', []]];
const TRIM: [string, string][] = [['NOT_STARTED', 'Not ordered'], ['ORDERED', 'Ordered'], ['PARTLY_IN_HOUSE', 'Partial'], ['IN_HOUSE', 'In-house'], ['', 'No update']];
export const shortLine = (name: string) => name.replace('Salesman, Sample ', '').replace('Others from ', '');
/** The last working day before today: the last one with a sewing target. Nothing is told of it before its pieces are entered. */
function dayBefore(d: RoomData): { day: string; made: Map<string, number>; rows: ReturnType<typeof targetRows> } | null {
  for (let i = 1; i <= 7; i++) {
    const day = addDays(d.today, -i), told = d.produced.filter((p) => p.day === day), made = new Map<string, number>(), rows = targetRows(d, day), add = (id: string | null, n: number) => made.set(id || '', (made.get(id || '') || 0) + n);
    if (!sum(rows, (r) => r.target)) continue;
    if (told.length) for (const p of told) add(p.line, p.pcs); else for (const m of d.made) if (m.what === 'SEW' && m.day === day) add(m.line, m.qty);
    return made.size ? { day, made, rows } : null;
  }
  return null;
}
/** Load of the next days in % of the capacity; null where nothing can be made, a Sunday for example. */
function loadOn(d: RoomData, day: string, work: Work): number | null {
  if (work === 'SEW') { const l = targetRows(d, day); return pct(sum(l, (r) => r.plan), sum(l, (r) => r.target)); }
  const l = cutLoads(d, day, d.rows.filter((r) => isPlanned(d, r, 'CUT', day))); return pct(sum(l, (t) => t.used), sum(l, (t) => t.can));
}
const DATES = 7, DAYS = 7;
export function tvOf(d: RoomData) {
  const { today } = d, live = d.rows.filter(isLive), late = live.filter((r) => r.late), due = live.filter((r) => r.expected === today);
  const coming = [...new Set(live.map((r) => r.expected).filter((x): x is string => !!x && x > today))].sort(), dates = [today, ...coming.slice(0, DATES)], after = live.filter((r) => r.expected && r.expected > dates.at(-1)!);
  const kinds = runningBy(live, (r) => r.kind), buyers = runningBy(live, (r) => r.buyer);
  const before = dayBefore(d), now = targetRows(d, today), extra = before && sum([...before.made].filter(([id]) => !d.lines.some((l) => l.id === id)), ([, n]) => n);
  const months = sewMonths(d, today.slice(0, 7)), month = months.filter((m) => m.target && m.made).at(-1)?.month || months.filter((m) => m.made).at(-1)?.month || today.slice(0, 7), days = sewDays(d, month), k = kpiOf(d, month);
  // Results of samples count in the month they were due; the last month that has any is shown.
  const quality = [0, 1, 2].map((n) => monthBefore(today.slice(0, 7), n)).map((m) => kpiOf(d, m)).find((x) => x.onTimePct !== null || x.rft !== null) || null;
  return {
    running: count(live), due: count(due), late: count(late),
    dates: dates.map((id) => ({ id, ...count(live.filter((r) => r.expected === id)) })), after: count(after),
    kinds, buyers, oldest: Math.max(0, ...lines(d, late).map((r) => r.days)),
    // "Cut ok" and "Print / Emb. ok" are samples that wait for trims or print: they are shown only when there are any.
    stages: STAGE.map(([id, also]) => ({ id, n: samplesIn(live.filter((r) => r.now.some((w) => w === id || also.includes(w)))) })).filter((x) => x.n || !/ ok$/.test(x.id)),
    trims: TRIM.map(([id, name]) => ({ id, name, n: samplesIn(live.filter((r) => (r.trims || '') === id)) })),
    day: before && { day: before.day, target: sum(before.rows, (r) => r.target), made: sum([...before.made.values()], (n) => n) },
    lines: [...now.map((l, i) => ({ name: shortLine(l.name), today: l.target, target: before?.rows[i].target || 0, made: before?.made.get(l.line) || 0 })), ...(extra ? [{ name: 'PP and others', today: 0, target: 0, made: extra }] : [])],
    today: sum(now, (r) => r.target), load: planDays([], 'SEW', today, DAYS + 2).map(({ day }) => ({ day, sew: loadOn(d, day, 'SEW'), cut: loadOn(d, day, 'CUT') })).filter((x) => x.sew !== null || x.cut !== null).slice(0, DAYS),
    tables: { due: lines(d, due), late: lines(d, late), sew: planRows(d, 'SEW'), cut: planRows(d, 'CUT') },
    month: { id: month, made: k.made || 0, target: k.target || 0, pct: pct(k.made || 0, k.target || 0), avg: k.avg, days }, months: months.filter((m) => m.target && m.made && m.month !== today.slice(0, 7)).slice(-6).map((m) => ({ ...m, pct: pct(m.made, m.target)! })), quality,
  };
}
export type Tv = ReturnType<typeof tvOf>;
/** The first ones, and the rest together. */
export const topOf = (l: Tv['kinds'], n: number) => (l.length <= n ? l : [...l.slice(0, n - 1), l.slice(n - 1).reduce((a, x) => ({ id: 'Others', n: a.n + x.n, late: a.late + x.late, pcs: a.pcs + x.pcs }), { id: 'Others', n: 0, late: 0, pcs: 0 })]);
/** The strip at the bottom: what somebody has to act on. */
export function newsOf(v: Tv): { label: string; text: string; tone: 'due' | 'mid' | 'done' | 'info' }[] {
  const st = (n: number) => `${fmtNum(n)} ${n === 1 ? 'style' : 'styles'}`, stage = (id: string) => v.stages.find((x) => x.id === id)?.n || 0, trims = v.trims.find((x) => x.id === 'NOT_STARTED')!.n, m = v.month;
  return [
    ...(v.late.styles ? [{ label: 'Deadline passed', text: `${st(v.late.styles)}, ${fmtNum(v.late.pcs)} pcs, up to ${fmtNum(v.oldest)} days`, tone: 'due' as const }] : []),
    ...v.tables.due.slice(0, 10).map((r) => ({ label: 'Deadline today', text: `${r.buyer}, ${r.style}, ${r.kind}, ${fmtNum(r.pcs)} pcs, ${r.status}`, tone: 'mid' as const })),
    ...(['Fabric Due', 'Comments Due', 'Pattern Due'] as const).filter(stage).map((id) => ({ label: id, text: st(stage(id)), tone: 'due' as const })), ...(trims ? [{ label: 'Trims', text: `${st(trims)} not ordered`, tone: 'due' as const }] : []),
    ...v.load.flatMap((x) => ([['Sewing', x.sew], ['Cutting', x.cut]] as const).filter(([, n]) => (n || 0) > 100).map(([w, n]) => ({ label: 'Over capacity', text: `${w} ${fmtDay(x.day)}: ${fmtNum(n!)}%`, tone: 'due' as const }))),
    ...(v.dates[1]?.styles ? [{ label: 'Next delivery', text: `${fmtDay(v.dates[1].id)}: ${st(v.dates[1].styles)}, ${fmtNum(v.dates[1].pcs)} pcs`, tone: 'info' as const }] : []),
    ...(m.pct !== null ? [{ label: `Achieved ${monthText(m.id)}`, text: `${fmtNum(m.made)} of ${fmtNum(m.target)} pcs, ${m.pct}%`, tone: m.pct >= 100 ? 'done' as const : 'mid' as const }] : []),
  ];
}
/** Pages of the TV and how many turns each stays: the first until every part of its plans was seen, the second always 3. `seen` counts the turns of each page, so that a list goes on where it stopped. */
export type Turn = { page: 0 | 1; n: number; seen: [number, number] };
export function nextTurn(t: Turn, parts: number): Turn {
  const stay = t.page ? 3 : Math.max(5, parts), seen: Turn['seen'] = t.page ? [t.seen[0], t.seen[1] + 1] : [t.seen[0] + 1, t.seen[1]];
  return t.n + 1 < stay ? { page: t.page, n: t.n + 1, seen } : { page: t.page ? 0 : 1, n: 0, seen };
}
/** The rows of a list that are on the screen now. */
export const partOf = <T>(l: T[], size: number, seen: number): T[] => { const n = Math.max(1, Math.ceil(l.length / size)), from = (seen % n) * size; return l.slice(from, from + size); };
