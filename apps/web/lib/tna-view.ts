/** The T&A of one job to look at: the steps of the factory's own "T&A Plan" paper, their state, and where they stand on the graph. */
import { LIMIT } from './limits';
import { daysBetween } from './planning';

export type TaRow = { key: string; label: string; start: string | null; end: string | null; first: string | null; actualStart: string | null; actualEnd: string | null; done: boolean; pct: number | null; late: number; reason: string | null; outside: string | null; qty?: { need: number; made: number; unit: 'pcs' | 'kg' } | null; note?: string | null; /** the day is the buyer's CCD, the job has no T&A day */ byCcd?: boolean };
/** Names and order of the paper. Its "Sewing, Ironing, Folding, Packing & Finishing" is followed by the sewn pieces, Cartoning by the packed ones. */
export const PAPER: [key: string, name: string][] = [
  ['yarnDyeing', 'Yarn Dyeing (Y/D)'], ['knitting', 'Knitting'], ['dyeing', 'Dyeing – Finishing'], ['aop', 'All Over Print (AOP)'], ['slack', 'Slack Time'], ['trims', 'Trims & Accessories'], ['file', 'Production & Other File Handover'], ['pp', 'PP Meeting'], ['cutting', 'Cutting'], ['printing', 'Printing'],
  ['stone', 'Stone Attach'], ['embroidery', 'Embroidery / Sequence'], ['sewing', 'Sewing, Ironing, Folding, Packing & Finishing'], ['garmentWash', 'Garment Washing / Dyeing'], ['finishing', 'Cartoning'], ['preFinal', 'Pre-final Inspection'], ['final', 'Final Inspection'], ['exFactory', 'Ex-Factory Date'],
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
/** Free days of every line until the next dated line starts, as on the printed T&A plan. The line "Slack Time" has those between the last fabric step and cutting. */
export function slackOf(rows: { key: string; start?: string | null; end?: string | null }[]): Record<string, number | null> {
  const list = rows.filter((r) => r.start && r.end), fabric = ['aop', 'dyeing', 'knitting'].map((k) => list.find((r) => r.key === k)?.end).find(Boolean), cut = list.find((r) => r.key === 'cutting')?.start, free = (a: string, b: string) => Math.max(0, daysBetween(a, b) - 1);
  return { ...Object.fromEntries(list.map((r, i) => [r.key, list[i + 1] ? free(r.end!, list[i + 1].start!) : null])), slack: fabric && cut ? free(fabric, cut) : null };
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
  return out.map((r) => (r.key !== 'exFactory' || r.end || !day ? r : { ...r, end: day, byCcd: true, late: r.actualEnd ? daysBetween(day, r.actualEnd) : !r.done && day < today ? daysBetween(day, today) : 0 }));
}

/** How a step stands against its T&A, in words: finished before or after the day, or late by now. */
export function resultOf(r: TaRow, today: string): { text: string; tone: 'done' | 'run' | 'mid' | 'late' | '' } {
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`, st = taState(r, today);
  if (r.late > 0) return { text: `${days(r.late)} late`, tone: 'late' };
  if (r.done) return r.end && r.actualEnd ? { text: r.late < 0 ? `${days(-r.late)} early` : 'On time', tone: 'done' } : { text: TA_STATE.done, tone: 'done' };
  return { text: TA_STATE[st], tone: st === 'behind' ? 'mid' : st === 'run' ? 'run' : '' };
}

type Made = Record<string, any> & { color: string };
export type ColourRow = { color: string; need: number; cells: number[]; left: number; pct: number | null; word: string; tone: 'done' | 'run' | ''; more: string[] };
export type ColourView = { unit: 'kg' | 'pcs'; heads: string[]; rows: ColourRow[] };
/** Floor steps: the figures that say where a colour stands, the last one is what finishes the step. */
const FLOOR: Record<string, [process: string, head: string][]> = {
  cutting: [['CUT', 'Cut']], printing: [['PRINT_SEND', 'Sent'], ['PRINT_RECEIVE', 'Received']], embroidery: [['EMB_SEND', 'Sent'], ['EMB_RECEIVE', 'Received']], sewing: [['INPUT', 'Input'], ['SEW', 'Sewn']],
  finishing: [['FINISH', 'Finished'], ['PACK', 'Packed']], exFactory: [['PACK', 'Packed'], ['SHIP', 'Shipped']],
};
/** The present status of a step colour by colour. null: no section counts this step by colour. */
export function coloursOf(row: Pick<TaRow, 'key' | 'done'>, job: { production: Made[]; knitting: Made[]; dyeing: Made[] }): ColourView | null {
  const kg = row.key === 'knitting' || row.key === 'dyeing', steps: [string, string][] | undefined = row.key === 'knitting' ? [['knitted', 'Knitted']] : row.key === 'dyeing' ? [['dyed', 'Dyed'], ['delivered', 'Delivered']] : FLOOR[row.key];
  if (!steps) return null;
  const by = new Map<string, { color: string; need: number; cells: number[]; more: string[] }>();
  for (const r of row.key === 'knitting' ? job.knitting : row.key === 'dyeing' ? job.dyeing : job.production) {
    const k = String(r.color || '').trim().toLowerCase(), x = by.get(k) || { color: r.color, need: 0, cells: steps.map(() => 0), more: [] }; by.set(k, x);
    x.need += Number(kg ? r.required : r.orderQty) || 0; steps.forEach(([p], i) => { x.cells[i] += Number(r[p]) || 0; });
    // A failed check of the lab explains fabric that does not move.
    if (row.key === 'dyeing') for (const [f, name] of [['labdip', 'Lab dip'], ['test', 'Lab test'], ['inspection', 'Inspection']]) if (/^(fail|rejected|hold|retest)$/i.test(r[f] || '')) x.more.push(`${name} ${String(r[f]).toLowerCase()}`);
  }
  const rows = [...by.values()].filter((x) => x.need > 0 || x.cells.some(Boolean)).map((x): ColourRow => {
    const made = x.cells[x.cells.length - 1], pct = x.need > 0 ? Math.min(100, Math.floor((made / x.need) * 100)) : null, begun = x.cells.some((n) => n > 0), over = (pct ?? 0) >= LIMIT.doneShare || (row.done && made > 0);
    return { ...x, more: [...new Set(x.more)], left: Math.max(0, Math.round(x.need - made)), pct, word: wordOf({ key: row.key, done: over, pct: begun ? 1 : 0, actualStart: null, note: null }), tone: over ? 'done' : begun ? 'run' : '' };
  });
  return rows.length ? { unit: kg ? 'kg' : 'pcs', heads: steps.map(([, h]) => h), rows } : null;
}
