/** Date and week format and the own names of labels. apps/web/lib/format.ts writes them, a test compares the names. */
export const DATE_FORMATS = ['DD-MMM-YY', 'DD-MMM-YYYY', 'DD MMM YYYY', 'DD.MM.YY', 'DD/MM/YYYY', 'YYYY-MM-DD'];
export const WEEK_FORMATS = ['W1', 'W01', 'Week 1', '1W'];
export type Words = { formats: { date: string; week: string }; labels: Record<string, string> };
export const cleanWords = (v: any): Words => ({
  formats: { date: DATE_FORMATS.includes(v?.formats?.date) ? v.formats.date : DATE_FORMATS[0], week: WEEK_FORMATS.includes(v?.formats?.week) ? v.formats.week : WEEK_FORMATS[0] },
  labels: Object.fromEntries(Object.entries(v?.labels && typeof v.labels === 'object' ? v.labels : {}).flatMap(([k, x]) => (typeof x === 'string' && x.trim() && x.trim() !== k ? [[k, x.trim()]] : []))) as Record<string, string>,
});
/** What is wrong with the names that somebody typed, or null. */
export function wordsProblem(v: any): string | null {
  if (v?.formats && (!DATE_FORMATS.includes(v.formats.date) || !WEEK_FORMATS.includes(v.formats.week))) return 'Unknown format';
  const l = Object.entries(v?.labels || {}); if (l.length > 1000) return 'At most 1,000 own names';
  const bad = l.find(([k, x]) => !k || k.length > 120 || typeof x !== 'string' || x.trim().length > 60); return bad ? `The name for "${bad[0].slice(0, 60)}" may have at most 60 letters` : null;
}
/** A date in a message of the server: 26-Dec-26 */
export const dayText = (d: string) => { const [y, m, x] = d.slice(0, 10).split('-'); return `${x}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}-${y.slice(2)}`; };
