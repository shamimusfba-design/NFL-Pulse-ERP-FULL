/**
 * The Sample page (pure rules): the samples ordered in the ERP and the samples of the sample section's monthly report in one list.
 * The report has one line per colour; here a sample is one line with its colours inside. Its present status is the one the report gives.
 * Covered by sample-list.rules.spec.ts.
 */
import { buyerName } from '../buyer-name';
import { sampleGroup } from '../quota/quota.rules';
import { STAGES } from '../samples/schedule.rules';
import type { LeadGroup } from './sample-lead.rules';
import { buyerKey } from './sample.rules';

/** One style of one buyer, however the buyer is written. */
export const styleKeyOf = (buyer: string, styleNo: string) => `${buyerKey(buyerName(buyer))}|${styleNo.trim().toUpperCase().replace(/\s+/g, ' ')}`;
/** Style, kind of sample, round and colour: stays the same in the next month's report. */
export const colourKey = (styleKey: string, kind: string, round: number, color: string) => [styleKey, kind, round > 1 ? `R${round}` : '', color.trim().toUpperCase().replace(/\s+/g, ' ')].join('#');
/** From the order sheet to the buyer's answer. The words of the sample section's report, and before them those of an order that is not in it yet. */
export const PRESENT = ['To order', 'T&A pending', 'Returned by Planning', ...STAGES.slice(0, 10), 'Delivered', ...STAGES.slice(10), 'Dropped'] as const;
const AT = new Map<string, number>(PRESENT.map((s, i) => [s, i]));
/** Nothing left to make: the buyer answered, it is delivered, or it was cancelled or dropped. */
export const ENDED: readonly string[] = ['Delivered', 'Approved', 'Revised', 'In stock', 'Cancelled', 'Dropped'];
/** Before the cutting the days can still be planned. */
export const PLANNABLE: readonly string[] = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut'];

export type Line = {
  id: string; month: string; category: string; buyer: string; brand: string | null; merchandiser: string | null; styleNo: string; types: string[]; color: string; coll: string | null; finish: string | null; qty: number; receivedOn: string | null; dyeClose: string | null; sewStart: string | null; sewClose: string | null; dueOn: string | null;
  sewnQty: number; sewnOn: string | null; deliveredQty: number; deliveredOn: string | null; stage: string; place: string | null; delayReason: string | null; note: string | null; track: Record<string, string> | null;
};
/** All pieces are out and the report still names the last step of the sample room. */
export const statusOfLine = (l: Pick<Line, 'stage' | 'qty' | 'deliveredQty'>) => (l.deliveredQty >= l.qty && (AT.get(l.stage) ?? 0) < AT.get('Delivered')! ? 'Delivered' : l.stage);
export type Colour = { color: string; qty: number; sewn: number; sent: number; status: string };
export type Sample = {
  key: string; styleKey: string; month: string; kind: string; group: LeadGroup; buyer: string; text: string; merchandiser: string | null; styleNo: string; coll: string | null; finish: string | null; colours: Colour[]; qty: number; sewn: number; sent: number;
  received: string | null; dyeClose: string | null; sewStart: string | null; sewClose: string | null; due: string | null; sentOn: string | null; sewnOn: string | null; status: string; place: string | null; delayReason: string | null; note: string | null; track: Record<string, string>; lines: string[];
};
const min = (l: (string | null)[]) => l.filter(Boolean).sort()[0] || null, max = (l: (string | null)[]) => l.filter(Boolean).sort().at(-1) || null, uniq = (l: (string | null)[]) => [...new Set(l.filter(Boolean))].join(', ') || null;
/** Offer, Development and Proto are the samples before the SMS. */
export const groupOf = (types: string[]): LeadGroup => (types.some((t) => /^(sms|salesman)$/i.test(t)) ? 'SMS' : types.some((t) => /^pp$/i.test(t)) ? 'PP' : types.some((t) => sampleGroup(t) === 'dev') ? 'DEV' : 'OTHER');

/** The colours a step is for: print and embroidery only those that have it, where the report says which. */
export function decorated<T extends { finish: string | null }>(lines: T[], step: string): T[] {
  const kind = step.startsWith('print') ? /print/i : step.startsWith('emb') ? /emb/i : null, have = kind ? lines.filter((l) => kind.test(l.finish || '')) : lines; return have.length ? have : lines;
}
/** The report writes a colour again for every size or part: one line each here. */
function coloursOf(lines: Line[]): Colour[] {
  const by = new Map<string, Colour>();
  for (const l of lines) { const status = statusOfLine(l), k = `${l.color.toLowerCase()}#${status}`, c = by.get(k); if (c) { c.qty += l.qty; c.sewn += l.sewnQty; c.sent += l.deliveredQty; } else by.set(k, { color: l.color, qty: l.qty, sewn: l.sewnQty, sent: l.deliveredQty, status }); }
  return [...by.values()];
}
/** The lines of the report, one sample per style, type and month. A sample stands where its slowest colour stands. `byStatus`: for the sample room, the colours that stand at different steps apart. */
export function samplesOf(lines: Line[], byStatus = false): Sample[] {
  const by = new Map<string, Line[]>();
  for (const l of lines) { const k = `${styleKeyOf(l.buyer, l.styleNo)}#${l.types.join(' + ')}#${l.month}${byStatus ? `#${statusOfLine(l)}` : ''}`; by.set(k, [...(by.get(k) || []), l]); }
  return [...by].map(([key, all]) => {
    // A cancelled colour does not hold the others; a sample is cancelled when every colour is.
    const live = all.filter((l) => l.stage !== 'Cancelled'), of = live.length ? live : all, f = of[0], sum = (g: (l: Line) => number) => of.reduce((n, l) => n + g(l), 0), track: Record<string, string> = {};
    // A step is done when it is done for every colour: the day of the last one.
    // Print and embroidery only for the colours that have it. Where it went and the courier number are words, not days.
    for (const k of new Set(of.flatMap((l) => Object.keys(l.track || {})))) {
      if (k.endsWith('To') || k === 'dhl') { track[k] = uniq(of.map((l) => l.track?.[k] || null))!; continue; }
      const ask = decorated(of, k); if (ask.every((l) => l.track?.[k])) track[k] = max(ask.map((l) => l.track![k]))!;
    }
    const status = of.map(statusOfLine).reduce((a, b) => ((AT.get(b) ?? 0) < (AT.get(a) ?? 0) ? b : a));
    return {
      key, styleKey: key.split('#')[0], month: f.month, kind: f.types.join(' + ') || f.category, group: f.category === 'SMS' ? 'SMS' : f.category === 'PP' ? 'PP' : groupOf(f.types), buyer: buyerName(f.buyer), text: f.brand || f.buyer, merchandiser: f.merchandiser, styleNo: f.styleNo.trim(), coll: uniq(of.map((l) => l.coll)), finish: uniq(of.map((l) => l.finish)),
      colours: coloursOf(all), qty: sum((l) => l.qty), sewn: sum((l) => l.sewnQty), sent: sum((l) => l.deliveredQty),
      received: min(of.map((l) => l.receivedOn)), dyeClose: max(of.map((l) => l.dyeClose)), sewStart: min(of.map((l) => l.sewStart)), sewClose: max(of.map((l) => l.sewClose)), due: max(of.map((l) => l.dueOn)), sentOn: max(of.map((l) => l.deliveredOn)), sewnOn: max(of.map((l) => l.sewnOn)),
      status, place: uniq(of.map((l) => l.place)), delayReason: uniq(of.map((l) => l.delayReason)), note: uniq(of.map((l) => l.note)), track, lines: all.map((l) => l.id),
    };
  });
}
/** A sample that was not finished stands again in the next month's sheet: only the newest one counts. */
export function newestOnly(list: Sample[]): Sample[] {
  const last = new Map<string, string>(); for (const s of list) { const k = `${s.styleKey}#${s.kind}`; if ((last.get(k) || '') < s.month) last.set(k, s.month); }
  return list.filter((s) => isEnded(s.status) || last.get(`${s.styleKey}#${s.kind}`) === s.month);
}
/** Present status of a sample that is ordered in the ERP. */
export function statusOfSheet(s: { status: string; sentAt: unknown; result: string | null; makeStage: string | null; sampleType: string } | null): string {
  if (!s) return 'To order';
  if (s.result) return s.result === 'APPROVED' ? 'Approved' : 'Revised';
  if (s.sentAt) return 'Comments due';
  if (s.status === 'RETURNED') return 'Returned by Planning';
  return s.status === 'APPROVED' ? s.makeStage || (s.sampleType.startsWith('Proto') ? 'Pattern due' : 'Fabric due') : 'T&A pending';
}
export const isEnded = (status: string) => ENDED.includes(status);
/** Past its delivery date and still with the factory. */
export const isDelayed = (r: { status: string; due: string | null }, today: string) => !!r.due && r.due < today && !isEnded(r.status) && r.status !== 'Comments due';

/** The steps the status says are done, for a sample whose days nobody wrote. */
const REACHED: Record<string, { done: string[]; begun?: string[] }> = {
  'Trims due': { done: ['fabric'] }, 'Fabric ok': { done: ['fabric'] }, 'Need cut': { done: ['fabric'] }, 'Print / Emb due': { done: ['cut'] }, 'Print / Emb out': { done: ['cut'], begun: ['print', 'emb'] }, 'Ready for sewing': { done: ['cut', 'print', 'emb'] }, 'Sewing running': { done: ['cut'], begun: ['sew'] }, 'Sewing ok': { done: ['sew'] },
  Delivered: { done: ['finish', 'sent'] }, 'Comments due': { done: ['finish', 'sent'] }, Approved: { done: ['finish', 'sent', 'comments'] }, Revised: { done: ['finish', 'sent', 'comments'] }, 'In stock': { done: ['finish', 'sent', 'comments'] },
};
export const reached = (status: string) => REACHED[status] || { done: [] };

export type Start = 'OFFER' | 'DEVELOPMENT' | null;
/** How a style began. Offer: designed by the factory. Development: from the buyer's design, tech pack or sample. Only what is written counts; nothing is guessed. */
export function startOf(told: string | null | undefined, kinds: string[]): Start {
  if (told === 'OFFER' || told === 'DEVELOPMENT') return told;
  const all = kinds.join(' ').toLowerCase(); return /\boffer\b/.test(all) ? 'OFFER' : /\b(development|proto)\b/.test(all) ? 'DEVELOPMENT' : null;
}
export type Hit = 'ORDERED' | 'DROPPED' | 'OPEN';
/** The samples an order is hoped for from: SMS of the Bestseller brands, PP of the others too. */
export const HIT_GROUPS = ['SMS', 'PP'];
/** Hit rate, by style: an order is confirmed when the style has a job or the buyer's yes is written. */
export const hitOf = (x: { jobs: number; decision: string | null }): Hit => (x.jobs || x.decision === 'ORDER' ? 'ORDERED' : x.decision === 'DROP' ? 'DROPPED' : 'OPEN');

/** Materials of a PP sample follow the papers of its job. */
export const labDipOf = (l: { status: string }[]): string | null => (!l.length ? null : l.every((x) => ['APPROVED', 'NOT_NEEDED'].includes(x.status)) ? 'APPROVED' : l.some((x) => x.status === 'REJECTED') ? 'REJECTED' : l.some((x) => x.status !== 'NOT_STARTED') ? 'SUBMITTED' : 'NOT_STARTED');
export const trimsOf = (c: { ordered: string; inHouse: string } | null): string | null => (!c ? null : c.inHouse === 'ALL_RECEIVED' ? 'IN_HOUSE' : c.inHouse === 'PARTLY_RECEIVED' ? 'PARTLY_IN_HOUSE' : c.ordered === 'NOT_STARTED' ? 'NOT_STARTED' : 'ORDERED');
