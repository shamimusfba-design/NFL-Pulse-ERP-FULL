/**
 * Merchandising dashboard: orders, value, CM and shipments added up by month, merchandiser, buyer and team.
 * A job without a price gets an ESTIMATED FOB, so that value can be shown before the POs are imported: CM a piece ÷ the share that CM has in a FOB
 * (Settings, "Estimated FOB"). The CM is the factory's CM chart for the job's SMV; a job without SMV takes the average CM of its buyer, else of all jobs.
 * An estimate is never mixed in silently: every sum says how much of it is estimated. Asked by the owner on 27 December 2026.
 */
export type DashJob = {
  id: string; buyer: string; item: string; merchandiserId: string | null; merchandiser: string; team: string; qty: number; shipped: number; /** shipped in this year, by the day it left */ shippedYear: number; /** pieces that went by air */ air: number;
  /** YYYY-MM the order was confirmed (null: the reports gave no order date), and the month it ships */ ordered: string | null; ship: string | null; /** the entered price */ fob: number | null; /** $ a dozen by the CM chart, only when the job has its own SMV */ cm: number | null; smv: number | null;
};
export type Priced = DashJob & { price: number | null; est: boolean; /** $ a dozen, the buyer's average where the job has none */ cmUsed: number | null; left: number };
export type Sum = { key: string; jobs: number; pcs: number; value: number; /** part of the value that rests on an estimated FOB */ estValue: number; shipped: number; shippedValue: number; left: number; leftValue: number; openJobs: number; airJobs: number; airPcs: number };

const r2 = (v: number) => Math.round(v * 100) / 100;
/** The price of every job: the entered FOB, else the estimate from the CM. `done`: the job counts as shipped. */
export function price(jobs: DashJob[], cmShare: number, done: (shipped: number, qty: number) => boolean): Priced[] {
  const known = new Map<string, { pcs: number; cm: number }>();
  for (const j of jobs) if (j.cm && j.qty) for (const k of [j.buyer, '']) { const x = known.get(k) || { pcs: 0, cm: 0 }; known.set(k, x); x.pcs += j.qty; x.cm += j.cm * j.qty; }
  return jobs.map((j) => {
    const avg = known.get(j.buyer) || known.get(''), cmUsed = j.cm || (avg ? avg.cm / avg.pcs : null), est = j.fob == null;
    const price = j.fob != null ? j.fob : cmUsed && cmShare > 0 ? r2(cmUsed / 12 / (cmShare / 100)) : null;
    return { ...j, price, est, cmUsed, left: done(j.shipped, j.qty) ? 0 : Math.max(0, j.qty - j.shipped) };
  });
}
const empty = (key: string): Sum => ({ key, jobs: 0, pcs: 0, value: 0, estValue: 0, shipped: 0, shippedValue: 0, left: 0, leftValue: 0, openJobs: 0, airJobs: 0, airPcs: 0 });
function add(x: Sum, j: Priced) {
  const p = j.price || 0;
  x.jobs++; x.pcs += j.qty; x.value += p * j.qty; if (j.est) x.estValue += p * j.qty; x.shipped += j.shipped; x.shippedValue += p * j.shipped; x.left += j.left; x.leftValue += p * j.left; if (j.left) x.openJobs++; if (j.air) { x.airJobs++; x.airPcs += j.air; }
}
const round = (x: Sum): Sum => ({ ...x, value: Math.round(x.value), estValue: Math.round(x.estValue), shippedValue: Math.round(x.shippedValue), leftValue: Math.round(x.leftValue) });
/** Jobs added up by one of their words. */
export function sumBy(jobs: Priced[], keyOf: (j: Priced) => string | null): Sum[] {
  const out = new Map<string, Sum>();
  for (const j of jobs) { const k = keyOf(j); if (k == null) continue; const x = out.get(k) || empty(k); out.set(k, x); add(x, j); }
  return [...out.values()].map(round);
}
export type MonthLine = { month: string; inJobs: number; inPcs: number; inValue: number; due: Sum; /** what the buyers projected for the month, and the factory's sales target, in pieces */ projected: number | null; target: number | null };
/** Month by month: orders received in it, and what ships in it (shipped and still in hand). Past months are the history, coming months the forecast. */
export function monthLines(jobs: Priced[], from: string, to: string, projected: Map<string, number>, target: Map<string, number>): MonthLine[] {
  const due = new Map(sumBy(jobs, (j) => j.ship).map((s) => [s.key, s])), got = new Map(sumBy(jobs, (j) => j.ordered).map((s) => [s.key, s])), out: MonthLine[] = [];
  for (let m = from; m <= to; m = next(m)) { const g = got.get(m); out.push({ month: m, inJobs: g?.jobs || 0, inPcs: g?.pcs || 0, inValue: g?.value || 0, due: due.get(m) || empty(m), projected: projected.get(m) ?? null, target: target.get(m) ?? null }); }
  return out;
}
export const next = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };

export const SMV_BANDS: [name: string, upTo: number][] = [['Up to 5', 5], ['5 to 8', 8], ['8 to 12', 12], ['12 to 18', 18], ['Over 18', Infinity]];
export type CmLine = { key: string; jobs: number; pcs: number; /** by pieces */ smv: number; /** $ a dozen */ cm: number; /** cents a minute */ perMinute: number };
/** CM against SMV, and against the item. Only jobs with an own SMV count: an average CM would only repeat itself here. */
export function cmBy(jobs: Priced[], keyOf: (j: Priced) => string): CmLine[] {
  const out = new Map<string, { jobs: number; pcs: number; smv: number; cm: number }>();
  for (const j of jobs) { if (!j.cm || !j.smv || !j.qty) continue; const k = keyOf(j), x = out.get(k) || { jobs: 0, pcs: 0, smv: 0, cm: 0 }; out.set(k, x); x.jobs++; x.pcs += j.qty; x.smv += j.smv * j.qty; x.cm += j.cm * j.qty; }
  return [...out].map(([key, x]) => ({ key, jobs: x.jobs, pcs: x.pcs, smv: r2(x.smv / x.pcs), cm: r2(x.cm / x.pcs), perMinute: r2(((x.cm / 12) * 100) / x.smv) }));
}
export const bandOf = (smv: number) => SMV_BANDS.find(([, to]) => smv <= to)![0];
/** The few figures on top. */
export function totals(jobs: Priced[]) {
  const all = empty(''); let pcs = 0, value = 0; for (const j of jobs) { add(all, j); pcs += j.shippedYear; value += (j.price || 0) * j.shippedYear; }
  const pricedPcs = jobs.reduce((a, j) => a + (j.price ? j.qty : 0), 0);
  return { inHand: { jobs: all.openJobs, pcs: all.left, value: Math.round(all.leftValue) }, /** by the day the pieces left */ shipped: { pcs, value: Math.round(value) }, avgFob: pricedPcs ? r2(all.value / pricedPcs) : null,
    /** % of the order value that rests on an estimated FOB */ estShare: all.value ? Math.round((all.estValue / all.value) * 100) : 0, noPrice: jobs.filter((j) => !j.price).length, air: { jobs: all.airJobs, pcs: all.airPcs },
    /** jobs whose order date the reports did not give: they stand in no month of "orders received" */ noOrderDate: { jobs: jobs.filter((j) => !j.ordered).length, pcs: jobs.reduce((a, j) => a + (j.ordered ? 0 : j.qty), 0) } };
}

/** The brand of a job on the dashboard: the sub-brand of its quota line, with the buyer in front where the line's name does not say it; without a line, the buyer and "no sub-brand". */
export function brandOf(buyer: string, line?: string | null) {
  if (!line) return `${buyer}, no sub-brand`;
  // Spaces and signs do not count: the quota file writes "Only&Sons Junior" for the buyer "Only & Sons".
  const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  return plain(line).includes(plain(buyer)) ? line : `${buyer}: ${line}`;
}
