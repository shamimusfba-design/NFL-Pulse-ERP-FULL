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
/** The furthest step the job has reached, from the entries. */
export function jobStage(j: JobFigures): JobStage {
  const v = (p: Process) => j[p] || 0;
  if (v('SHIP') > 0) return j.orderQty > 0 && v('SHIP') >= j.orderQty ? 'SHIPPED' : 'PART_SHIPPED';
  if (v('PACK') > 0) return 'PACKING';
  if (v('FINISH') > 0) return 'FINISHING';
  if (v('SEW') > 0 || v('INPUT') > 0) return 'SEWING';
  if (v('CUT') > 0) return 'CUTTING';
  if (j.fabricRequired > 0 && j.fabricDelivered >= j.fabricRequired * 0.98) return 'FABRIC_READY';
  if (j.fabricDyed > 0 || j.fabricDelivered > 0) return 'DYEING';
  return 'NOT_STARTED';
}
/** Words of the factory's T&A and sewing follow-up reports, in the order of the work. */
export const NOW = { CUT: ['Cut Run', 'Cut Ok'], PRINT: ['Print Run', 'Print Ok'], EMB: ['Emb Run', 'Emb Ok'], SEW: ['Sewing Running', 'Sewing Completed'] } as const;
/** How far the text of the T&A report has come: file, test cut, PP meeting, ready to cut. */
const before = (t: string) => (/ppm done|need cut|ppm ok/i.test(t) ? 3 : /ppm due|pp meeting/i.test(t) ? 2 : /test cut|pattern|size set|direct bulk|report ok/i.test(t) ? 1 : 0);
const BEFORE = ['File Due', 'Need Test Cut', 'PPM Due', 'Need Cut'];
/** The present status of a job. Nobody types it: before cutting it is the text of the T&A report until the ERP steps are further, after that the entries.
 *  Steps that run at the same time stand side by side. */
export function presentStatus(j: { orderQty: number; made: Partial<Record<Process, number>>; needs: { print: boolean; emb: boolean }; /** text of the T&A report */ text?: string | null; steps?: { file?: boolean; sizeSet?: boolean; meeting?: boolean }; shipped?: boolean }): string[] {
  const v = (p: Process) => j.made[p] || 0, text = String(j.text || '').trim(), full = (n: number) => j.orderQty > 0 && n >= j.orderQty * (LIMIT.doneShare / 100);
  if (j.shipped || (j.orderQty > 0 && v('SHIP') >= j.orderQty)) return ['Shipped'];
  const part = v('SHIP') > 0 ? ['Part Shipped'] : [];
  if (full(v('SEW'))) return [NOW.SEW[1], ...part];
  // Pieces that are on the line have passed the steps before it, also when somebody did not enter them there.
  const onLine = full(v('INPUT')), cut = onLine || full(v('CUT')) || /cut ok/i.test(text) ? 1 : v('CUT') > 0 || v('INPUT') > 0 || /^cut run/i.test(text) ? 0 : -1;
  const out = (sent: Process, back: Process, goes: boolean) => (!goes && !v(sent) && !v(back) ? -1 : full(v(back)) || onLine ? 1 : v(sent) || v(back) ? 0 : -1);
  const state = { CUT: cut, PRINT: out('PRINT_SEND', 'PRINT_RECEIVE', j.needs.print), EMB: out('EMB_SEND', 'EMB_RECEIVE', j.needs.emb), SEW: v('INPUT') || v('SEW') ? 0 : -1 }, keys = Object.keys(NOW) as (keyof typeof NOW)[];
  const running = keys.filter((k) => state[k] === 0).map((k) => NOW[k][0]), done = keys.filter((k) => state[k] === 1);
  if (running.length || part.length) return [...running, ...part];
  if (done.length) return [NOW[done[done.length - 1]][1]];
  const at = j.steps?.meeting ? 3 : j.steps?.sizeSet ? 2 : j.steps?.file ? 1 : 0;
  return [text && text !== '0' && before(text) >= at ? text : BEFORE[at]];
}
export const stepsDone = (done: { step: string }[]) => { const has = (k: string) => done.some((s) => s.step === k); return { file: has('FILE_HANDOVER'), sizeSet: has('SIZE_SET'), meeting: has('PP_MEETING') }; };
/** Days to the cargo closing date; negative = passed. null = no date. */
export const daysTo = (ccd: string | null, today: string) => (ccd ? Math.round((Date.parse(ccd) - Date.parse(today)) / 864e5) : null);
/** Who sees the company-wide dashboard; the menu uses the same list. ADMIN always can. */
export const MANAGEMENT_ROLES = ['MANAGEMENT', 'DIRECTOR', 'OWNER', 'MANAGEMENT_HEAD'];
