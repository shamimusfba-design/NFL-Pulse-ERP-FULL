import { CUT_OK, saysCutOk } from '../cutting/extra-cut.rules';
import { Process } from '../production/production.rules';
import { LIMIT } from '../settings/limits';
/**
 * Owner's view, pure rules (no database).
 * Orders say "46804 3rd", the fabric reports "BS-ONS 46804 3RD": both are job 46804, lot 3. The first lot is written with or without "1st".
 */
export function jobKey(raw: string | null | undefined) {
  const t = String(raw || '').trim().toLowerCase();
  const m = t.match(/(?:^|[^\d])(\d{4,6})(?!\d)(?:[\s-]*(\d{1,3})\s*(?:st|nd|rd|th)\b)?/);
  if (!m) return t.replace(/\s+/g, ' ');
  return m[2] && m[2] !== '1' ? `${m[1]}#${m[2]}` : m[1];
}

export type JobFigures = { orderQty: number; fabricRequired: number; fabricDelivered: number; fabricDyed: number } & Partial<Record<Process, number>>;
export type JobStage = 'SHIPPED' | 'PART_SHIPPED' | 'PACKING' | 'FINISHING' | 'SEWING' | 'CUTTING' | 'FABRIC_READY' | 'DYEING' | 'NOT_STARTED';
/** An order leaves a little short: from the share in Rules and limits on it is shipped, the same on every page. */
export const shippedAll = (sent: number, qty: number) => qty > 0 && sent > 0 && sent >= (qty * LIMIT.doneShare) / 100;
/** The furthest step the job has reached, from the entries. */
export function jobStage(j: JobFigures): JobStage {
  const v = (p: Process) => j[p] || 0;
  if (v('SHIP') > 0) return shippedAll(v('SHIP'), j.orderQty) ? 'SHIPPED' : 'PART_SHIPPED';
  if (v('PACK') > 0) return 'PACKING';
  if (v('FINISH') > 0) return 'FINISHING';
  if (v('SEW') > 0 || v('INPUT') > 0) return 'SEWING';
  if (v('CUT') > 0) return 'CUTTING';
  if (j.fabricRequired > 0 && j.fabricDelivered >= j.fabricRequired * 0.98) return 'FABRIC_READY';
  if (j.fabricDyed > 0 || j.fabricDelivered > 0) return 'DYEING';
  return 'NOT_STARTED';
}
/** The words before cutting, in the order that the person gave on 2026-12-26. File Due and Po Sheet Due are one stage: a further lot only needs its PO sheet. */
const BEFORE = ['File Due', 'CAD', 'Need Test Cut', 'Ready Test Cut', 'Size Set Run', 'PPM Due', 'Need Cut'], FAB_DUE = 'Need Cut Fab Due';
/** How far a text of the T&A or of the size set report has come, as a place in BEFORE; -1 for any other text. */
export const before = (t: string) => [/^(po sheet|file) due/i, /^cad$/i, /^(need test cut|fabric due|rib due)/i, /^(ready test cut|test cutting|size set need cut)/i, /^(size set (run|sewing|report)|report going on|sewing (ok, ?sent|running .*due))/i, /ppm due|pp meeting|need ppm/i, /ppm done|ppm ok|^need cut/i].findIndex((x) => x.test(t));
/** The notes of the size set report are not a present status (person, 2026-12-26). They only say how far the job is. */
const isWord = (t: string) => /^(cad$|need test cut|ready test cut|size set (run|sewing|report)|ppm due|need cut)/i.test(t);
/** A further lot of a running job: "50011 20th". The first lot has no number of its own. */
export const furtherLot = (jobNo?: string | null) => +(String(jobNo || '').match(/\d{4,6}[\s-]*(\d{1,3})\s*(?:st|nd|rd|th)\b/i)?.[1] || 0) > 1;
/** A further lot gets no new size set and goes direct to bulk, unless the report says that one is made or Technical chooses it. */
export const directLot = (jobNo?: string | null, text?: string | null) => { const at = before(String(text || '').trim()); return furtherLot(jobNo) && !(at >= 1 && at <= 4); };

/** Steps that the present status reads. */
export const AHEAD_STEPS = ['FILE_HANDOVER', 'PRE_PRODUCTION', 'SIZE_SET', 'PP_MEETING'];
export type Ahead = { file?: boolean; /** CAD has not taken the file yet */ cad?: boolean; sizeSet?: boolean; meeting?: boolean; further?: boolean; /** no size set for this job */ direct?: boolean; /** where the size set is, from the checks of Technical */ sizeNow?: string };
/** Cutting, print or embroidery, sewing, report: the first check of the size set that is not OK. */
function sizeNow(checks: Record<string, any>): string | undefined {
  const ok = (k: string) => checks[k] === true || checks[k]?.result === 'OK', open = (k: string) => k in checks && !ok(k); if (!Object.values(checks).some((c) => c === true || c?.result)) return undefined;
  if (open('Test cutting')) return BEFORE[4];
  const out = [open('Test print') && 'Print', open('Test embroidery') && 'Emb'].filter(Boolean); if (out.length) return [BEFORE[4], ...out].join(' ');
  return open('Test sewing') ? 'Size Set Sewing' : 'Size Set Report Due';
}
export function ahead(steps: { step: string; status: string; data?: any }[], jobNo?: string | null, text?: string | null): Ahead {
  const of = (k: string) => steps.find((s) => s.step === k), has = (k: string) => of(k)?.status === 'DONE', size = of('SIZE_SET')?.data || {}, direct = size.route ? size.route === 'BULK' : directLot(jobNo, text), depts: string[] = of('FILE_HANDOVER')?.data?.departments || [];
  return { file: has('FILE_HANDOVER'), cad: !has('PRE_PRODUCTION') && depts.includes('CAD') && !of('PRE_PRODUCTION')?.data?.done?.CAD, sizeSet: has('SIZE_SET'), meeting: has('PP_MEETING'), further: furtherLot(jobNo), direct, sizeNow: direct ? undefined : sizeNow(size.checks || {}) };
}

/** Where a printed part is before and in print. Without it the challans decide. */
export type PrintStep = 'APPROVAL' | 'WASH' | 'WASH_FAILED' | 'READY' | 'RUN' | 'OK';
const PRINT_WORD: Partial<Record<PrintStep, string>> = { APPROVAL: 'Print Approval Due', WASH: 'Print Wash Test', WASH_FAILED: 'Print Wash Test Fail', RUN: 'Print Run' };
/** Cut less than this share of the pieces that sewing needs is still Cut Run; from here to CUT_OK a short cutting is due. */
const SHORT_FROM = 0.95;
export type Facts = { /** finish fabric of the job has reached cutting; undefined when no fabric plan is known */ fabric?: boolean; /** sewing has begun, but the job was on no line on the last two sewing days */ stopped?: boolean; /** pieces that finishing really entered as packed */ packed?: number; /** last audit before shipment */ audit?: 'PASS' | 'FAIL' | null; print?: PrintStep };
export type StatusJob = Facts & { orderQty: number; /** good cut pieces that sewing needs: the order and the extra input of the cutting matrix (cutNeed) */ cutNeed?: number; made: Partial<Record<Process, number>>; needs: { print: boolean; emb: boolean }; /** text of the T&A report */ text?: string | null; steps?: Ahead; shipped?: boolean };
/** The present status of a job. Nobody types it: before cutting it is the text of the T&A report until the ERP steps are further, after that the entries.
 *  Steps that run at the same time stand side by side. */
export function presentStatus(j: StatusJob): string[] {
  const v = (p: Process) => j.made[p] || 0, text = String(j.text || '').trim(), full = (n: number, share = LIMIT.doneShare / 100) => j.orderQty > 0 && n >= j.orderQty * share;
  if (j.shipped || shippedAll(v('SHIP'), j.orderQty)) return ['Shipped'];
  const part = v('SHIP') > 0 ? ['Part Shipped'] : [];
  if (full(v('SEW'))) return [j.audit === 'FAIL' ? 'Inspection Fail' : j.audit === 'PASS' ? 'Inspection Pass' : full(j.packed || 0) ? 'Ready for Inspection' : 'Sewing Completed', ...part];
  // Pieces that are on the line have passed the steps before it, also when somebody did not enter them there.
  const onLine = full(v('INPUT')), running: string[] = []; let done = '';
  const need = j.cutNeed || j.orderQty, cutOk = onLine || full(v('PRINT_SEND')) || full(v('EMB_SEND')) || (need > 0 && v('CUT') >= need * CUT_OK) || saysCutOk(text), cutting = !cutOk && (v('CUT') > 0 || v('INPUT') > 0 || /^cut run/i.test(text));
  if (cutOk) done = 'Cut Ok'; else if (cutting) running.push(need > 0 && v('CUT') >= need * SHORT_FROM ? 'Short Cutting Due' : 'Cut Run');
  const outside = (sent: Process, back: Process, goes: boolean, name: string) => { if (!goes && !v(sent) && !v(back)) return; if (full(v(back)) || onLine) done = `${name} Ok`; else if (v(sent) || v(back)) running.push(`${name} Run`); };
  if (!j.print || onLine) outside('PRINT_SEND', 'PRINT_RECEIVE', j.needs.print, 'Print');
  else if (j.print === 'OK') done = 'Print Ok'; else if (PRINT_WORD[j.print] && (cutOk || cutting)) running.push(PRINT_WORD[j.print]!);
  outside('EMB_SEND', 'EMB_RECEIVE', j.needs.emb, 'Emb');
  if (v('INPUT') || v('SEW')) running.push(j.stopped ? 'Sewing Stop' : 'Sewing Running');
  if (running.length || part.length) return [...running, ...part];
  if (done) return [done];

  const x = j.steps || {}, at = x.meeting ? 6 : x.sizeSet || (x.direct && x.file) ? 5 : x.file ? 1 : 0, told = before(text);
  if (told < 0 && text && text !== '0' && !at) return [text];
  // The checks of Technical are newer than the report, until the report says that the size set is over.
  if (x.sizeNow && at < 5 && told < 5) return [x.sizeNow];
  if (told >= Math.max(at, 1)) {
    if (told === 6) return [j.fabric === true || !/\b(fb|fab)\b/i.test(text) ? BEFORE[6] : FAB_DUE];
    return [told === 2 && j.fabric ? BEFORE[3] : isWord(text) ? text : BEFORE[told]];
  }
  if (at === 6) return [j.fabric === false ? FAB_DUE : BEFORE[6]];
  if (at === 1 && !x.cad) return [j.fabric ? BEFORE[3] : BEFORE[2]];
  return [at === 0 && x.further ? 'Po Sheet Due' : BEFORE[at]];
}
/** Days to the cargo closing date; negative = passed. null = no date. */
export const daysTo = (ccd: string | null, today: string) => (ccd ? Math.round((Date.parse(ccd) - Date.parse(today)) / 864e5) : null);
/** Who sees the company-wide dashboard; the menu uses the same list. ADMIN always can. */
export const MANAGEMENT_ROLES = ['MANAGEMENT', 'DIRECTOR', 'OWNER', 'MANAGEMENT_HEAD'];
