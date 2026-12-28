/** The factory's own workbooks "Production & Productivity Sample Room & Line" (a sheet per month, a row per day) and "Monthly KPI Report" (target and results of the month). The web app reads the file. */
import type { KpiMonth, LineDay } from './room.rules';
const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim(), num = (v: unknown) => { const n = Number(txt(v).replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; }, MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const lineOf = (head: string) => (/line\s*a\)/i.test(head) ? 'SMS_A' : /line\s*b\)/i.test(head) ? 'SMS_B' : /ncl\)/i.test(head) ? 'NCL' : /\(sms\)/i.test(head) ? 'SMS' : /\(pp/i.test(head) ? 'ROOM' : '');
/** "March'26 " is 2026-03. */
const monthOf = (name: string) => { const m = name.trim().match(/^([a-z]{3})[a-z]*\W*(\d{2})\b/i), i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1; return i < 0 ? '' : `20${m![2]}-${String(i + 1).padStart(2, '0')}`; };
const dayNo = (v: unknown) => (v instanceof Date ? new Date(+v + 12 * 3600_000).getUTCDate() : Number(txt(v).match(/^(\d{1,2})[./-]\d{1,2}[./-]\d{2,4}$/)?.[1] || 0));
/** One sheet. Month and year come from its name, because a date in it may carry a wrong year; a day that stands twice is added up. */
export function productionRows(name: string, cells: unknown[][]): LineDay[] {
  const month = monthOf(name), top = cells.findIndex((r) => r?.some((c) => lineOf(txt(c)))); if (!month || top < 0) return [];
  const lines = cells[top].flatMap((c, at) => (lineOf(txt(c)) ? [{ line: lineOf(txt(c)), at }] : [])), last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate(), by = new Map<string, LineDay>();
  for (const r of cells.slice(top + 1)) {
    const d = dayNo(r?.[0]); if (d < 1 || d > last) continue; const day = `${month}-${String(d).padStart(2, '0')}`;
    for (const { line, at } of lines) { const pcs = Math.round(num(r[at])), hours = num(r[at + 2]), had = by.get(day + line) || { day, line, pcs: 0, manHours: 0 }; if (pcs) by.set(day + line, { ...had, pcs: had.pcs + pcs, manHours: had.manHours + (hours <= 24 ? num(r[at + 1]) * hours : 0) }); }
  }
  return [...by.values()];
}
/** The month and its target from one sheet of the KPI workbook. */
export function monthTarget(name: string, cells: unknown[][]): { month: string; pcs: number } | null {
  const is = (c: unknown) => /^monthly production target/i.test(txt(c)), month = monthOf(name), row = cells.find((r) => r?.some(is)), pcs = row?.slice(row.findIndex(is) + 1).map(num).find(Boolean) || 0;
  return month && pcs ? { month, pcs: Math.round(pcs) } : null;
}
const KPI_ROW = { made: /^monthly achieve production/i, days: /^working days/i, overtime: /^total over ?time/i, remake: /^sample remake \(pcs/i, rft: /^rft percentage/i, onTime: /^on time delivery style/i, late: /^delay delivery style/i };
/** The results of the month from the same sheet. Delivered = on time + delayed; the percentages of the sheet are not read, they are worked out again. */
export function monthKpi(name: string, cells: unknown[][]): { month: string; kpi: KpiMonth } | null {
  const month = monthOf(name), told: Record<string, number> = {}; if (!month || !monthTarget(name, cells)) return null;
  for (const [k, is] of Object.entries(KPI_ROW)) for (const r of cells) { const at = r?.findIndex((c) => is.test(txt(c))) ?? -1; if (at < 0) continue; const v = txt(r.slice(at + 1).find((c) => txt(c))).replace(/,/g, ''); if (v && Number(v) >= 0) told[k] = Number(v); break; }
  const { late, onTime, ...kpi } = told; return { month, kpi: { ...kpi, ...(late !== undefined && onTime !== undefined ? { onTime, delivered: onTime + late } : {}) } };
}
