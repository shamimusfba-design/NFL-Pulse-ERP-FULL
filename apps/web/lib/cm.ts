/** SMV and CM of a job side by side. The server works out the figures (apps/api/src/ie/cm.rules.ts); here they are only compared. */
export type Wear = 'CHILD' | 'ADULT';
export type CmExtra = { name: string; from: number; to: number };
export type ChartRow = { no: string; garment: string; smv: number; child: number | null; childBulk: number | null; adult: number | null; adultBulk: number | null; cutPack?: Partial<Record<Wear, { cutting: number; packing: number }>> };
export type Chart = { date: string | null; bulkFrom: number; rows: ChartRow[]; extras: CmExtra[]; savedAt?: string };
export type CmJob = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string; garment: string; itemGroup: string; subItem: string; qty: number; smv: number | null; released: boolean; planned: number | null; sewn: number;
  /** people-minutes of the line for one piece */ used: number | null; efficiency: number | null; /** the SMV they stand for at the planned efficiency */ actualSmv: number | null; costCm: number | null; /** the SMV that the CM of the cost sheet pays for */ paidSmv: number | null;
  chart: { garment: string; chartSmv: number; chartCm: number; wear: Wear; bulk: boolean; /** cutting and packing minutes added to the bulletin */ added?: number; cm: number; extras: { name: string; cm: number }[]; chosen: boolean; sameItem: boolean } | null;
  /** what was chosen by hand */ choice?: { garment?: string; wear?: Wear; extras?: { name: string; cm: number }[] } | null;
};
export type CmData = { from: string; to: string; money: boolean; hasChart: boolean; jobs: CmJob[] };

/** How much more than the bulletin, in %. */
export const over = (value: number | null, smv: number | null) => (value && smv ? Math.round((value / smv - 1) * 1000) / 10 : null);
/** Up to 5% above the bulletin is usual spread, up to 15% wants a look. */
export const tone = (pct: number | null): 'done' | 'mid' | 'balance' | null => (pct === null ? null : pct <= 5 ? 'done' : pct <= 15 ? 'mid' : 'balance');
/** CM of the cost sheet less the CM of the chart: below 0 the job is costed too low. */
export const cmGap = (j: CmJob) => (j.costCm && j.chart ? Math.round((j.costCm - j.chart.cm) * 100) / 100 : null);
/** Jobs of one item together: the SMV that the lines need against the SMV that IE gives, weighed by the pieces sewn. */
export function byItem(jobs: CmJob[]) {
  const m = new Map<string, { item: string; jobs: number; pcs: number; smv: number; actual: number }>();
  for (const j of jobs) if (j.smv && j.actualSmv && j.sewn) { const x = m.get(j.itemGroup || 'Other') || { item: j.itemGroup || 'Other', jobs: 0, pcs: 0, smv: 0, actual: 0 }; m.set(x.item, x); x.jobs++; x.pcs += j.sewn; x.smv += j.smv * j.sewn; x.actual += j.actualSmv * j.sewn; }
  return [...m.values()].map((x) => ({ ...x, smv: x.smv / x.pcs, actual: x.actual / x.pcs, over: over(x.actual, x.smv)! })).sort((a, b) => b.over - a.over);
}
