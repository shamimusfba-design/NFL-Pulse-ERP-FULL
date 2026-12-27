/**
 * Order tracking: every task of a job from the sample to the shipment, who owns it and how it stands (pure functions).
 * One row per job, one cell per task. Nothing is entered here: each task reads the record of the section that does the work.
 * Asked by the factory on 2026-12-27. Covered by tracking.rules.spec.ts.
 */
import type { TaRow } from '../management/job-history.rules';
import type { StepMap, Step } from './merch.rules';
import type { SampleState } from './sample.rules';

export const TRACK_STAGES = ['Sample', 'Order', 'Approval', 'Material', 'Pre-production', 'Production'] as const;
/** done: finished. late: its T&A day is over. run: open for work now. plan: not reached yet. na: this job does not need it. */
export type TrackState = 'done' | 'late' | 'run' | 'plan' | 'na';
export type TrackTask = { key: string; stage: number; name: string; /** the section that does the work */ owner: string; needs: string[] };
const t = (key: string, stage: number, name: string, owner: string, needs = ''): TrackTask => ({ key, stage, name, owner, needs: needs ? needs.split(' ') : [] });

/**
 * The tasks in the order of the work. `needs` is what must be finished before a task opens.
 * ASSUMPTIONS (not confirmed by the factory): the owner of each task; lab dip approval before dyeing; strike-off approval before bulk print and embroidery;
 * shipping sample and packing list before the shipment; trims in-house before sewing.
 */
export const TRACK_TASKS: TrackTask[] = [
  t('tech', 0, 'Tech pack', 'Merchandising'), t('proto', 0, 'Proto sample', 'Sample', 'tech'), t('protoOk', 0, 'Proto approval', 'Buyer', 'proto'), t('sms', 0, 'Salesman sample', 'Sample', 'protoOk'), t('cost', 0, 'Cost sheet', 'Merchandising', 'tech'), t('decision', 0, 'Buyer decision', 'Buyer', 'sms cost'),
  t('po', 1, 'PO entry', 'Merchandising', 'decision'), t('cad', 1, 'CAD consumption', 'CAD', 'po'), t('ie', 1, 'IE bulletin', 'IE', 'po'), t('fabric', 1, 'Fabric order sheet', 'Merchandising', 'cad'), t('yarnReq', 1, 'Yarn requisition', 'Merchandising', 'po'), t('ta', 1, 'T&A', 'Merchandising', 'cad ie'), t('bom', 1, 'Trims list (BOM)', 'Merchandising', 'po'), t('planOk', 1, 'Planning approval', 'Planning', 'fabric ta'),
  t('lab', 2, 'Lab dip', 'Merchandising', 'po'), t('labOk', 2, 'Lab dip approval', 'Buyer', 'lab'), t('strike', 2, 'Strike-off', 'Print / Emb', 'po'), t('strikeOk', 2, 'Strike-off approval', 'Buyer', 'strike'), t('pps', 2, 'PP sample', 'Sample', 'po'), t('ppsOk', 2, 'PP sample approval', 'Buyer', 'pps'),
  t('yarn', 3, 'Yarn in-house', 'Yarn Store', 'yarnReq planOk'), t('yarnDyeing', 3, 'Yarn dyeing', 'Yarn Dyeing', 'yarn'), t('knitting', 3, 'Knitting', 'Knitting', 'yarn yarnDyeing'), t('dyeing', 3, 'Dyeing, finishing', 'Dyeing', 'knitting labOk'), t('aop', 3, 'AOP / brush', 'Dyeing', 'dyeing'), t('trimsOrder', 3, 'Trims, accessories order', 'Merchandising', 'bom'), t('trims', 3, 'Trims in-house', 'Trims Store', 'trimsOrder'),
  t('file', 4, 'File handover', 'Merchandising', 'planOk ppsOk'), t('prePro', 4, 'Pre-production work', 'Planning', 'file'), t('sizeSet', 4, 'Size set', 'Technical', 'prePro'), t('thread', 4, 'Thread consumption', 'IE', 'ie'), t('pp', 4, 'PP meeting', 'Merchandising', 'sizeSet thread'),
  t('cutting', 5, 'Cutting', 'Cutting', 'pp dyeing aop'), t('printing', 5, 'Printing', 'Print / Emb', 'cutting strikeOk'), t('embroidery', 5, 'Embroidery', 'Print / Emb', 'cutting strikeOk'), t('sewing', 5, 'Sewing', 'Sewing', 'cutting trims'), t('garmentWash', 5, 'Garment wash', 'Finishing', 'sewing'), t('finishing', 5, 'Finishing, packing', 'Finishing', 'sewing garmentWash'),
  t('shipSample', 5, 'Shipping sample', 'Merchandising', 'sewing'), t('packing', 5, 'Packing list', 'Merchandising', 'po'), t('final', 5, 'Final inspection', 'Quality', 'finishing packing'), t('exFactory', 5, 'Shipment', 'Shipment', 'final shipSample'),
];
const AT = new Map(TRACK_TASKS.map((x, i) => [x.key, i]));
/** Tasks a merchandiser ticks by hand, because no section keeps a record of them. */
export const TICKED = ['strike', 'strikeOk', 'shipSample'] as const;
/** The section a login works for, as written on the tasks. */
const ROLE_OWNER: Record<string, string> = {
  MERCH_SAMPLE: 'Merchandising', MERCH_BULK: 'Merchandising', MERCH_BOTH: 'Merchandising', MERCH_HEAD: 'Merchandising', CAD: 'CAD', IE: 'IE', PLANNING: 'Planning', SAMPLE: 'Sample', TECHNICAL: 'Technical', YARN_STORE: 'Yarn Store', YARN_DYEING: 'Yarn Dyeing', KNITTING: 'Knitting', DYEING: 'Dyeing',
  TRIMS_STORE: 'Trims Store', CUTTING: 'Cutting', PRINTING: 'Print / Emb', EMBROIDERY: 'Print / Emb', SEWING: 'Sewing', FINISHING: 'Finishing', QUALITY: 'Quality', SHIPMENT: 'Shipment',
};
export const ownerOf = (roles: string[]) => roles.map((r) => ROLE_OWNER[r]).find(Boolean) || null;

/** What a section's record says about one task. `known` is false where no record exists, so later work may speak for it. */
type Fact = { done?: boolean; begun?: boolean; na?: boolean; known?: boolean; date?: string | null; late?: number; pct?: number | null; /** last day of the T&A */ plan?: string | null; /** the day it was really finished, when a section entered it */ real?: string | null };
export type SampleFacts = { tech: boolean; rounds: string[]; proto: SampleState | null; sms: SampleState | null; cost: boolean; decision: string | null; protoDue?: string | null; smsDue?: string | null };
export type TrackFacts = {
  /** the style as it was sampled, when it was sampled here */ sample: SampleFacts | null;
  /** a PO is entered */ order: boolean;
  /** the job came from the factory's reports: they say what is finished, and are silent about the rest */ reported?: boolean;
  /** the order workflow of the job; null for a job that came from the reports without it */ steps: StepMap | null;
  /** summary of the lab dips; null when the job has no colours yet */ labDip: string | null;
  checklist: { status: string; ordered: string } | null;
  yarnReq: boolean; cost: boolean; packing: string | null; printEmb: string | null;
  /** day of each task ticked by hand */ ticks: Record<string, string>;
  /** the T&A against what the sections entered */ ta: TaRow[]; /** steps the T&A has switched off */ off: string[];
};
/** state, day (the T&A day, or the real day once done), days late, finished part in %, last day of the T&A where the job has one, real last day once done */
export type Cell = [state: TrackState, date: string | null, late: number, pct: number | null, plan?: string | null, real?: string | null];

const TA_KEY: Record<string, string> = { sizeSet: 'testCutting' };
const STEP_OF: Record<string, Step> = { cad: 'CAD', ie: 'IE', file: 'FILE_HANDOVER', prePro: 'PRE_PRODUCTION', sizeSet: 'SIZE_SET', thread: 'THREAD', pp: 'PP_MEETING' };
/** Sections whose work is a paper or an approval, not pieces or kg. */
const PAPER = new Set(['Merchandising', 'Buyer', 'CAD', 'IE', 'Planning', 'Sample', 'Technical']);
const made = (s: SampleState | null) => !!s && ['WITH_BUYER', 'REVISE', 'APPROVED'].includes(s);

function facts(f: TrackFacts): Record<string, Fact> {
  const said = (done: boolean): Fact => ({ done, known: done || !f.reported }), out: Record<string, Fact> = {}, w = f.steps, s = f.sample, pe = String(f.printEmb || '').toLowerCase(), deco = /print|emb/.test(pe);
  if (s) {
    out.tech = { done: s.tech, known: true };
    out.proto = s.rounds.includes('Proto') ? { done: made(s.proto) && s.proto !== 'REVISE', begun: s.proto === 'MAKING', known: true, date: s.protoDue } : { na: true };
    out.protoOk = s.rounds.includes('Proto') ? { done: s.proto === 'APPROVED', known: true } : { na: true };
    out.sms = s.rounds.includes('SMS') ? { done: made(s.sms) && s.sms !== 'REVISE', begun: s.sms === 'MAKING', known: true, date: s.smsDue } : { na: true };
    out.cost = { done: s.cost || f.cost, known: !f.order }; out.decision = { done: s.decision === 'ORDER' || f.order, known: true };
  }
  // The order is the buyer's answer: with a PO the sample stage is over, whatever was left open there.
  if (f.order) for (const x of TRACK_TASKS) if (x.stage === 0 && !out[x.key]?.na) out[x.key] = { ...out[x.key], done: true, known: true };
  out.po = { done: f.order, known: true };
  for (const [key, step] of Object.entries(STEP_OF)) if (w) out[key] = said(w[step] === 'DONE');
  if (w) {
    // Sent to Planning: merchandising has done its part, the paper waits for the approval.
    out.fabric = said(['SENT', 'DONE'].includes(w.FABRIC_SHEET)); out.ta = said(['SENT', 'DONE'].includes(w.TNA) || (!!f.reported && f.ta.length > 0));
    out.planOk = said(w.FABRIC_SHEET === 'DONE' && w.TNA === 'DONE'); out.ppsOk = said(w.PP_SAMPLE === 'DONE');
  } else if (f.ta.length) out.ta = { done: true };
  out.yarnReq = { done: f.yarnReq }; out.pps = { done: out.ppsOk?.done };
  out.bom = f.checklist ? { done: f.checklist.status === 'READY', known: true } : {}; out.trimsOrder = f.checklist ? { done: f.checklist.ordered === 'ORDERED', begun: f.checklist.ordered === 'ORDERING', known: true } : {};
  out.lab = f.labDip === null ? {} : { done: f.labDip !== 'NOT_STARTED', known: true }; out.labOk = f.labDip === null ? {} : { done: f.labDip === 'ALL_APPROVED', known: true };
  for (const k of ['strike', 'strikeOk']) out[k] = deco ? { done: !!f.ticks[k], date: f.ticks[k] } : { na: true };
  out.shipSample = { done: !!f.ticks.shipSample, date: f.ticks.shipSample }; out.packing = { done: f.packing === 'SENT_TO_BUYER', begun: f.packing === 'PREPARED', known: !!f.packing && f.packing !== 'NOT_STARTED' };
  const ta = new Map(f.ta.map((r) => [r.key, r]));
  for (const x of TRACK_TASKS) {
    const k = TA_KEY[x.key] || x.key, r = ta.get(k);
    if (f.off.includes(k) || (!r && ['yarnDyeing', 'aop', 'garmentWash'].includes(k)) || (!r && k === 'printing' && !/print/.test(pe)) || (!r && k === 'embroidery' && !/emb/.test(pe))) { out[x.key] = { na: true }; continue; }
    if (!r) continue;
    const own = out[x.key] || {};
    out[x.key] = { ...own, done: own.done || r.done, begun: own.begun || !!r.actualStart || (r.pct ?? 0) > 0, known: own.known || r.done, date: r.done ? r.actualEnd || r.end : r.end, late: r.late, pct: r.pct, plan: r.end, real: r.done ? r.actualEnd : null };
  }
  // A job entered here keeps a record of every paper: there nothing is guessed from later work.
  if ((w && !f.reported) || !f.order) for (const x of TRACK_TASKS) if (PAPER.has(x.owner) || TICKED.includes(x.key as any)) (out[x.key] ||= {}).known = true;
  return out;
}

/** Every task of one job, in the order of TRACK_TASKS. */
export function trackOf(f: TrackFacts, today: string): Cell[] {
  const of = facts(f), get = (k: string) => (of[k] ||= {});
  // Work that has begun says that the papers before it were made, where no record says otherwise.
  for (let i = TRACK_TASKS.length - 1; i >= 0; i--) { const x = TRACK_TASKS[i], me = get(x.key); if (me.done || me.begun) for (const n of x.needs) { const b = get(n); if (!b.known && !b.na) b.done = true; } }
  return TRACK_TASKS.map((x) => {
    const me = get(x.key), date = me.date || null, plan = me.plan || null;
    if (me.na) return ['na', null, 0, null];
    // The real day only where a section entered one, and never a day after today (the import wrote planned days of the files there).
    const real = me.real && me.real <= today ? me.real : null, cell = (c: Cell): Cell => (real ? [c[0], c[1], c[2], c[3], plan, real] : plan ? [c[0], c[1], c[2], c[3], plan] : c);
    // Finished: the day is the real one only where a section entered it; the T&A page shows no "actual" otherwise.
    if (me.done) return cell(['done', date, 0, null]);
    if (date && date < today) return cell(['late', date, me.late || Math.round((Date.parse(today) - Date.parse(date)) / 864e5), me.pct ?? null]);
    const open = x.needs.every((n) => get(n).done || get(n).na);
    // Open: the work has begun, or everything before it is finished. A paper of a job from the reports, with no record at all, is not called open.
    return cell([me.begun || (open && (me.known || !(PAPER.has(x.owner) || TICKED.includes(x.key as any)))) ? 'run' : 'plan', date, 0, me.pct ?? null]);
  });
}

/** The step each kind of supplier work order is made for. */
export const WO_STEP: Record<string, string> = { TRIMS: 'trims', PRINTING: 'printing', EMBROIDERY: 'embroidery' };
/** A work order is asked for this many days before the T&A day of its step. */
export const WO_AHEAD_DAYS = 14;
/**
 * Work order sheets a merchandiser still has to make: the job needs the step, the step has not begun, its T&A day is over or within WO_AHEAD_DAYS,
 * and no sheet of that kind (draft or issued) names the job. Trims that the checklist shows as ordered need none.
 * ASSUMPTIONS (not confirmed by the factory): every job with print or embroidery gets a work order, also where the work is done in-house; 14 days ahead.
 */
export function woDue(cells: Cell[], have: Set<string>, today: string, /** steps the sections have begun (a late cell does not say it) */ begun: Set<string> = new Set()): string[] {
  const soon = new Date(Date.parse(today) + WO_AHEAD_DAYS * 864e5).toISOString().slice(0, 10);
  return Object.entries(WO_STEP).filter(([kind, key]) => {
    const [state, date] = cells[AT.get(key)!];
    return !have.has(kind) && !begun.has(key) && (state === 'late' || (state === 'plan' && !!date && date <= soon)) && !(kind === 'TRIMS' && cells[AT.get('trimsOrder')!][0] === 'done');
  }).map(([kind]) => kind);
}
/** The task a job is stuck on: the first one that is late and whose own needs are finished; -1 when nothing is late. */
export function holdOf(cells: Cell[]): number {
  const late = cells.map((c, i) => (c[0] === 'late' ? i : -1)).filter((i) => i >= 0);
  return late.find((i) => TRACK_TASKS[i].needs.every((n) => !['late'].includes(cells[AT.get(n)!][0]))) ?? late[0] ?? -1;
}
