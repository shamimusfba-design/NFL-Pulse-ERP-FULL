/** The job number of every style in an import. The buyer gives the style number, the factory the job number: styles with the same number are one job. */
import { buyerName } from './buyer';
import { StyleForm, styleUsed } from './order-entry';

export type Known = { /** sub-brand of its last job */ lineId?: string | null; base: string; nextLot: string; last: { jobNo: string; qty: number; ccd: string }; already: string | null; alike: string[]; lots?: { jobNo: string; qty: number; ccd: string }[] };
export type JobBase = { base: string; buyer: string; nextLot: string };
export type Plan = { jobNo: string; /** suggested, not typed */ auto: boolean; problem: string };
/** The server refuses a new number that is this far above the last job (job-number.ts). */
const FAR = 500, JOB = /^(?:[a-z][a-z0-9]{0,4} )?(\d{4,6})(?: (\d+)(st|nd|rd|th)?)?$/i;
const ordinal = (k: number) => { const r = k % 100; return k + (r >= 11 && r <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[k % 10] || 'th'); };
const read = (v: string) => { const m = v.trim().replace(/\s+/g, ' ').match(JOB); return m && m[2] !== '0' ? { base: m[1], lot: m[2] ? ordinal(Number(m[2])) : '' } : null; };

/** Written the way the factory does. The number of an old job alone means its next lot. */
export function cleanJob(v: string, bases: JobBase[]): string {
  const r = read(v); if (!r) return v.trim();
  const lot = r.lot || bases.find((b) => b.base === r.base)?.nextLot || ''; return [r.base, lot].filter(Boolean).join(' ');
}
/** Two orders of one UTG style (BAD9055E and F) with the same ship date are one job at the factory. */
const together = (s: StyleForm) => (/^BAD\d{3,}[A-Z]?$/i.test(s.styleNo.trim()) ? `${s.styleNo.trim().toUpperCase().replace(/[A-Z]$/, '')}|${s.pos.map((p) => p.ccd).sort()[0]}` : s.key);

export function planJobs(styles: StyleForm[], known: Record<string, Known | null | undefined>, bases: JobBase[], next: number): Map<string, Plan> {
  const used = styles.filter(styleUsed), taken = new Set(used.map((s) => read(s.jobNo || '')?.base).filter(Boolean)), out = new Map<string, Plan>(), mine = new Map<string, string>(); let n = next;
  for (const s of used) {
    const typed = s.jobNo?.trim(), k = known[s.key]; let jobNo = typed || '';
    if (!jobNo && k) jobNo = `${k.base} ${k.nextLot}`;
    if (!jobNo) { const g = `${s.buyerId}|${together(s)}`; jobNo = mine.get(g) || ''; if (!jobNo && next) { while (taken.has(String(n))) n++; jobNo = String(n++); mine.set(g, jobNo); } }
    out.set(s.key, { jobNo, auto: !typed, problem: '' });
  }
  for (const s of used) {
    const p = out.get(s.key)!, r = read(p.jobNo), k = known[s.key], old = r && bases.find((b) => b.base === r.base);
    p.problem = k?.already ? `This order is already job ${k.already}` : !s.buyerId ? 'Select the buyer' : !r ? 'Write a job number like 50006 or 47204 2nd' : old && !r.lot ? `Job ${r.base} exists, its next lot is ${r.base} ${old.nextLot}` : !old && !r.lot && next && Number(r.base) > next + FAR && !p.auto ? `Job ${r.base} is far above the last job` : used.some((o) => o.buyerId && o.buyerId !== s.buyerId && out.get(o.key)!.jobNo === p.jobNo) ? `Job ${p.jobNo} has two buyers` : '';
  }
  return out;
}
/** Types a job number for one style. A style that was only suggested this number keeps it, so that the two become one job. */
export const setJob = (styles: StyleForm[], plan: Map<string, Plan>, key: string, jobNo: string): StyleForm[] => styles.map((s) => { const p = plan.get(s.key); return s.key === key || (jobNo && p?.auto && p.jobNo === jobNo) ? { ...s, jobNo } : s; });
export function byJob(styles: StyleForm[], plan: Map<string, Plan>): { jobNo: string; styles: StyleForm[] }[] {
  const m = new Map<string, StyleForm[]>(); for (const s of styles.filter(styleUsed)) { const k = plan.get(s.key)?.jobNo || s.key; m.set(k, [...(m.get(k) || []), s]); }
  return [...m].map(([jobNo, list]) => ({ jobNo, styles: list }));
}
export const buyerIdOf = (buyers: { id: string; name: string }[], fromFile: string) => (fromFile.trim() && buyers.find((b) => buyerName(b.name).toLowerCase() === buyerName(fromFile).toLowerCase())?.id) || '';
