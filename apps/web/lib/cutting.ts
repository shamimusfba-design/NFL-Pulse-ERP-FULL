import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { LIMIT } from './limits';

export type PlanLine = { id: string; kind: 'CUT' | 'RELAX'; date: string; table: string; styleId: string; jobNo: string; buyer: string; styleNo: string; color: string; qty: number; fabricIn: boolean; cut: number; sewingStart: string | null };
export type Job = {
  id: string; styleId: string; jobNo: string; buyer: string; merchandiser: string | null; factory?: string | null; styleNo: string; item: string | null; print: boolean; emb: boolean; ccd: string | null; floor: string | null; line: string | null; lineKey: string | null; on: string[]; sewingStart: string | null;
  ppMeeting: 'HELD' | 'DUE' | 'NOT_RECORDED'; fabricPct: number | null; layPlan: string | null; kgDz: number | null; color: string; orderQty: number; /** by the cutting matrix: the order and the extra % of the colour */ toCut: number; cutPct: number; cut: number; input: number; inCutting: number; atPrint: number; atEmb: number; ready: number; wip: number; outSince: string | null; planned: number; relaxed: number; balance: number;
};
export type Flow = { date: string; process: 'CUT' | 'PRINT_SEND' | 'PRINT_RECEIVE' | 'EMB_SEND' | 'EMB_RECEIVE' | 'INPUT'; styleId: string; color: string; sewLine: string | null; table: string | null; qty: number; reject: number; kg: number; kgPcs: number };
export type Loose = { date: string; table: string | null; styleId: string; color: string; qty: number };
export type SewingLine = { key: string; line: string; floor: string; jobs: { styleId: string; wip: number; input: string | null }[]; target: number | null; targetFrom: 'IE' | 'PLAN' | 'AVERAGE' | null };
type Head = { jobNo: string; buyer: string; styleNo: string; merchandiser: string | null; ccd: string | null; factory?: string | null };
export type CuttingData = { today: string; from: string; to: string; tables: { code: string; floor: string }[]; lines: PlanLine[]; loose: Loose[]; jobs: Job[]; others: Record<string, Head>; flow: Flow[]; sewing: SewingLine[]; can: boolean; canFabric: boolean };
export type Info = Head & { floor: string | null; lineId: string | null; lineName: string | null; kgDz: number | null };
export type Joined<T> = T & Info;

/** Days of input in hand. */
export const group = <T,>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
export const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
export const percent = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

/** Names and places of every job on the screen, so every list can use the same filters. */
export function infoOf(d: CuttingData) {
  const names = new Map(d.sewing.map((l) => [l.key, l.line])), m = new Map<string, Info>();
  for (const j of d.jobs) if (!m.has(j.styleId)) m.set(j.styleId, { jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, merchandiser: j.merchandiser, ccd: j.ccd, factory: j.factory, floor: j.floor, lineId: j.on[0] || j.lineKey, lineName: (j.on[0] && names.get(j.on[0])) || j.line, kgDz: j.kgDz });
  for (const [id, h] of Object.entries(d.others)) m.set(id, { ...h, floor: null, lineId: null, lineName: null, kgDz: null });
  return m;
}
export const join = <T extends { styleId: string }>(rows: T[], info: Map<string, Info>): Joined<T>[] => rows.flatMap((r) => { const i = info.get(r.styleId); return i ? [{ ...i, ...r }] : []; });

/** Plan against cut of every cutting table in the period. Pieces cut without a plan count in `cut`, not in the percentage. */
export function byTable(tables: CuttingData['tables'], lines: PlanLine[], loose: Loose[], today: string) {
  const code = (t: string | null) => t || '';
  const known = new Set(tables.map((t) => t.code)), more = [...new Set([...lines.map((l) => l.table), ...loose.map((l) => code(l.table))])].filter((t) => !known.has(t));
  return [...tables, ...more.map((t) => ({ code: t, floor: t ? '' : 'Table not entered' }))].map((t) => {
    const own = lines.filter((l) => l.kind === 'CUT' && l.table === t.code), extra = loose.filter((l) => code(l.table) === t.code), planned = sum(own, (l) => l.qty), met = sum(own, (l) => Math.min(l.cut, l.qty)), cut = sum(own, (l) => l.cut) + sum(extra, (l) => l.qty);
    const short = own.some((l) => l.date < today && l.cut < l.qty), tone: Tone = !planned ? '' : met >= planned ? 'done' : short ? 'due' : cut ? 'mid' : '';
    return { ...t, planned, met, cut, reached: percent(met, planned), tone, jobs: [...new Set([...own, ...extra].map((l) => l.styleId))] };
  });
}

export const inHand = (pieces: number, target: number | null) => (target ? Math.floor((Math.max(0, pieces) / target) * 10) / 10 : null); // rounded down: 0.46 days is red and must not read 0.5
export const handTone = (pieces: number, target: number | null): Tone => (!target ? '' : pieces / target < LIMIT.inputRed ? 'due' : pieces / target < LIMIT.inputAmber ? 'mid' : 'done');
/** Every sewing line with the pieces waiting on it, and the jobs that can go in next: ready pieces first, then the earliest sewing start. */
export function bySewingLine(sewing: SewingLine[], jobs: Job[]) {
  const next = group(jobs.filter((j) => j.lineKey && (j.ready > 0 || j.balance > 0 || j.atPrint > 0 || j.atEmb > 0)), (j) => j.lineKey!);
  return sewing.map((l) => {
    const pieces = sum(l.jobs, (j) => Math.max(0, j.wip)), coming = [...group(next.get(l.key) || [], (j) => j.styleId).values()].map((c) => ({ styleId: c[0].styleId, jobNo: c[0].jobNo, buyer: c[0].buyer, sewingStart: c[0].sewingStart, ready: sum(c, (j) => j.ready) })).sort((a, b) => Number(!a.ready) - Number(!b.ready) || (a.sewingStart || '9').localeCompare(b.sewingStart || '9'));
    return { ...l, pieces, days: inHand(pieces, l.target), tone: handTone(pieces, l.target), ready: sum(coming, (c) => c.ready), next: coming };
  }).sort((a, b) => a.floor.localeCompare(b.floor) || a.line.localeCompare(b.line, undefined, { numeric: true }));
}
/** A line is found by the jobs on it and the jobs that come next, not only by its first job. */
export function filterLines<T extends { key: string; line: string; floor: string; jobs: { styleId: string }[]; next: { styleId: string }[] }>(rows: T[], info: Map<string, Info>, f: QualityFilter, skip?: keyof QualityFilter) {
  return rows.filter((l) => { const place = { floor: l.floor, lineId: l.key, lineName: l.line }; return filterQuality<Filterable>([place, ...[...l.jobs, ...l.next].flatMap((j) => { const i = info.get(j.styleId); return i ? [{ ...i, ...place }] : []; })], f, skip).length > 0; });
}

/** Jobs whose sewing has started, or starts within `days`, while pieces are still to be cut. The nearest start comes first. */
export function lateJobs(jobs: Job[], today: string, days = 3) {
  const until = new Date(Date.parse(today) + days * 86400_000).toISOString().slice(0, 10);
  return [...group(jobs.filter((j) => j.balance > 0 && j.sewingStart && j.sewingStart <= until), (j) => j.styleId).values()].map((l) => ({ ...l[0], balance: sum(l, (j) => j.balance), cut: sum(l, (j) => j.cut) })).sort((a, b) => b.sewingStart!.localeCompare(a.sewingStart!));
}
export const daysSince = (d: string | null, today: string) => (d ? Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 86400_000)) : null);
/** Pieces at the printer or embroiderer, the oldest challan first. */
export const outside = (jobs: Job[], today: string) => [...group(jobs.filter((j) => j.atPrint > 0 || j.atEmb > 0), (j) => j.styleId).values()].map((l) => { const since = l.map((j) => j.outSince).filter(Boolean).sort()[0] || null; return { ...l[0], qty: sum(l, (j) => j.atPrint + j.atEmb), days: daysSince(since, today) }; }).sort((a, b) => (b.days || 0) - (a.days || 0));

export type JobTotal = ReturnType<typeof byJob>[number];
export const byJob = (jobs: Job[]) => [...group(jobs, (j) => j.styleId).values()].map((l) => { const t = (k: 'orderQty' | 'toCut' | 'cut' | 'balance' | 'input' | 'ready' | 'atPrint' | 'atEmb' | 'wip' | 'planned' | 'inCutting') => sum(l, (j) => j[k]); return { ...l[0], colors: l, orderQty: t('orderQty'), toCut: t('toCut'), cut: t('cut'), balance: t('balance'), input: t('input'), ready: t('ready'), atPrint: t('atPrint'), atEmb: t('atEmb'), wip: t('wip'), planned: t('planned'), inCutting: t('inCutting') }; });

export type State = 'LATE' | 'OPEN' | 'PART' | 'OUT' | 'READY' | 'SEWING';
/** Where a job stands: the first thing that still has to happen. */
export const stateOf = (j: Pick<Job, 'balance' | 'cut' | 'sewingStart' | 'atPrint' | 'atEmb' | 'inCutting'>, today: string): State => (j.balance > 0 ? (j.sewingStart && j.sewingStart < today ? 'LATE' : j.cut ? 'PART' : 'OPEN') : j.atPrint > 0 || j.atEmb > 0 ? 'OUT' : j.inCutting > 0 ? 'READY' : 'SEWING');

/** One row per day, job and colour: plan, cut, sent, received, given to sewing and the fabric used. */
export function byDay(flow: Joined<Flow>[], plan: Joined<PlanLine>[]) {
  const rows = new Map<string, Info & { id: string; date: string; styleId: string; color: string; planned: number; tables: string[]; kg: number; kgPcs: number; reject: number } & Record<Flow['process'], number>>();
  const at = (r: Joined<{ date: string; styleId: string; color: string }>) => { const id = `${r.date}|${r.styleId}|${r.color.toUpperCase()}`; let x = rows.get(id); if (!x) { const { jobNo, buyer, styleNo, merchandiser, ccd, factory, floor, lineId, lineName, kgDz } = r; rows.set(id, x = { id, jobNo, buyer, styleNo, merchandiser, ccd, factory, floor, lineId, lineName, kgDz, date: r.date, styleId: r.styleId, color: r.color, planned: 0, tables: [], kg: 0, kgPcs: 0, reject: 0, CUT: 0, PRINT_SEND: 0, PRINT_RECEIVE: 0, EMB_SEND: 0, EMB_RECEIVE: 0, INPUT: 0 }); } return x; };
  for (const f of flow) { const x = at(f); x[f.process] += f.qty; x.reject += f.reject; x.kg += f.kg; x.kgPcs += f.kgPcs; if (f.table && !x.tables.includes(f.table)) x.tables.push(f.table); }
  // A plan for all colours stands beside the first colour that was cut of that job on that day.
  const first = (l: Joined<PlanLine>) => (l.color === 'ALL' ? [...rows.values()].find((r) => r.date === l.date && r.styleId === l.styleId && r.CUT) : undefined);
  for (const l of plan) if (l.kind === 'CUT') { const x = first(l) || at(l); x.planned += l.qty; if (!x.tables.includes(l.table)) x.tables.push(l.table); }
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date) || a.jobNo.localeCompare(b.jobNo));
}
/** Fabric used in kg per dozen, from the entries that carry a weight, against the CAD consumption of the same pieces. */
export function fabricUse(rows: { kg: number; kgPcs: number; kgDz: number | null }[]) {
  const used = sum(rows, (r) => r.kg), pcs = sum(rows, (r) => r.kgPcs), known = rows.filter((r) => r.kgDz && r.kgPcs > 0), due = sum(known, (r) => (r.kgDz! * r.kgPcs) / 12);
  return { kg: used, perDz: pcs > 0 ? Math.round((used / pcs) * 12 * 100) / 100 : null, over: due ? Math.round((sum(known, (r) => r.kg) / due - 1) * 1000) / 10 : null };
}
