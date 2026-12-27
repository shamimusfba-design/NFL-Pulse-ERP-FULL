/**
 * Which job a style of the buyer's PO belongs to (pure functions, no database). The style number is the buyer's, the job number the factory's own.
 * The factory's reports write a style freely: "BAD9055E+F" is two orders of UTG, "13999856/13999643" two styles in one job.
 */
import { baseOf, lotName } from './order.rules';

export type FileStyle = { styleNo: string; qty: number; ccd: string; pos: string[] };
export type KnownJob = { jobNo: string; styleNo: string; qty: number; ccd: string; pos: string[]; /** from the factory's reports: its POs are not known */ reported: boolean };
export type JobMatch = { base: string; last: { jobNo: string; qty: number; ccd: string }; /** the job that holds this very order */ already: string | null; /** lots of the reports with exactly these pieces */ alike: string[]; /** the newest lots, newest first */ lots: { jobNo: string; qty: number; ccd: string }[] };

/** "BAD9055E+F" is BAD9055E and BAD9055F. */
export function styleParts(v: string): string[] {
  const out: string[] = [];
  for (const p of v.toUpperCase().split(/[/+,&]/).map((x) => x.trim()).filter(Boolean)) out.push(/^[A-Z]$/.test(p) && out.length ? out[out.length - 1].replace(/[A-Z]$/, '') + p : p);
  return out;
}
/** The style without what changes from one repeat to the next: the last letter of a UTG order, the fabric code inside an OVS style. */
export function familyOf(v: string): string {
  const t = v.toUpperCase().replace(/\s+/g, ''), ovs = t.match(/^(\d{3}[A-Z]{3}\d{3,4})[A-Z0-9]*-(\d+)$/), utg = t.match(/^(BAD\d{3,})[A-Z]?$/);
  return ovs ? `${ovs[1]}-${ovs[2]}` : utg ? utg[1] : t;
}
const DAY = 864e5, lotOf = (jobNo: string) => Number(jobNo.match(/\b(\d+)(?:st|nd|rd|th)\b/i)?.[1]) || 1, near = (a: string, b: string) => Boolean(a && b) && Math.abs(Date.parse(a) - Date.parse(b)) <= 45 * DAY;

/** Lots that follow each other and together have the pieces of the file. */
function lotsWith(qty: number, ccd: string, lots: KnownJob[]): string[] {
  for (let i = 0; i < lots.length; i++) for (let k = i, sum = 0; k < lots.length && sum < qty; k++) { sum += lots[k].qty; if (sum === qty && lots.slice(i, k + 1).some((l) => near(l.ccd, ccd))) return lots.slice(i, k + 1).map((l) => l.jobNo); }
  return [];
}
export function matchJobs(s: FileStyle, jobs: KnownJob[]): JobMatch | null {
  const fam = familyOf(s.styleNo), same = jobs.filter((j) => styleParts(j.styleNo).some((p) => familyOf(p) === fam)), own = same.filter((j) => baseOf(j.jobNo));
  const pos = new Set(s.pos.map((p) => p.trim().toUpperCase())), exact = (j: KnownJob) => styleParts(j.styleNo).includes(s.styleNo.trim().toUpperCase());
  // Also a job whose number is not a factory job number yet (the first jobs of an empty database, "ONL 1") holds its PO.
  const already = same.find((j) => (exact(j) && j.pos.some((p) => pos.has(p.trim().toUpperCase()))) || (j.reported && styleParts(j.styleNo).some((p) => pos.has(p))));
  if (!own.length) return already ? { base: '', last: { jobNo: already.jobNo, qty: already.qty, ccd: already.ccd }, lots: [], already: already.jobNo, alike: [] } : null;
  // The newest job number counts when the style had several.
  const base = own.map((j) => baseOf(j.jobNo)).sort((a, b) => Number(b) - Number(a))[0], lots = own.filter((j) => baseOf(j.jobNo) === base).sort((a, b) => lotOf(a.jobNo) - lotOf(b.jobNo)), last = lots[lots.length - 1];
  const short = ({ jobNo, qty, ccd }: KnownJob) => ({ jobNo, qty, ccd });
  return { base, last: short(last), lots: lots.slice(-8).reverse().map(short), already: already?.jobNo || null, alike: already ? [] : lotsWith(s.qty, s.ccd, lots.filter((l) => l.reported)) };
}

/** "50006", "47204 80th" or "ONL 47204 80", as typed in the Job no. box. */
export function typedJob(v: string): { base: string; lot: string } {
  const m = v.trim().replace(/\s+/g, ' ').match(/^(?:[A-Z][A-Z0-9]{0,4} )?(\d{4,6})(?: (\d+(?:st|nd|rd|th)?))?$/i);
  if (!m) throw new Error(`${v.trim() || 'Empty'}: write a job number like 50006 or 47204 2nd`);
  return { base: m[1], lot: m[2] ? lotName(m[2]) : '' };
}
