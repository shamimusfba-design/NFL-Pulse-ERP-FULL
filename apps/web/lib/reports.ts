/** Filters of the lead time report. */
export type Who = { factory?: string | null; buyer: string; merchandiser: string | null };
export type Cut = { factory: string; buyer: string; mr: string; q: string };
export const NO_CUT: Cut = { factory: '', buyer: '', mr: '', q: '' };
export const isCut = (c: Cut) => !!(c.factory || c.buyer || c.mr || c.q);
export function cutRows<T extends Who>(rows: T[], c: Cut, skip?: keyof Cut): T[] {
  const words = skip === 'q' ? [] : c.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (!c.factory || r.factory === c.factory) && (skip === 'buyer' || !c.buyer || r.buyer === c.buyer) && (skip === 'mr' || !c.mr || r.merchandiser === c.mr) && (!words.length || (() => { const x = r as any, t = `${x.jobNo || ''} ${x.styleNo || ''} ${r.buyer} ${r.merchandiser || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })()));
}
export const picks = <T extends Who>(rows: T[], c: Cut, key: 'buyer' | 'mr') => [...new Set([...cutRows(rows, c, key).map((r) => (key === 'buyer' ? r.buyer : r.merchandiser || '')), c[key]])].filter(Boolean).sort((a, b) => a.localeCompare(b));
