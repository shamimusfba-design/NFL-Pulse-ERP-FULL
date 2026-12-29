/** What the floor, the stores and the order workflow say about every step of the T&A, pure rules. */
import { LIMIT } from '../settings/limits';
import { dateOnly, HolidayEntry } from '../planning.rules';

/** A step of the T&A, or a PO, counts as finished at this share of the order. */
export const doneShare = () => LIMIT.doneShare / 100;
export type Actual = { start?: string; finish?: string; done: boolean };
export type Actuals = Record<string, Actual>;
export type StepQty = { need: number; made: number; unit: 'pcs' | 'kg' };
export type Facts = {
  orderQty: number; moves: { process: string; date: string; qty: number }[]; fabricPct: number | null; trims: { items: number; inHouse: number } | null;
  steps: { file?: string | null; testCutting?: string | null; pp?: string | null }; auditPassed: string | null;
};
/** T&A step ← floor process whose good pieces fill it. */
const FLOOR: Record<string, string> = { cutting: 'CUT', printing: 'PRINT_RECEIVE', embroidery: 'EMB_RECEIVE', sewing: 'SEW', finishing: 'PACK', exFactory: 'SHIP' };
const START: Record<string, string> = { printing: 'PRINT_SEND', embroidery: 'EMB_SEND' };
/** Steps that must be over when a later floor step is finished. */
const BEFORE: [string, string[]][] = [
  ['cutting', ['yarnDyeing', 'knitting', 'dyeing', 'aop', 'file', 'testCutting', 'pp']], ['sewing', ['trims', 'cutting', 'printing', 'stone', 'embroidery']],
  ['finishing', ['sewing', 'garmentWash']], ['exFactory', ['finishing', 'preFinal', 'final']],
];

export function actualsOf(f: Facts): Actuals {
  const out: Actuals = {}, need = f.orderQty * doneShare(), moves = [...f.moves].sort((a, b) => a.date.localeCompare(b.date));
  for (const [key, process] of Object.entries(FLOOR)) {
    const own = moves.filter((m) => m.process === process), first = moves.find((m) => m.qty > 0 && (m.process === process || m.process === START[key]))?.date;
    let sum = 0, finish: string | undefined;
    for (const m of own) { sum += m.qty; if (need > 0 && sum >= need) finish ||= m.date; else finish = undefined; } // a later correction can open the step again
    if (first) out[key] = { start: first, finish, done: !!finish };
  }
  if (f.fabricPct !== null && f.fabricPct >= LIMIT.doneShare) out.dyeing = { done: true };
  if (f.trims?.items && f.trims.inHouse >= f.trims.items) out.trims = { done: true };
  for (const [key, date] of Object.entries(f.steps)) if (date) out[key] = { start: date, finish: date, done: true };
  if (f.auditPassed) out.final = { start: f.auditPassed, finish: f.auditPassed, done: true };
  for (const [key, earlier] of [...BEFORE].reverse()) if (out[key]?.done) for (const e of earlier) if (!out[e]?.done) out[e] = { ...out[e], done: true };
  if (out.dyeing?.done) for (const e of ['yarnDyeing', 'knitting']) if (!out[e]?.done) out[e] = { done: true };
  return out;
}

/** Ordered and finished pieces of every floor step, up to now. */
export const piecesOf = (f: Facts): Record<string, StepQty> => (f.orderQty > 0 ? Object.fromEntries(Object.entries(FLOOR).map(([key, process]) => [key, { need: f.orderQty, made: Math.max(0, f.moves.filter((m) => m.process === process).reduce((a, m) => a + m.qty, 0)), unit: 'pcs' as const }])) : {});
/** How much of a step is finished, in %, where a section counts it: pieces of the order, dyed fabric at cutting, trims items in house. */
export function sharesOf(f: Facts): Record<string, number> {
  const out: Record<string, number> = {}, put = (key: string, made: number, all: number) => { if (all > 0) out[key] = Math.min(100, Math.max(0, Math.floor((made / all) * 100))); };
  for (const [key, q] of Object.entries(piecesOf(f))) put(key, q.made, q.need);
  if (f.fabricPct !== null) put('dyeing', f.fabricPct, 100);
  if (f.trims) put('trims', f.trims.inHouse, f.trims.items);
  return out;
}

// ---------- capacity ----------
export type Load = { styleId: string; section: string; start: string; end: string; qty: number; /** still to be done; not known: all of it */ left?: number; /** made by a supplier: takes no capacity of ours */ out?: true; vendor?: string; /** what Planning or the T&A gave out, beside what the section's own lines already have there */ asked?: number; /** the days between the steps before and after: inside them the work can move without touching another step */ min?: string; max?: string };
/** What Planning or the factory's list says about outside work of one step. `qty` alone: only that part goes out. `by`: Planning asked for it, a work order is still to be made. */
export type Outside = { outside?: boolean; vendor?: string; qty?: number; from?: string; to?: string; by?: string | null; on?: string; reason?: string };
/** By section: the part of the job that our own factory does, and the part of that which is still open. */
export type Work = Record<string, { own: number; left: number; /** open part of what is outside */ outLeft?: number }>;
/** The open part of every floor step. Pieces that are further on have passed the earlier steps too. */
export function floorLeft(qty: number, made: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {}; let after = made.SHIP || 0;
  for (const [key, process] of [['finishing', 'PACK'], ['sewing', 'SEW'], ['embroidery', 'EMB_RECEIVE'], ['printing', 'PRINT_RECEIVE'], ['cutting', 'CUT']]) {
    const own = Math.max(after, made[process] || 0); if (key === 'finishing' || key === 'sewing') after = own;
    out[key] = !(qty > 0) || own >= qty * doneShare() ? 0 : 1 - Math.max(0, own) / qty;
  }
  return out;
}
/** Pieces a day the section has shown it can make: the best of the last three full months with entries on at least 15 days. */
export function bestMonth(days: { date: string; qty: number }[], today: string, workdays: (month: string) => number): number | null {
  const by = new Map<string, { qty: number; days: number }>();
  for (const d of days) { const m = d.date.slice(0, 7), x = by.get(m) || { qty: 0, days: 0 }; if (d.qty > 0) x.days++; x.qty += d.qty; by.set(m, x); }
  const last = [1, 2, 3].map((i) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1)).toISOString().slice(0, 7));
  const rates = last.flatMap((m) => { const x = by.get(m), n = workdays(m); return x && x.days >= 15 && n > 0 ? [x.qty / n] : []; });
  return rates.length ? Math.round(Math.max(...rates) / 100) * 100 : null;
}
/** The two T&A dates of every section with a capacity. */
export const FIELDS: Record<string, [string, string]> = {
  knitting: ['knittingStart', 'knittingEnd'], dyeing: ['dyeingFinishingStart', 'dyeingFinishingEnd'], cutting: ['cuttingStart', 'cuttingEnd'], printing: ['printingStart', 'printingEnd'],
  embroidery: ['embroideryStart', 'embroideryEnd'], sewing: ['sewingStartDate', 'sewingEnd'], finishing: ['finishingStart', 'finishingEnd'],
};
/** All steps in the order of the work, to know how far one can move. */
const CHAIN: [string, string, string][] = [
  ['yarnDyeing', 'yarnDyeingStart', 'yarnDyeingEnd'], ['knitting', ...FIELDS.knitting], ['dyeing', ...FIELDS.dyeing], ['aop', 'aopStart', 'aopEnd'], ['cutting', ...FIELDS.cutting], ['printing', ...FIELDS.printing], ['stone', 'stoneStart', 'stoneEnd'],
  ['embroidery', ...FIELDS.embroidery], ['sewing', ...FIELDS.sewing], ['garmentWash', 'garmentWashStart', 'garmentWashEnd'], ['finishing', ...FIELDS.finishing], ['exFactory', 'exFactoryDate', 'exFactoryDate'],
];
function room(section: string, start: string, end: string, p: Record<string, any>, g?: Record<string, any> | null) {
  const at = CHAIN.findIndex(([k]) => k === section), day = (k: string, f: string, plan: 'startDate' | 'finishDate') => dateOnly((k === 'sewing' && g?.[plan]) || p[f]);
  const before = CHAIN.slice(0, at).flatMap(([k, , b]) => day(k, b, 'finishDate') || []).sort().at(-1), after = CHAIN.slice(at + 1).flatMap(([k, a]) => day(k, a, 'startDate') || []).sort()[0];
  return { min: before && before < start ? before : start, max: after && after > end ? after : end };
}
export type LoadStyle = { id: string; quantity: number; fabricKg: number; needs: { print: boolean; emb: boolean }; planning: Record<string, any>; gantt?: Record<string, any> | null; work?: Work };
/** What a job asks of every section and when. A section without a date is named in `undated`, never guessed from another date. Work given outside stands apart (`out`) and loads no section of ours. */
export function loadsOf(s: LoadStyle, sections: string[]) {
  const p = s.planning || {}, loads: Load[] = [], undated: string[] = [];
  for (const section of sections) {
    if (section === 'printing' && !(s.needs.print || p.applicableProcesses?.printing)) continue;
    if (section === 'embroidery' && !(s.needs.emb || p.applicableProcesses?.embroidery)) continue;
    const work = s.work?.[section], all = ['knitting', 'dyeing'].includes(section) ? s.fabricKg : s.quantity, o: Outside = p.outsideProcesses?.[section] || {};
    if (!(all > 0)) continue;
    // `gone`: outside by the section's own lines. `more`: what Planning gives out on top of that.
    const own = all * (work?.own ?? 1), gone = all - own, more = o.outside ? own : Math.min(own, Math.max(0, Number(o.qty || 0) - gone)), open = own * (work?.left ?? 1), moreOpen = o.outside ? open : Math.min(more, open);
    // The line plan is the plan for sewing; before a line is planned the T&A dates count.
    const g = section === 'sewing' && s.gantt?.lineCode ? s.gantt : null, [a, b] = FIELDS[section] || ['', ''];
    // Packing runs beside sewing: a T&A that has only its last day starts with sewing.
    const y = dateOnly(g?.finishDate || p[b]) || dateOnly(g?.startDate || p[a]), x = dateOnly(g?.startDate || p[a]) || (section === 'finishing' && dateOnly(p.sewingStartDate)) || y;
    if (!x || !y) { if (open > 0) undated.push(section); continue; }
    const start = x < y ? x : y, end = x < y ? y : x, base = { styleId: s.id, section, start, end };
    if (own > more) loads.push({ ...base, qty: own - more, ...(work ? { left: open - moreOpen } : {}), ...room(section, start, end, p, g || (s.gantt?.lineCode ? s.gantt : null)) });
    if (gone + more > 0) loads.push({ ...base, ...(o.from && o.to ? { start: o.from, end: o.to } : {}), qty: gone + more, left: gone * (work?.outLeft ?? 1) + moreOpen, out: true, ...(more > 0 ? { asked: more } : {}), ...(o.vendor ? { vendor: o.vendor } : {}) });
  }
  return { loads, undated };
}
export const slotOf = (day: string) => `${day.slice(0, 7)}-${day.slice(8, 10) <= '10' ? 1 : day.slice(8, 10) <= '20' ? 2 : 3}`;
export const BEHIND = 'behind';
/**
 * Pieces or kg of one load in every ten-day slot, spread over the days the section works. With `today`: slots that are over keep the plan,
 * from today on only what is still open counts, and open work whose last day has passed stands under `behind`.
 */
export function spread(l: Load, sundayFactor: number, holidays: HolidayEntry[], today = ''): Map<string, number> {
  if (today) {
    const left = l.left ?? l.qty, now = slotOf(today), out = new Map([...spread(l, sundayFactor, holidays)].filter(([slot]) => slot < now));
    if (left > 0) for (const [slot, q] of l.end < today ? [[BEHIND, left] as const] : spread({ ...l, start: l.start > today ? l.start : today, qty: left }, sundayFactor, holidays)) out.set(slot, q);
    return out;
  }
  const off = new Map(holidays.map((h) => [String(h.date).slice(0, 10), Number(h.factor ?? 0)])), days: [string, number][] = [];
  for (let t = Date.parse(l.start), i = 0; t <= Date.parse(l.end) && i < 800; t += 86400_000, i++) { const d = new Date(t).toISOString().slice(0, 10); days.push([slotOf(d), off.get(d) ?? (new Date(t).getUTCDay() === 0 ? sundayFactor : 1)]); }
  const total = days.reduce((a, [, w]) => a + w, 0), out = new Map<string, number>();
  for (const [slot, w] of days) { const q = l.qty * (total ? w / total : 1 / days.length); if (q > 0) out.set(slot, (out.get(slot) || 0) + q); }
  return out;
}
