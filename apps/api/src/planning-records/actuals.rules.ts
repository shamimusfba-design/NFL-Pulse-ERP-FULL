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
export type Load = { styleId: string; section: string; start: string; end: string; qty: number };
const FIELDS: Record<string, [string, string]> = {
  knitting: ['knittingStart', 'knittingEnd'], dyeing: ['dyeingFinishingStart', 'dyeingFinishingEnd'], cutting: ['cuttingStart', 'cuttingEnd'], printing: ['printingStart', 'printingEnd'],
  embroidery: ['embroideryStart', 'embroideryEnd'], sewing: ['sewingStartDate', 'sewingEnd'], finishing: ['finishingStart', 'finishingEnd'],
};
export type LoadStyle = { id: string; quantity: number; fabricKg: number; needs: { print: boolean; emb: boolean }; planning: Record<string, any>; gantt?: Record<string, any> | null };
/** What a job asks of every section and when. A section without a date is named in `undated`, never guessed from another date. Work given outside loads no section of ours. */
export function loadsOf(s: LoadStyle, sections: string[]) {
  const p = s.planning || {}, loads: Load[] = [], undated: string[] = [], outside = (k: string) => !!p.outsideProcesses?.[k]?.outside;
  for (const section of sections) {
    if (section === 'printing' && !(s.needs.print || p.applicableProcesses?.printing)) continue;
    if (section === 'embroidery' && !(s.needs.emb || p.applicableProcesses?.embroidery)) continue;
    if (outside(section)) continue;
    const qty = ['knitting', 'dyeing'].includes(section) ? s.fabricKg : s.quantity;
    if (!(qty > 0)) continue;
    // The line plan is the plan for sewing; before a line is planned the T&A dates count.
    const g = section === 'sewing' && s.gantt?.lineCode ? s.gantt : null, [a, b] = FIELDS[section] || ['', ''];
    const x = dateOnly(g?.startDate || p[a]), y = dateOnly(g?.finishDate || p[b]) || x;
    if (!x || !y) { undated.push(section); continue; }
    loads.push({ styleId: s.id, section, start: x < y ? x : y, end: x < y ? y : x, qty });
  }
  return { loads, undated };
}
export const slotOf = (day: string) => `${day.slice(0, 7)}-${day.slice(8, 10) <= '10' ? 1 : day.slice(8, 10) <= '20' ? 2 : 3}`;
/** Pieces or kg of one load in every ten-day slot, spread over the days the section works. */
export function spread(l: Load, sundayFactor: number, holidays: HolidayEntry[]) {
  const off = new Map(holidays.map((h) => [String(h.date).slice(0, 10), Number(h.factor ?? 0)])), days: [string, number][] = [];
  for (let t = Date.parse(l.start), i = 0; t <= Date.parse(l.end) && i < 800; t += 86400_000, i++) { const d = new Date(t).toISOString().slice(0, 10); days.push([slotOf(d), off.get(d) ?? (new Date(t).getUTCDay() === 0 ? sundayFactor : 1)]); }
  const total = days.reduce((a, [, w]) => a + w, 0), out = new Map<string, number>();
  for (const [slot, w] of days) { const q = l.qty * (total ? w / total : 1 / days.length); if (q > 0) out.set(slot, (out.get(slot) || 0) + q); }
  return out;
}
