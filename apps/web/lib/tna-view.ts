/** The T&A of one job to look at: the steps of the factory's own "T&A Plan" paper, their state, and where they stand on the graph. */
import { LIMIT } from './limits';
import { daysBetween } from './planning';

export type TaRow = { key: string; label: string; start: string | null; end: string | null; first: string | null; actualStart: string | null; actualEnd: string | null; done: boolean; pct: number | null; late: number; reason: string | null; outside: string | null; qty?: { need: number; made: number; unit: 'pcs' | 'kg' } | null; note?: string | null };
/** Names and order of the paper. Its "Sewing, Ironing, Folding, Packing & Finishing" is followed by the sewn pieces, Cartoning by the packed ones. */
const PAPER: [key: string, name: string][] = [
  ['yarnDyeing', 'Yarn Dyeing (Y/D)'], ['knitting', 'Knitting'], ['dyeing', 'Dyeing, Finishing'], ['aop', 'All Over Print (AOP)'], ['slack', 'Slack Time'], ['trims', 'Trims & Accessories'], ['file', 'Production & Other File Handover'], ['pp', 'PP Meeting'], ['cutting', 'Cutting'], ['printing', 'Printing'],
  ['stone', 'Stone Attach'], ['embroidery', 'Embroidery / Sequence'], ['sewing', 'Sewing & Finishing'], ['garmentWash', 'Garment Washing / Dyeing'], ['finishing', 'Cartoning'], ['preFinal', 'Pre-final Inspection'], ['final', 'Final Inspection'], ['exFactory', 'Ex-Factory Date'],
];
/** Steps that the ERP plans too but the paper does not have, and the step they stand before. */
const MORE: Record<string, string> = { yarn: 'yarnDyeing', testCutting: 'pp' };
export type Line = Omit<TaRow, 'label'> & { name: string; /** days of work, first and last day included */ days: number | null };
const none = (key: string): TaRow => ({ key, label: '', start: null, end: null, first: null, actualStart: null, actualEnd: null, done: false, pct: null, late: 0, reason: null, outside: null });

/** Every line of the paper, also the steps this job does not need: they stay empty, as on the paper. */
export function paperLines(rows: TaRow[]): Line[] {
  const of = new Map(rows.map((r) => [r.key, r])), line = (key: string, name: string): Line => { const r = of.get(key) || none(key); return { ...r, name, days: r.start && r.end ? daysBetween(r.start, r.end) + 1 : null }; };
  const fabric = ['aop', 'dyeing', 'knitting'].map((k) => of.get(k)?.end).find(Boolean), cut = of.get('cutting')?.start;
  return PAPER.flatMap(([key, name]) => [
    ...Object.entries(MORE).filter(([k, before]) => before === key && of.has(k)).map(([k]) => line(k, of.get(k)!.label)),
    // Slack: the days between the last fabric step and the start of cutting
    key === 'slack' ? { ...none(key), name, days: fabric && cut ? Math.max(0, daysBetween(fabric, cut) - 1) : null } : line(key, name),
  ]);
}
/** From the first planned day to ex-factory. */
export function totalDays(rows: TaRow[]): number | null {
  const start = rows.flatMap((r) => [r.start, r.end]).filter(Boolean).sort()[0], end = rows.find((r) => r.key === 'exFactory')?.end;
  return start && end && start < end ? daysBetween(start, end) + 1 : null;
}

export type TaState = 'done' | 'late' | 'behind' | 'run' | 'plan';
export const TA_STATE: Record<TaState, string> = { done: 'Done', run: 'Running', behind: 'Behind', late: 'Late', plan: 'Planned' };
/** Share of the planned days that is over, today included. */
const elapsed = (r: Pick<TaRow, 'start' | 'end'>, today: string) => { const s = r.start || r.end!; return today < s ? 0 : Math.min(100, ((daysBetween(s, today) + 1) / (daysBetween(s, r.end!) + 1)) * 100); };
/** Late: the last day is over. Behind: it should have started and has not, or it ends soon and less is finished than the days that are gone. */
export function taState(r: Pick<TaRow, 'start' | 'end' | 'actualStart' | 'done' | 'pct'>, today: string): TaState {
  if (r.done) return 'done';
  if (r.end && r.end < today) return 'late';
  const begun = isBegun(r), soon = !!r.end && daysBetween(today, r.end) <= LIMIT.stepDue;
  if (r.end && ((r.start && r.start < today && !begun) || (soon && r.start && r.pct !== null && r.pct < elapsed(r, today)) || (soon && !r.start))) return 'behind';
  return begun ? 'run' : 'plan';
}

/** The factory's own words for a step: finished, going on, still to come. */
const WORD: Record<string, [string, string, string]> = {
  yarn: ['Yarn In', 'Yarn Due', 'Yarn Due'], yarnDyeing: ['Y/D Ok', 'Y/D Run', 'Y/D Due'], knitting: ['Knitting Ok', 'Knitting Run', 'Knitting Due'], dyeing: ['Dyeing Ok', 'Dyeing Run', 'Dyeing Due'], aop: ['AOP Ok', 'AOP Run', 'AOP Due'], trims: ['Trims In House', 'Trims Due', 'Trims Due'], file: ['File Ok', 'File Due', 'File Due'],
  testCutting: ['Size Set Ok', 'Size Set Run', 'Size Set Due'], pp: ['PPM Done', 'PPM Due', 'PPM Due'], cutting: ['Cut Ok', 'Cut Run', 'Need Cut'], printing: ['Print Ok', 'Print Run', 'Print Due'], stone: ['Stone Ok', 'Stone Run', 'Stone Due'], embroidery: ['Emb Ok', 'Emb Run', 'Emb Due'], sewing: ['Sewing Completed', 'Sewing Running', 'Sewing Due'],
  garmentWash: ['Wash Ok', 'Wash Run', 'Wash Due'], finishing: ['Packed', 'Packing Run', 'Packing Due'], preFinal: ['Pre-final Ok', 'Pre-final Due', 'Pre-final Due'], final: ['Inspection Pass', 'Inspection Due', 'Inspection Due'], exFactory: ['Shipped', 'Part Shipped', 'Shipment Due'],
};
export const isBegun = (r: Pick<TaRow, 'actualStart' | 'pct'>) => !!r.actualStart || (r.pct ?? 0) > 0;
export const wordOf = (r: Pick<TaRow, 'key' | 'actualStart' | 'pct' | 'done' | 'note'>) => (r.done ? WORD[r.key]?.[0] : r.note || WORD[r.key]?.[isBegun(r) ? 1 : 2]) || '';

export type Scale = { from: string; days: number; /** place of a day, in % of the width */ at: (d: string) => number; months: { day: string; left: number; width: number }[]; ticks: string[]; today: number | null };
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
/** The days of the graph: every planned and real day, and today while the job is open. */
export function scaleOf(rows: Pick<TaRow, 'key' | 'start' | 'end' | 'actualStart' | 'actualEnd' | 'done'>[], today: string): Scale | null {
  const days = rows.flatMap((r) => [r.start, r.end, r.actualStart, r.actualEnd]).filter((d): d is string => !!d).sort(); if (!days.length) return null;
  const open = rows.some((r) => !r.done), from = plus(open && today < days[0] ? today : days[0], -2), to = plus(open && today > days[days.length - 1] ? today : days[days.length - 1], 2), n = daysBetween(from, to) + 1, at = (d: string) => (daysBetween(from, d) / n) * 100;
  const months: Scale['months'] = []; for (let d = from; d <= to;) { const next = plus(`${d.slice(0, 7)}-01`, 32).slice(0, 7) + '-01', end = next > to ? plus(to, 1) : next; months.push({ day: d, left: at(d), width: at(end) - at(d) }); d = next; }
  const step = [1, 2, 7, 14, 28, 56].find((s) => n / s <= 14) || 91, ticks: string[] = []; for (let d = plus(from, 2); d <= to; d = plus(d, step)) ticks.push(d);
  return { from, days: n, at, months, ticks, today: today >= from && today <= to ? at(today) + 50 / n : null };
}

/** The finished part written in a bar of the order completion chart. Pieces are the real count, also when the step is closed a little short; a step that is over without a count is 100. */
export const completionOf = (r: Pick<TaRow, 'done' | 'pct' | 'qty'>) => (r.done && r.qty?.unit === 'pcs' && r.qty.made > 0 && r.qty.need > 0 ? Math.min(100, Math.floor((r.qty.made / r.qty.need) * 100)) : r.done ? 100 : r.pct);
/** Sections every job goes through, the name and the floor process that fills them, and the T&A steps that stand after them. */
const ALWAYS: [key: string, name: string, process: string, after: string[]][] = [
  ['cutting', 'Cutting', 'CUT', ['printing', 'stone', 'embroidery', 'sewing', 'garmentWash', 'finishing', 'preFinal', 'final', 'exFactory']], ['sewing', 'Sewing', 'SEW', ['garmentWash', 'finishing', 'preFinal', 'final', 'exFactory']],
  ['finishing', 'Finishing', 'PACK', ['preFinal', 'final', 'exFactory']], ['exFactory', 'Ex-factory', 'SHIP', []],
];
/** The steps of the chart. A job without a T&A would show only what is finished and look complete, so the sections still to come are added, and the shipment stands on the buyer's date. */
export function completionRows(rows: TaRow[], made: Record<string, number>, order: number, ccd: string | null, today: string): TaRow[] {
  const out = [...rows];
  if (order > 0) for (const [key, label, process, after] of ALWAYS) if (!out.some((r) => r.key === key)) {
    const n = Math.max(0, made[process] || 0), i = out.findIndex((r) => after.includes(r.key));
    out.splice(i < 0 ? out.length : i, 0, { ...none(key), label, pct: Math.min(99, Math.floor((n / order) * 100)), qty: { need: order, made: n, unit: 'pcs' } });
  }
  const day = ccd?.slice(0, 10) || null;
  return out.map((r) => (r.key !== 'exFactory' || r.end || !day ? r : { ...r, end: day, late: r.actualEnd ? daysBetween(day, r.actualEnd) : !r.done && day < today ? daysBetween(day, today) : 0 }));
}
