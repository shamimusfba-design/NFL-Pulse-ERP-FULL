/**
 * Sample tracking (pure rules): one sample of one style, from its order sheet to the buyer's comments.
 * A sample is a small production of its own: the sample section has its own knitting, dyeing, store, cutting, print, embroidery,
 * sewing and finishing, so nothing here reads the bulk production. Told by the factory on 2026-12-27.
 * Every state comes from what is already saved on the sample order sheet; nothing is typed a second time.
 * ASSUMPTIONS, not confirmed by the factory: who owns each task, and that only SMS and PP samples buy their own yarn and trims.
 * Covered by sample-tracking.rules.spec.ts.
 */
import type { Cell } from './tracking.rules';

export const SAMPLE_STAGES = ['Order', 'Material', 'Making', 'Buyer'] as const;
export type SampleTask = { key: string; /** place in SAMPLE_STAGES */ stage: number; name: string; /** who does the work */ owner: string; needs: string[] };
export const SAMPLE_TASKS: SampleTask[] = [
  { key: 'order', stage: 0, name: 'Sample order sheet', owner: 'Merchandising', needs: [] },
  { key: 'tna', stage: 0, name: 'T&A', owner: 'Sample Planning', needs: ['order'] },
  { key: 'yarn', stage: 0, name: 'Yarn requisition', owner: 'Merchandising', needs: ['order'] },
  { key: 'trimsOrder', stage: 0, name: 'Trims order', owner: 'Merchandising', needs: ['order'] },
  { key: 'knit', stage: 1, name: 'Knitting', owner: 'Sample', needs: ['tna', 'yarn'] },
  { key: 'dye', stage: 1, name: 'Dyeing', owner: 'Sample', needs: ['knit'] },
  { key: 'fabric', stage: 1, name: 'Fabric in store', owner: 'Sample', needs: ['dye'] },
  { key: 'trims', stage: 1, name: 'Trims in house', owner: 'Sample', needs: ['trimsOrder'] },
  { key: 'pattern', stage: 2, name: 'Pattern', owner: 'Sample', needs: ['tna'] },
  { key: 'cut', stage: 2, name: 'Cutting', owner: 'Sample', needs: ['fabric', 'pattern'] },
  { key: 'print', stage: 2, name: 'Print', owner: 'Sample', needs: ['cut'] },
  { key: 'emb', stage: 2, name: 'Embroidery', owner: 'Sample', needs: ['cut'] },
  { key: 'sew', stage: 2, name: 'Sewing', owner: 'Sample', needs: ['cut', 'print', 'emb', 'trims'] },
  { key: 'finish', stage: 2, name: 'Finishing', owner: 'Sample', needs: ['sew'] },
  { key: 'sent', stage: 3, name: 'Sent to buyer', owner: 'Sample', needs: ['finish'] },
  { key: 'comments', stage: 3, name: 'Buyer comments', owner: 'Buyer', needs: ['sent'] },
];
const AT = new Map(SAMPLE_TASKS.map((t, i) => [t.key, i]));
/** Samples made from the real fabric and trims of the order. */
const ACTUAL = ['SMS', 'PP'];
const ORDERED = ['ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE'];

type Span = { s?: string; e?: string };
export type SampleFacts = {
  /** null: the sample is needed and not ordered yet */
  sheet: null | {
    kind: string; status: string; qty: number; created: string | null; requiredDate: string | null; plannedDelivery: string | null;
    /** days Sample Planning gave: Knitting, Dyeing, AOP, Cutting, Print, Sewing */ tna: Record<string, Span> | null;
    /** day of every step in the sample room */ track: Record<string, string> | null;
    yarnReq: string; trims: string; sewnQty: number; sewnOn: string | null; makeStage: string | null; sentAt: string | null; resultAt: string | null; result: string | null;
    /** the buyer answered a salesman sample with the order itself */ ordered?: boolean;
    /** print or embroidery as the monthly report writes it: Solid, Print, Emb., Print+Emb. Empty: only the T&A tells */ finish?: string | null;
    /** a sample of the monthly report: what its present status says is done, where nobody wrote the day */ reached?: { done: string[]; begun?: string[] };
  };
};
type Fact = { done?: boolean; begun?: boolean; na?: boolean; date?: string | null; pct?: number | null };

function facts({ sheet: s }: SampleFacts): Record<string, Fact> {
  if (!s) return { order: {} };
  const t = s.track || {}, plan = s.tna || {}, planned = s.status === 'APPROVED', end = (k: string) => plan[k]?.e || null, actual = ACTUAL.includes(s.kind), sent = !!s.sentAt;
  const step = (day: string | undefined, due: string | null): Fact => (day ? { done: true, date: day } : { date: due });
  // What the report writes decides; without it the T&A does, and embroidery shows once it is sent out.
  const print = (s.finish ? /print/i.test(s.finish) : !!plan.Print) || !!t.printOut || !!t.printIn, emb = /emb/i.test(s.finish || '') || !!t.embOut || !!t.embIn;
  const sewn = sent || s.makeStage === 'Sewing ok' || (s.qty > 0 && s.sewnQty >= s.qty);
  const out: Record<string, Fact> = {
    order: s.status === 'RETURNED' ? { begun: true } : { done: true, date: s.created },
    tna: planned ? { done: true } : s.status === 'RETURNED' ? {} : { begun: true },
    // Yarn and trims are bought for the samples that use the real materials; any other sample takes what is there.
    // UNKNOWN: a sample of the monthly report, which says nothing about them.
    yarn: ['NOT_NEEDED', 'UNKNOWN'].includes(s.yarnReq) || (!actual && s.yarnReq === 'NOT_STARTED') ? { na: true } : { done: s.yarnReq !== 'NOT_STARTED' },
    trimsOrder: ['NOT_NEEDED', 'UNKNOWN'].includes(s.trims) || (!actual && s.trims === 'NOT_STARTED') ? { na: true } : { done: ORDERED.includes(s.trims) },
    // Planning gives no knitting or dyeing days when the fabric is already there.
    knit: planned && !plan.Knitting && !t.knit ? { na: true } : step(t.knit, end('Knitting')),
    dye: planned && !plan.Dyeing && !t.dye ? { na: true } : step(t.dye, end('Dyeing')),
    fabric: step(t.fabric, end('Dyeing')),
    trims: s.trims === 'NOT_NEEDED' ? { na: true } : s.trims === 'IN_HOUSE' ? { done: true, date: t.trims || null } : step(t.trims, null),
    pattern: step(t.pattern, null),
    cut: step(t.cut, end('Cutting')),
    print: !print ? { na: true } : t.printIn ? { done: true, date: t.printIn } : { begun: !!t.printOut, date: end('Print') },
    emb: !emb ? { na: true } : t.embIn ? { done: true, date: t.embIn } : { begun: !!t.embOut, date: end('Print') },
    sew: sewn ? { done: true, date: s.sewnOn } : { begun: !!t.sewStart || s.sewnQty > 0, date: end('Sewing'), pct: s.qty > 0 && s.sewnQty > 0 ? Math.round((s.sewnQty / s.qty) * 100) : null },
    finish: step(t.finish, null),
    sent: sent ? { done: true, date: s.sentAt } : { date: s.plannedDelivery || s.requiredDate },
    comments: s.result || s.ordered ? { done: true, date: s.resultAt } : { begun: sent },
  };
  const none = (k: string) => (k === 'print' && !print) || (k === 'emb' && !emb);
  for (const k of s.reached?.done || []) { const x = (out[k] ||= {}); if (!x.done && !none(k)) out[k] = { done: true, date: k === 'sent' ? x.date : null }; }
  // "Print / Emb out" does not say which of the two: the one with a day, else the one the sample has. Neither is written: print.
  for (const k of s.reached?.begun || []) if (!out[k]?.done && !(k === 'print' && t.embOut && !t.printOut) && !(k === 'emb' && t.printOut && !t.embOut) && !(none(k) && (print || emb))) out[k] = { ...out[k], na: false, begun: true };
  return out;
}

/** The state of every task of one sample, in the order of SAMPLE_TASKS. */
export function sampleCells(f: SampleFacts, today: string): Cell[] {
  const of = facts(f), get = (k: string) => (of[k] ||= {});
  // A later step that is done or begun says the steps before it were done, where nobody wrote their day; the planned day is not the day it was done. The order sheet and the T&A have a record of their own.
  for (let i = SAMPLE_TASKS.length - 1; i >= 0; i--) { const x = SAMPLE_TASKS[i], me = get(x.key); if (me.done || me.begun) for (const n of x.needs) { const b = get(n); if (!b.na && !b.done && n !== 'tna' && n !== 'order') { b.done = true; b.date = null; } } }
  return SAMPLE_TASKS.map((x) => {
    const me = get(x.key), date = me.date || null;
    if (me.na) return ['na', null, 0, null];
    if (me.done) return ['done', date, 0, null];
    if (date && date < today) return ['late', date, Math.round((Date.parse(today) - Date.parse(date)) / 864e5), me.pct ?? null];
    return [me.begun || (!!f.sheet || x.key === 'order') && x.needs.every((n) => get(n).done || get(n).na) ? 'run' : 'plan', date, 0, me.pct ?? null];
  });
}

/** The task a sample is stuck on: the first late one whose own needs are not late; -1 when nothing is late. */
export function sampleHold(cells: Cell[]): number {
  const late = cells.map((c, i) => (c[0] === 'late' ? i : -1)).filter((i) => i >= 0);
  return late.find((i) => SAMPLE_TASKS[i].needs.every((n) => cells[AT.get(n)!][0] !== 'late')) ?? late[0] ?? -1;
}

/** The buyers whose styles are sampled before the order (Bestseller): SMS, then the order. Every other buyer orders first, then fit and PP. */
const BEFORE_ORDER = ['ONLY', 'ONLYSONS', 'NAMEIT'];
/** The samples a new style starts with. Each style can change them. `key`: the buyer name as buyerKey() gives it. */
export const defaultRounds = (key: string): string[] => (BEFORE_ORDER.includes(key) ? ['Proto', 'SMS'] : ['Fit']);
