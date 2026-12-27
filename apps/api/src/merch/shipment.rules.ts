/**
 * Shipment figures of the dashboards: was a finished job shipped in time, and how many pieces left against the order.
 * Only a job that counts as shipped stands here. It is on time when its last shipment left on or before the last closing date of its POs.
 * A shipment that the import brought forward from the reports, or only assumed because the ship date was over, has no real day.
 * The day of a job is known only when the pieces WITH a real day alone make it count as shipped: a few leftover pieces with a day say nothing about when the order left.
 * A job without a known day is "day not known" and is left out of the %.
 */
/** The day the job left, or null when it is not known. `done`: these pieces make the job count as shipped. */
export const knownDay = (last: string | null, dated: number, qty: number, done: (shipped: number, qty: number) => boolean) => (last && done(dated, qty) ? last : null);
export type ShipJob = { qty: number; shipped: number; /** counts as shipped */ done: boolean; /** YYYY-MM-DD, the last closing date */ due: string | null; /** YYYY-MM-DD the last pieces left, null when no entry has a real day */ last: string | null };
export type ShipLine = { key: string; jobs: number; onTime: number; late: number; unknown: number; /** % of the jobs whose day is known */ onTimePct: number | null; /** days after the closing date, average of the late jobs */ lateDays: number | null; order: number; shipped: number; short: number; over: number; /** shipped ÷ order, % */ shippedPct: number | null };

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
export function shipmentBy<T extends ShipJob>(jobs: T[], keyOf: (j: T) => string | null): ShipLine[] {
  const out = new Map<string, ShipLine & { sum: number }>();
  for (const j of jobs) {
    const k = j.done ? keyOf(j) : null; if (k == null) continue;
    const x = out.get(k) || { key: k, jobs: 0, onTime: 0, late: 0, unknown: 0, onTimePct: null, lateDays: null, order: 0, shipped: 0, short: 0, over: 0, shippedPct: null, sum: 0 }; out.set(k, x);
    x.jobs++; x.order += j.qty; x.shipped += j.shipped; x.short += Math.max(0, j.qty - j.shipped); x.over += Math.max(0, j.shipped - j.qty);
    if (!j.due || !j.last) x.unknown++; else if (j.last <= j.due) x.onTime++; else { x.late++; x.sum += days(j.due, j.last); }
  }
  return [...out.values()].map(({ sum, ...x }) => ({ ...x, onTimePct: x.onTime + x.late ? Math.round((x.onTime / (x.onTime + x.late)) * 100) : null, lateDays: x.late ? Math.round(sum / x.late) : null, shippedPct: x.order ? Math.round((x.shipped / x.order) * 1000) / 10 : null }));
}
