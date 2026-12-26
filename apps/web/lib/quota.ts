/** Figures of the Quota page. The rules (which order belongs to which sub-brand, the quota of a month) are the server's: apps/api/src/quota. */
export type Cell = { quota: number | null; ordered: number; accepted: number; jobs: number; projected: number; typed: boolean; confirmed: number };
export type QuotaLine = { id: string; team: string; leader: string; name: string; buyers: string[]; monthQty: number | null; devQuota: number | null; smsQuota: number | null; otherQuota: number | null; people: string[]; months: Record<string, Cell> };
export type OpenGroup = { key: string; buyer: string; merchandiser: string; text: string; jobs: number; qty: number; samples: number; some: string[]; lines: string[] };
export type Loose = { ordered: number; jobs: number; projected: number; confirmed: number };
export type QuotaReport = { month: string; months: string[]; can: boolean; summaryDate: string; rows: QuotaLine[]; targets: Record<string, number | null>; stopped: { id: string; name: string }[]; loose: Record<string, Loose>; open: OpenGroup[] };
export type QuotaJob = { styleId: string; jobNo: string; buyer: string; styleNo: string; qty: number; merchandiser: string; ccd: string; month: string; how: string; accepted: boolean; group: string; lineId: string | null; reason: string | null; reasonBy: string | null };
export type SampleUse = { lineId: string; dev: number; other: number; colls: { coll: string; used: number }[]; waiting: number };
export type SampleItem = { id: string; sheet: string; buyer: string; styleNo: string; merchandiser: string; types: string[]; groups: string[]; coll: string; day: string; month: string; accepted: boolean; text: string; lineId: string | null; reason: string | null; reasonBy: string | null };
export type Level = 'none' | 'free' | 'near' | 'full' | 'over';

export const levelOf = (used: number, quota: number | null): Level => (quota === null ? 'none' : used > quota ? 'over' : quota === 0 ? 'none' : used === quota ? 'full' : used >= quota * 0.85 ? 'near' : 'free');
export const TONE: Record<Level, 'quiet' | 'done' | 'mid' | 'balance'> = { none: 'quiet', free: 'done', near: 'mid', full: 'mid', over: 'balance' };
export const usedPct = (used: number, quota: number | null) => (quota ? Math.round((used / quota) * 100) : null);
/** Orders and projection together: what the sub-brand will have when the promised orders come. */
export const expected = (c: { ordered: number; projected: number }) => c.ordered + c.projected;
export const leftOf = (used: number, quota: number | null) => (quota === null ? null : quota - used);

/** Pieces of a typed order in every month of its POs. */
export function orderMonths(pos: { ccd: string; qty: string | number }[]) {
  const by = new Map<string, number>(); for (const p of pos) { const q = Number(p.qty) || 0; if (p.ccd && q) by.set(p.ccd.slice(0, 7), (by.get(p.ccd.slice(0, 7)) || 0) + q); }
  return [...by].sort(([a], [b]) => a.localeCompare(b));
}
