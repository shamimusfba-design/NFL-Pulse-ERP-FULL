/** Figures of the reports, worked out again for the chosen buyer and merchandiser. Percentages: the pieces are added first, then divided. */
export type Who = { buyer: string; merchandiser: string | null };
export type Cut = { buyer: string; mr: string; q: string };
export const NO_CUT: Cut = { buyer: '', mr: '', q: '' };
export const isCut = (c: Cut) => !!(c.buyer || c.mr || c.q);
export function cutRows<T extends Who>(rows: T[], c: Cut, skip?: keyof Cut): T[] {
  const words = skip === 'q' ? [] : c.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (skip === 'buyer' || !c.buyer || r.buyer === c.buyer) && (skip === 'mr' || !c.mr || r.merchandiser === c.mr) && (!words.length || (() => { const x = r as any, t = `${x.jobNo || ''} ${x.styleNo || ''} ${r.buyer} ${r.merchandiser || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })()));
}
export const picks = <T extends Who>(rows: T[], c: Cut, key: 'buyer' | 'mr') => [...new Set([...cutRows(rows, c, key).map((r) => (key === 'buyer' ? r.buyer : r.merchandiser || '')), c[key]])].filter(Boolean).sort((a, b) => a.localeCompare(b));

export type QualityRow = Who & { id: string; jobNo: string; styleNo: string; checked: number; defects: number; audits: number; failed: number; audited: number; auditDefective: number; reject: number; last: string | null; defectList: { name: string; qty: number }[]; days: { date: string; checked: number; defects: number }[] };
export const rate = (part: number, all: number) => (all ? (part / all) * 100 : null);
const add = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export function qualitySum(rows: QualityRow[]) {
  const days = new Map<string, [number, number]>(), defects = new Map<string, number>();
  for (const r of rows) {
    for (const d of r.days) { const x = days.get(d.date) || [0, 0]; days.set(d.date, [x[0] + d.checked, x[1] + d.defects]); }
    for (const d of r.defectList) defects.set(d.name, (defects.get(d.name) || 0) + d.qty);
  }
  return {
    dhu: rate(add(rows, (r) => r.defects), add(rows, (r) => r.checked)), oql: rate(add(rows, (r) => r.auditDefective), add(rows, (r) => r.audited)),
    days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([date, [c, d]]) => ({ date, dhu: rate(d, c) })), defects: [...defects].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 10),
  };
}
/** One row per day and buyer, whoever the merchandisers are. */
export function byDayBuyer<T extends Who & { date: string } & Record<string, any>>(rows: T[], keys: string[]): Record<string, any>[] {
  const m = new Map<string, Record<string, any>>();
  for (const r of rows) { const id = `${r.date}|${r.buyer}`, x = m.get(id) || { id, date: r.date, buyer: r.buyer, ...Object.fromEntries(keys.map((k) => [k, 0])) }; for (const k of keys) x[k] += r[k] || 0; m.set(id, x); }
  return [...m.values()];
}
