/** Figures of the sewing screens. Output against target comes from the IE floor data; a line without an IE target is measured against its line plan. */
import { handTone, inHand } from './cutting';
import { byLine, group, IeData, join, Joined, PlanRow, Slice, toneOf, totals } from './ie';
import { factoryOf, Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { LIMIT } from './limits';

export type SewJob = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; merchandiser: string | null; ccd: string | null; factory?: string | null; orderQty: number; floor: string | null; lineId: string | null; lineName: string | null;
  start: string | null; finish: string | null; dailyTarget: number; rate: number | null; forecast: string | null; behind: number; state: 'LATE' | 'BEHIND' | 'RUNNING' | 'TO_START' | 'NO_LINE' | 'DONE'; started: string | null; input: number; sewn: number; wip: number; ready: number;
};
export type SewLine = { key: string; line: string; floor: string; lineId: string; ids: string[]; jobs: { styleId: string; wip: number; input: string | null; colors: { color: string; wip: number }[] }[]; target: number | null; targetFrom: 'IE' | 'PLAN' | 'AVERAGE' | null; /** its entries come from NFL Live */ live?: boolean };
export type SewFlow = { date: string; process: 'INPUT' | 'SEW'; key: string | null; styleId: string; color: string; qty: number; reject: number };
export type SewCheck = { date: string; key: string | null; styleId: string; checked: number; defects: number };
export type SewData = { /** on a TV: the real day, when entries of NFL Live are on the board */ liveDay?: string; today: string; from: string; to: string; canSew: boolean; canInput: boolean; dhuLimit: number; closed: string[]; lines: SewLine[]; jobs: SewJob[]; flow: SewFlow[]; checks: SewCheck[] };
type Head = Pick<SewJob, 'jobNo' | 'buyer' | 'styleNo' | 'merchandiser' | 'ccd' | 'factory'>;
type Place = { floor: string | null; lineId: string | null; lineName: string | null };
export type Onto<T> = T & Head & Place;
export type Waiting = Onto<{ key: string; dbLine: string; styleId: string; color: string; wip: number }>;
export type Row = Joined<Slice>;

export const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
/** Rejects among all pieces that came off the lines. */
export const rejectPct = (flow: Pick<SewFlow, 'process' | 'qty' | 'reject'>[]) => { const s = flow.filter((f) => f.process === 'SEW'), r = sum(s, (f) => f.reject); return pct(r, sum(s, (f) => f.qty) + r); };
export const dhuPct = (checks: { checked: number; defects: number }[]) => pct(sum(checks, (c) => c.defects), sum(checks, (c) => c.checked));
/** Sunday is the weekly holiday. */
const works = (date: string, closed: string[]) => !closed.includes(date) && (new Date(date).getUTCDay() !== 0 || closed.includes(`+${date}`));
const daysOf = (from: string, to: string) => { const out: string[] = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10)); return out; };

/** Line-days with the target of the line plan where IE released none. Two plans that meet on a day still are one day of work. */
export function withPlan(d: SewData, ie: IeData): { rows: Row[]; plans: PlanRow[] } {
  const places = new Map(d.lines.map((l) => [l.key, l])), plans = [...ie.plans], out: Slice[] = [], live = group(ie.days, (r) => `${r.date}#${r.key}`), running = group(d.jobs.filter((j) => j.lineId && j.start && j.dailyTarget > 0 && j.state !== 'DONE'), (j) => j.lineId!);
  const hours = ie.setting.normalHours;
  const days = daysOf(d.from, d.to).filter((x) => x <= d.today), keys = new Set([...live.keys()]);
  for (const date of days) if (works(date, d.closed)) for (const key of running.keys()) if (places.has(key)) keys.add(`${date}#${key}`);
  for (const k of keys) {
    const [date, key] = k.split('#'), own = live.get(k) || [];
    if (own.some((r) => r.hasTarget) || !works(date, d.closed)) { out.push(...own); continue; }
    // A line that stands on a finished day with nothing entered may have worked elsewhere: only the present day shows it with a target.
    const plan = (running.get(key) || []).filter((j) => j.start! <= date && (j.finish || j.start!) >= date).sort((a, b) => a.start!.localeCompare(b.start!)), target = Math.max(0, ...plan.map((j) => j.dailyTarget));
    if (!target || (!own.length && date !== d.today)) { out.push(...own); continue; }
    const made = sum(own, (r) => Math.max(0, r.output)), last = Math.max(0, ...own.flatMap((r) => Object.keys(r.hours).map(Number))), due = date < d.today || (made && !last) ? target : Math.round((target * Math.min(last, hours)) / hours);
    const p = places.get(key)!, first = plan[0], rows: Slice[] = own.length ? own : [{ key, line: p.line, floor: p.floor, date, styleId: first.styleId, jobText: first.jobNo, output: 0, hours: {}, smv: null, earned: null, available: null, overtime: 0, target: 0, due: 0, hasTarget: false, people: null, source: 'LIVE' }];
    let leftT = target, leftD = due;
    rows.forEach((r, i) => { const share = made ? Math.max(0, r.output) / made : 1 / rows.length, end = i === rows.length - 1, t = end ? leftT : Math.round(target * share), u = end ? leftD : Math.round(due * share); leftT -= t; leftD -= u; out.push({ ...r, target: t, due: u, hasTarget: true }); });
    for (const r of rows) plans.push({ id: `${k}${r.styleId}`, date, key, styleId: r.styleId, jobNo: r.jobText || '', smv: 0, efficiency: 0, hours, balance: null, perHour: Math.round(target / hours), target, by: null });
  }
  const jobs = { ...ie.jobs }; // jobs that only the line plan knows
  for (const j of d.jobs) jobs[j.styleId] ||= { jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, orderQty: j.orderQty, ccd: j.ccd, merchandiser: j.merchandiser, smv: null, smvOk: false, manpower: null, efficiency: null, machines: null };
  return { rows: join(out, jobs), plans };
}

/** Everything of the period with job names and places, so one filter fits every list. */
export function build(d: SewData, ie: IeData) {
  const heads = new Map(d.jobs.map((j) => [j.styleId, j])), places = new Map(d.lines.map((l) => [l.key, { floor: l.floor, lineId: l.key, lineName: l.line }])), none: Place = { floor: null, lineId: null, lineName: null };
  const onto = <T extends { styleId: string; key: string | null }>(r: T): Onto<T>[] => { const j = heads.get(r.styleId); return j ? [{ ...r, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, merchandiser: j.merchandiser, ccd: j.ccd, factory: j.factory, ...((r.key && places.get(r.key)) || none) }] : []; };
  // A job stands where its pieces are, also when the plan names another line.
  const on = new Map<string, Place>(); for (const l of [...d.lines].reverse()) for (const j of l.jobs) if (j.wip > 0) on.set(j.styleId, places.get(l.key)!);
  return {
    ...withPlan(d, ie), flow: d.flow.flatMap(onto), checks: d.checks.flatMap(onto), jobs: d.jobs.map((j) => ({ ...j, ...on.get(j.styleId) })),
    waiting: d.lines.flatMap((l) => l.jobs.flatMap((j) => j.colors.map((c) => ({ key: l.key, dbLine: l.lineId, styleId: j.styleId, ...c })))).flatMap(onto) as Waiting[],
  };
}
export type Built = ReturnType<typeof build>;
export function cut(b: Built, f: QualityFilter, skip?: keyof QualityFilter): Built {
  return { plans: b.plans, rows: filterQuality(b.rows, f, skip), flow: filterQuality(b.flow, f, skip), checks: filterQuality(b.checks, f, skip), waiting: filterQuality(b.waiting, f, skip), jobs: filterQuality<SewJob>(b.jobs, f, skip) };
}

/** Hours of one day that a line has not entered: up to the last hour that any line has, without the overtime of others. */
export function missingHours(rows: Row[], waiting: Waiting[], normalHours: number) {
  const hoursOf = (l: Row[]) => [...new Set(l.flatMap((r) => Object.keys(r.hours).filter((h) => r.hours[h] > 0).map(Number)))], latest = Math.min(normalHours, Math.max(0, ...hoursOf(rows))), out = new Map<string, number[]>();
  if (!latest) return out;
  const own = group(rows, (r) => r.key);
  for (const key of new Set([...own.keys(), ...waiting.filter((w) => w.wip > 0).map((w) => w.key)])) {
    const l = own.get(key) || [], have = new Set(hoursOf(l)); if (!have.size && l.some((r) => r.output > 0)) continue; // entered as one figure for the day
    const miss = Array.from({ length: Math.max(latest, ...have) }, (_, i) => i + 1).filter((h) => !have.has(h));
    if (miss.length) out.set(key, miss);
  }
  return out;
}
/** 1, 2, 3, 6 → "1-3, 6" */
export const hourText = (h: number[]) => h.reduce<number[][]>((a, x) => { const l = a[a.length - 1]; if (l && l[l.length - 1] === x - 1) l.push(x); else a.push([x]); return a; }, []).map((l) => (l.length > 1 ? `${l[0]}-${l[l.length - 1]}` : `${l[0]}`)).join(', ');

/** One tile per line: output, pieces waiting with the days they last, and the job that comes next. */
export function lineTiles(d: SewData, b: Built, missing: Map<string, number[]>, all = false) {
  const made = new Map(byLine(b.rows, b.plans).map((l) => [l.key, l])), wait = group(b.waiting, (w) => w.key), checks = group(b.checks.filter((c) => c.key), (c) => c.key!), next = group(b.jobs.filter((j) => j.lineId && j.start && j.state !== 'DONE' && !j.sewn && !j.input && j.start > d.today), (j) => j.lineId!);
  return d.lines.flatMap((l) => {
    const m = made.get(l.key), w = wait.get(l.key) || [], coming = (next.get(l.key) || []).sort((x, y) => x.start!.localeCompare(y.start!))[0] || null;
    if (!m && !w.length && !(all && coming) && !l.live) return [];
    const wip = sum(w, (x) => Math.max(0, x.wip)), total = m?.total || totals([]);
    return [{ key: l.key, line: l.line, floor: l.floor, noEntry: !!l.live && !total.output, total, tone: toneOf(total.achievement), boxes: m?.boxes || [], wip, days: inHand(wip, l.target), hand: (m || wip ? handTone(wip, l.target) : '') as Tone, missing: m || wip ? missing.get(l.key) || [] : [], dhu: dhuPct(checks.get(l.key) || []), next: coming,
      jobs: [...new Map([...(m?.jobs || []), ...w.filter((x) => x.wip > 0)].map((j) => [j.styleId || j.jobNo, { jobNo: j.jobNo, buyer: j.buyer }])).values()] }];
  }).sort((x, y) => x.floor.localeCompare(y.floor) || x.line.localeCompare(y.line, undefined, { numeric: true }));
}
export type Tile = ReturnType<typeof lineTiles>[number];
export const isDry = (t: Tile) => t.days !== null && t.hand === 'due' && t.days < LIMIT.inputRed;

/** Jobs on the lines whose sewing will end after the ship date at the present speed. */
export const lateOnLine = (jobs: SewJob[]) => jobs.filter((j) => j.state === 'LATE' && (j.input || j.sewn)).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9'));

export type By = 'date' | 'factory' | 'line' | 'floor' | 'job' | 'buyer';
type Any = Filterable & { date: string; styleId: string | null };
const KEY: Record<By, (r: Any) => string> = { date: (r) => r.date, factory: factoryOf, line: (r) => r.lineId || '', floor: (r) => r.floor || '', job: (r) => r.styleId || r.jobNo || '', buyer: (r) => r.buyer || '' };
export function report(b: Built, by: By) {
  const key = KEY[by], rows = group(b.rows, key), flow = group(b.flow, key), checks = group(b.checks, key);
  return [...new Set([...rows.keys(), ...flow.keys(), ...checks.keys()])].map((id) => {
    const r = rows.get(id) || [], f = flow.get(id) || [], c = checks.get(id) || [], head: Any = r[0] || f[0] || c[0], out = f.filter((x) => x.process === 'SEW');
    return { id: id || '—', date: head.date, factory: factoryOf(head), line: head.lineName || '—', floor: head.floor || '', jobNo: head.jobNo || '', buyer: head.buyer || '', styleNo: head.styleNo || '', ccd: head.ccd || null, ...totals(r), input: sum(f.filter((x) => x.process === 'INPUT'), (x) => x.qty), reject: sum(out, (x) => x.reject), rejectPct: rejectPct(f), checked: sum(c, (x) => x.checked), dhu: dhuPct(c) };
  }).filter((r) => r.output || r.input || r.target || r.reject || r.checked).sort((a, z) => (by === 'date' ? z.date.localeCompare(a.date) : by === 'line' || by === 'floor' ? a.floor.localeCompare(z.floor) || a.line.localeCompare(z.line, undefined, { numeric: true }) : z.output - a.output));
}
export type ReportRow = ReturnType<typeof report>[number];

// ---------- hourly entry ----------
export type HourCell = { qty: number; ids: string[] };
export type HourRow = Onto<{ id: string; key: string; dbLine: string; styleId: string; color: string; wip: number; hours: Record<number, HourCell>; day: HourCell | null; reject: number; total: number; perHour: number }>;
type Entry = { id: string; process: string; styleId: string; color: string; lineId: string | null; hour: number | null; qty: number; rejectQty: number; reversalOfId: string | null; reversed: boolean };
/** Rows to type the hours in: every job and colour that waits on a line, and what the line has already sewn that day. */
export function hourRows(d: SewData, b: Built, entries: Entry[], date: string): HourRow[] {
  const rows = new Map<string, HourRow>(), heads = new Map(d.jobs.map((j) => [j.styleId, j])), byDb = new Map(d.lines.flatMap((l) => l.ids.map((id) => [id, l] as const))), per = new Map(b.plans.filter((p) => p.date === date).map((p) => [`${p.key}|${p.styleId}`, p.perHour]));
  const at = (l: SewLine, styleId: string, color: string) => {
    const id = `${l.key}|${styleId}|${color}`; let r = rows.get(id); const j = heads.get(styleId); if (r || !j) return r;
    rows.set(id, r = { id, key: l.key, dbLine: l.lineId, styleId, color, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, merchandiser: j.merchandiser, ccd: j.ccd, floor: l.floor, lineId: l.key, lineName: l.line, wip: 0, hours: {}, day: null, reject: 0, total: 0, perHour: per.get(`${l.key}|${styleId}`) || 0 }); return r;
  };
  for (const l of d.lines) for (const j of l.jobs) for (const c of j.colors) if (c.wip > 0) at(l, j.styleId, c.color)!.wip = c.wip;
  for (const e of entries) {
    const l = e.process === 'SEW' && e.lineId ? byDb.get(e.lineId) : undefined, r = l && at(l, e.styleId, e.color); if (!r) continue;
    r.total += e.qty; r.reject += e.rejectQty; const open = !e.reversalOfId && !e.reversed;
    if (!e.qty && !open) continue;
    const cell = e.hour ? (r.hours[e.hour] ||= { qty: 0, ids: [] }) : (r.day ||= { qty: 0, ids: [] }); cell.qty += e.qty; if (open && !e.id.startsWith('live:')) cell.ids.push(e.id);
  }
  // A reversed hour is empty again, so the right figure can be typed.
  for (const r of rows.values()) { for (const h of Object.keys(r.hours).map(Number)) if (!r.hours[h].qty && !r.hours[h].ids.length) delete r.hours[h]; if (r.day && !r.day.qty && !r.day.ids.length) r.day = null; }
  return [...rows.values()].filter((r) => r.wip > 0 || r.total || r.reject || r.day || Object.keys(r.hours).length).sort((a, z) => a.floor!.localeCompare(z.floor!) || a.lineName!.localeCompare(z.lineName!, undefined, { numeric: true }) || a.jobNo.localeCompare(z.jobNo) || a.color.localeCompare(z.color));
}
/** What was typed, as entries. Rejects go with the last hour typed in the row, or with the day. */
export function typedEntries(rows: HourRow[], typed: Record<string, string>, date: string) {
  const n = (v?: string) => Math.max(0, Math.round(Number(v) || 0));
  return rows.flatMap((r) => {
    const own = Array.from({ length: 16 }, (_, i) => i + 1).map((h) => ({ hour: h, qty: n(typed[`${r.id}#${h}`]) })).filter((x) => x.qty), reject = n(typed[`${r.id}#R`]), base = { process: 'SEW', date, styleId: r.styleId, color: r.color, lineId: r.dbLine };
    const list: { hour?: number; qty: number }[] = own.length || !reject ? own : [{ qty: 0 }];
    return list.map((x, i) => ({ row: r, entry: { ...base, qty: x.qty, ...(x.hour ? { hour: x.hour } : {}), ...(reject && i === list.length - 1 ? { rejectQty: reject } : {}) } }));
  });
}
