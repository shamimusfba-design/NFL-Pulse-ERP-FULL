/**
 * Merchandising business rules (pure functions, no database).
 * Used by the bulk and sample merchandising controllers. Covered by merch.rules.spec.ts.
 */
import { shippedAll } from '../management/management.rules';

// ---------- bulk workflow ----------
export const STEPS = ['ORDER', 'CAD', 'IE', 'PP_SAMPLE', 'THREAD', 'FABRIC_SHEET', 'TNA', 'FILE_HANDOVER', 'PRE_PRODUCTION', 'SIZE_SET', 'PP_MEETING'] as const;
export type Step = (typeof STEPS)[number];
export type StepStatus = 'WAIT' | 'READY' | 'SENT' | 'DONE' | 'REVIEW';
export type StepMap = Record<Step, StepStatus>;

/** Roles allowed to act on each step (ADMIN can always act). */
export const STEP_ROLES: Record<Step, string[]> = {
  ORDER: ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
  CAD: ['CAD'],
  IE: ['IE'],
  PP_SAMPLE: ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
  THREAD: ['IE'],
  FABRIC_SHEET: ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'], // approval: PLANNING
  TNA: ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'], // approval: PLANNING
  FILE_HANDOVER: ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
  PRE_PRODUCTION: ['PLANNING'],
  SIZE_SET: ['TECHNICAL'], // after the order is confirmed; the sample room works before it
  PP_MEETING: ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
};
/** Steps only the job's own merchandiser (or the merchandising head) saves. */
export const OWNER_STEPS = ['FABRIC_SHEET', 'TNA', 'FILE_HANDOVER', 'PP_MEETING'];
export const PLANNING_ROLES = ['PLANNING'];
export const MERCH_ROLES = ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'];
export const MERCH_EDIT_ROLES = ['MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'];

/** Task owner role created when a step becomes READY. */
export const STEP_TASK_ROLE: Partial<Record<Step, string>> = {
  CAD: 'CAD', IE: 'IE', PP_SAMPLE: 'MERCH_BULK', THREAD: 'IE', FABRIC_SHEET: 'MERCH_BULK', TNA: 'MERCH_BULK', FILE_HANDOVER: 'MERCH_BULK',
  PRE_PRODUCTION: 'PLANNING', SIZE_SET: 'TECHNICAL', PP_MEETING: 'MERCH_BULK',
};
export const STEP_TASK_TITLE: Partial<Record<Step, string>> = {
  CAD: 'Fabric consumption', IE: 'IE bulletin', PP_SAMPLE: 'PP sample', THREAD: 'Thread consumption', FABRIC_SHEET: 'Fabric order sheet',
  TNA: 'T&A plan', FILE_HANDOVER: 'Production file handover', PRE_PRODUCTION: 'Pre-production work', SIZE_SET: 'Size set', PP_MEETING: 'Call PP meeting',
};

/** What Planning gets to do when merchandising sends a paper. */
export const APPROVAL_TITLE: Partial<Record<Step, string>> = { FABRIC_SHEET: 'Approve fabric order sheet', TNA: 'Approve T&A plan' };
/** Planning approves the merchandiser's trims list before the store gets it (owner, 29 December 2026). */
export const CHECKLIST_TITLE = 'Approve trims checklist';
export const RELEASE_TITLE = 'Release fabric to knitting';
/** Until 25 December 2026 the T&A opened at Planning's desk under this title. */
export const OLD_TNA_TITLE = 'Generate and approve TNA';

export function defaultSteps(): StepMap {
  return { ORDER: 'DONE', CAD: 'READY', IE: 'READY', PP_SAMPLE: 'READY', THREAD: 'WAIT', FABRIC_SHEET: 'WAIT', TNA: 'WAIT', FILE_HANDOVER: 'WAIT', PRE_PRODUCTION: 'WAIT', SIZE_SET: 'WAIT', PP_MEETING: 'WAIT' };
}

/**
 * What must be finished before a step opens (told by the factory on 2026-12-24 and 25: when CAD and IE have delivered,
 * merchandising makes the fabric order sheet and the T&A and takes both to Planning). To change the order of work, change only this table.
 * On 2026-12-27: the fabric order sheet needs the CAD consumption only, the T&A needs every consumption: CAD, IE bulletin, thread, and lace
 * where the job has lace (lace is part of the CAD step, see laceDue).
 * ASSUMPTIONS: thread consumption follows the IE bulletin; every job needs an approved PP sample before the file is handed over
 * (the merchandising head can waive it).
 */
export const NEEDS: Record<Step, Step[]> = {
  ORDER: [], CAD: ['ORDER'], IE: ['ORDER'], PP_SAMPLE: ['ORDER'], THREAD: ['IE'],
  FABRIC_SHEET: ['CAD'],
  TNA: ['CAD', 'IE', 'THREAD'],
  FILE_HANDOVER: ['FABRIC_SHEET', 'TNA', 'PP_SAMPLE'],
  PRE_PRODUCTION: ['FILE_HANDOVER'], SIZE_SET: ['PRE_PRODUCTION'], PP_MEETING: ['SIZE_SET', 'THREAD'],
};
export type LaceLine = { name: string; metersPerPc: number };
/** The merchandiser says at the order that the garment has lace: CAD then cannot finish without the lace consumption, which it gets from Technical. */
export const hasLace = (meta: unknown) => (meta as any)?.lace === true;
export const laceDue = (meta: unknown, cad: { lace?: unknown[] } | null | undefined) => hasLace(meta) && !cad?.lace?.length;
export const PENDING_NAME: Partial<Record<Step, string>> = { CAD: 'CAD consumption', IE: 'IE bulletin', THREAD: 'Thread consumption' };
/** What still holds the T&A of a job, by name. A job whose T&A opened before 27 December 2026 is asked for the same. */
export const tnaPending = (w: StepMap, meta: unknown, cad: { lace?: unknown[] } | null | undefined) => [...NEEDS.TNA.filter((x) => w[x] !== 'DONE').map((x) => PENDING_NAME[x]!), ...(laceDue(meta, cad) ? ['Lace consumption'] : [])];
/** Opens the next steps after a change. Returns the steps that were waiting before. */
export function recompute(w: StepMap): Step[] {
  const opened = STEPS.filter((s) => w[s] === 'WAIT' && NEEDS[s].every((x) => w[x] === 'DONE'));
  for (const s of opened) w[s] = 'READY';
  return opened;
}

/** The papers of a job as its pieces show them: a job that is cut has its papers done, also when it came from the reports without any step. */
export const stepsBy = (w: StepMap, known: boolean, made: Made): StepMap => (!known && begun(made) ? (Object.fromEntries(STEPS.map((s) => [s, 'DONE'])) as StepMap) : w);
export type Made = Partial<Record<string, number>>;
const begun = (m: Made) => !!(m.CUT || m.INPUT || m.SEW || m.SHIP);
/** The stage in the lists: shipped and cut pieces say more than the papers. */
export const stageBy = (w: StepMap, made: Made, qty: number) => (shippedAll(made.SHIP || 0, qty) ? 'Shipped' : begun(made) ? 'In production' : stage(w));

export function stage(w: StepMap): string {
  if (w.ORDER !== 'DONE') return 'Order review';
  if (w.CAD !== 'DONE' || w.IE !== 'DONE') return 'CAD / IE work';
  if (w.FABRIC_SHEET !== 'DONE' || w.TNA !== 'DONE') return (w.FABRIC_SHEET === 'READY' || w.TNA === 'READY') ? 'Fabric sheet + TNA' : 'With Planning';
  if (w.FILE_HANDOVER !== 'DONE') return w.PP_SAMPLE !== 'DONE' ? 'PP sample' : 'File handover due';
  if (w.PRE_PRODUCTION !== 'DONE') return 'Pre-production';
  if (w.SIZE_SET !== 'DONE') return 'Size set';
  if (w.PP_MEETING !== 'DONE') return w.THREAD !== 'DONE' ? 'Thread consumption' : 'PP meeting';
  return 'In production';
}

export function canAct(roles: string[], allowed: string[]) {
  return roles.includes('ADMIN') || roles.some((r) => allowed.includes(r));
}

// ---------- file handover and size set ----------
/** Papers that must go with the file. Buyer comments on the PP sample must be corrected first. Returns what is missing, or null. */
export function handoverMissing(job: { printEmbType?: string | null; comments?: string | null; /** a further lot needs no new file, only its PO sheet */ further?: boolean }, documents: string[], commentsDone: boolean): string | null {
  if (!job.further && !documents.includes('MEASUREMENT')) return 'Add the measurement sheet';
  if (!job.further && job.printEmbType && job.printEmbType !== 'None' && !documents.includes('ARTWORK')) return 'Add the artwork';
  if (job.comments && !commentsDone) return 'Correct the file by the buyer comments first';
  return null;
}
/** The technical department tries each process once before the PP meeting. */
export function sizeSetChecks(printEmbType?: string | null) {
  const pe = String(printEmbType || '').toLowerCase();
  return ['Test cutting', ...(/print/.test(pe) ? ['Test print'] : []), ...(/emb/.test(pe) ? ['Test embroidery'] : []), 'Test sewing', 'Finishing', 'Measurement check'];
}

// ---------- fabric ----------
export type FabricPart = { part: string; fabric?: string; gsm?: number | string; comp?: string; consKgDz?: number | string; /** only these colours use the part; empty means all */ colors?: string[] };
const n = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };
export const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

const key = (c: string) => c.trim().toUpperCase();
export const usesPart = (p: { colors?: string[] }, colour: string) => !p.colors?.length || p.colors.some((c) => key(c) === key(colour));
/** Finish fabric kg for an order qty: sum of consumption (kg/dozen) × qty / 12. A part of some colours counts with the share of those colours. */
export function finishFabricKg(parts: FabricPart[], qty: number, colours: { colour: string; qty: number }[] = []) {
  const all = colours.reduce((a, c) => a + c.qty, 0), share = (p: FabricPart) => (p.colors?.length && all ? colours.filter((c) => usesPart(p, c.colour)).reduce((a, c) => a + c.qty, 0) / all : 1);
  return round(parts.reduce((a, p) => a + n(p.consKgDz) * share(p), 0) * qty / 12, 1);
}
/** Grey (knitting) fabric kg from finish fabric and process-loss %. */
export function greyFabricKg(finishKg: number, lossPct: number) {
  if (lossPct < 0 || lossPct >= 100) throw new Error('Process loss % must be between 0 and 99.9');
  return round(finishKg / (1 - lossPct / 100), 1);
}

// ---------- trims & accessories checklist ----------
export function checklistRequiredQty(orderQty: number, perPc: number, wastePct: number, unit = 'pcs') {
  if (orderQty < 0 || perPc < 0 || wastePct < 0) throw new Error('Quantities cannot be negative');
  const raw = (orderQty * perPc * (1 + wastePct / 100)) / (unit === 'gross' ? 144 : 1); // a gross is 144 pieces
  return unit === 'pcs' || unit === 'set' ? Math.max(0, Math.ceil(raw - 1e-6)) : round(raw, 2); // 100 x 1.1 is 110.00000000000001 for a computer
}
type NeedLine = { perPc: unknown; wastePct: unknown; unit: string; forColour?: string | null; requiredQty?: unknown };
/** The garments an item goes on: the whole order, or one colour of it. */
export const garmentsFor = (forColour: string | null | undefined, orderQty: number, breakdowns: Array<{ color: string; qty: number }>) =>
  forColour ? breakdowns.filter((b) => b.color === forColour).reduce((n, b) => n + b.qty, 0) : orderQty;
/** Required = garments x per piece x (1 + extra %). Without a per piece figure (cartons, rolls) the typed quantity stays. */
export const checklistNeed = (l: NeedLine, orderQty: number, breakdowns: Array<{ color: string; qty: number }>) =>
  Number(l.perPc) > 0 ? checklistRequiredQty(garmentsFor(l.forColour, orderQty, breakdowns), Number(l.perPc), Number(l.wastePct) || 0, l.unit) : Number(l.requiredQty) || 0;
export function checklistInHouse(lines: Array<{ orderStatus: string; requiredQty: number; receivedQty: number }>) {
  const ordered = lines.filter((l) => l.orderStatus === 'ORDERED');
  const need = ordered.reduce((a, l) => a + l.requiredQty, 0), rec = ordered.reduce((a, l) => a + Math.min(l.receivedQty, l.requiredQty), 0);
  const orderedState = ordered.length === 0 ? 'NOT_STARTED' : ordered.length === lines.length ? 'ORDERED' : 'ORDERING';
  const inHouse = need === 0 ? 'NOT_RECEIVED' : rec >= need && ordered.length === lines.length ? 'ALL_RECEIVED' : rec > 0 ? 'PARTLY_RECEIVED' : 'NOT_RECEIVED';
  return { ordered: orderedState, inHouse, orderedLines: ordered.length, lines: lines.length };
}

// ---------- colour × size ----------
export type BreakdownRow = { color: string; colorCode?: string | null; size: string; qty: number; ean?: string | null };
/** Checks a colour × size table against the order qty and drops empty cells. */
export function cleanBreakdown(rows: BreakdownRow[], orderQty: number): BreakdownRow[] {
  const seen = new Set<string>(), out: BreakdownRow[] = [], spelling = new Map<string, string>();
  for (const r of rows) {
    const typed = String(r.color || '').trim().replace(/\s+/g, ' '), size = String(r.size || '').trim().toUpperCase(), qty = Number(r.qty);
    if (!qty) continue;
    if (!typed || !size) throw new Error('Every quantity needs a colour and a size');
    if (!Number.isInteger(qty) || qty < 0) throw new Error(`${typed} ${size}: quantity must be a whole number`);
    const low = typed.toLowerCase(), color = spelling.get(low) || typed, key = `${low}|${size}`; spelling.set(low, color);
    if (seen.has(key)) throw new Error(`${color} ${size} is written twice`);
    seen.add(key); out.push({ color, colorCode: String(r.colorCode || '').trim() || null, size, qty, ...(r.ean ? { ean: r.ean } : {}) });
  }
  const total = out.reduce((a, r) => a + r.qty, 0);
  if (!out.length) throw new Error('Enter the colour and size quantities');
  if (total !== orderQty) throw new Error(`Colour and size total is ${total.toLocaleString('en-US')} pcs, order qty is ${orderQty.toLocaleString('en-US')} pcs`);
  return out;
}

// ---------- lab dip ----------
export const LAB_DIP_STATUS = ['NOT_STARTED', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export function labDipSummary(rows: Array<{ status: string }>) {
  if (!rows.length) return 'NOT_STARTED';
  if (rows.some((r) => r.status === 'REJECTED')) return 'REJECTED';
  if (rows.every((r) => r.status === 'APPROVED')) return 'ALL_APPROVED';
  if (rows.every((r) => r.status === 'NOT_STARTED')) return 'NOT_STARTED';
  return `${rows.filter((r) => r.status === 'APPROVED').length}/${rows.length}_APPROVED`;
}

// ---------- cost sheet (company format "Cost Sheet – Pre order") ----------
export const ACCESSORY_KEYS = ['ml', 'cl', 'ht', 'pt', 'bp', 'st', 'ct', 'el', 'ds', 'bl'] as const;
export type CostFabric = { d?: string; cons?: number | string; cw?: number | string; yarns?: Array<{ c?: string; p?: number | string; pc?: number | string }>; knit?: number | string; yd?: number | string; dye?: number | string; aop?: number | string; brush?: number | string; wp?: number | string };
export type CostInput = { rate?: number | string; fabs?: CostFabric[]; collar?: number | string; cm?: number | string; sp?: number | string; pearl?: number | string; emb?: number | string; wash?: number | string; sms?: number | string; ex?: number | string; com?: number | string; profit?: number | string; buy?: number | string; chem?: number | string } & Partial<Record<(typeof ACCESSORY_KEYS)[number], number | string>>;

/** Same formula as the company cost sheet (verified on 13251813 NMFLANA LS DRESS: FOB 3.43). */
export function calcCost(v: CostInput) {
  const rate = n(v.rate) || 115;
  const fabs = (v.fabs || []).map((f) => {
    const yarn = (f.yarns || []).reduce((a, y) => a + n(y.p) * n(y.pc) / 100, 0);
    const knit = n(f.knit) / rate, yd = n(f.yd) / rate, dye = n(f.dye) / rate, aop = n(f.aop);
    const base = yarn + knit + aop + yd + dye, waste = base * n(f.wp) / 100, perKg = base + waste + n(f.brush);
    const cons = n(f.cons) * (1 + n(f.cw) / 100);
    return { perKg, cons, perDz: perKg * cons, waste };
  });
  const fabTotal = fabs.reduce((a, f) => a + f.perDz, 0) + n(v.collar);
  const acc0 = ACCESSORY_KEYS.reduce((a, k) => a + n(v[k]), 0), accExcess = acc0 * n(v.ex) / 100, acc = acc0 + accExcess;
  const dozen = fabTotal + n(v.cm) + n(v.sp) + n(v.pearl) + n(v.emb) + n(v.wash) + acc + n(v.sms);
  const pc = dozen / 12, com = pc * n(v.com) / 100, prod = pc + com, profit = prod * n(v.profit) / 100, buy = prod * n(v.buy) / 100;
  return { fabs, fabTotal, acc, accExcess, dozen, pc, com, prod, profit, buy, fob: prod + profit + buy + n(v.chem) };
}

// ---------- job numbers ----------
export function ordinal(k: number) { const v = k % 100; return k + (v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[k % 10] || 'th'); }
export function nextLotNo(existingJobNos: string[], base: string) {
  let max = 1;
  for (const j of existingJobNos) { if (!j.includes(base)) continue; const m = j.match(/\b(\d+)(st|nd|rd|th)\b/i); if (m) max = Math.max(max, +m[1]); }
  return ordinal(max + 1);
}

// ---------- sample quota ----------
export function sampleSheetNo(seq: number, date = new Date()) {
  const yymm = date.toISOString().slice(2, 7).replace('-', '');
  return `SMP-${yymm}-${String(seq).padStart(4, '0')}`;
}
