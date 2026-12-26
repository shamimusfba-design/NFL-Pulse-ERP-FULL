import { label } from './labels';
import { FORMAT } from './format';
import XLSX from 'xlsx-js-style';
import { Col, isNumber, isOver, Kpi, Report, Row, totalOf, valueOf } from './report-center';

const at = (r: number, c: number) => XLSX.utils.encode_cell({ r, c }), LINE = { style: 'thin', color: { rgb: '9CA3AF' } }, BOX = { top: LINE, bottom: LINE, left: LINE, right: LINE };
const format = (c: Col) => `#,##0${c.dec ? `.${'0'.repeat(c.dec)}` : ''}${c.pct ? '"%"' : ''}`;
/** Every report leaves as the same sheet: company, report, period and filters, the main figures, then the table with its total. */
export function reportBook(o: { title: string; period: string; filters: string; report: Report; signs: string[] }) {
  const { report } = o, ws: Record<string, any> = {}, cols = report.columns, merges: any[] = [], last = Math.max(cols.length - 1, 5);
  const put = (r: number, c: number, v: unknown, s: any = {}, z?: string) => { ws[at(r, c)] = { ...(typeof v === 'number' ? { t: 'n', v } : { t: 's', v: String(v ?? '') }), ...(z ? { z } : {}), s: { font: { name: 'Arial', sz: 9, ...s.font }, alignment: { vertical: 'center', ...s.alignment }, ...(s.fill ? { fill: { fgColor: { rgb: s.fill } } } : {}), ...(s.box ? { border: BOX } : {}) } }; };
  const wide = (r: number, v: string, sz: number, bold = false) => { put(r, 0, v, { font: { sz, bold } }); merges.push({ s: { r, c: 0 }, e: { r, c: last } }); };
  wide(0, 'Northern Fashions Limited', 14, true); wide(1, o.title, 12, true); wide(2, `${o.period}${o.filters ? ` · ${o.filters}` : ''}`, 9);
  report.kpis.forEach((k: Kpi, i) => { put(4, i, `${label(k.label)}${k.unit ? ` (${k.unit})` : ''}`, { box: true, fill: 'F3F4F6', alignment: { wrapText: true, horizontal: 'center' } }); put(5, i, k.value === null ? '—' : k.value, { box: true, font: { bold: true, sz: 11 }, alignment: { horizontal: 'center' } }, `#,##0${k.dec ? `.${'0'.repeat(k.dec)}` : ''}`); });
  const H = 7, cell = (r: number, c: number, col: Col, v: unknown, row?: Row, fill?: string) => { const over = isOver(col, v as number, row), bold = !row; put(r, c, v === null || v === undefined || v === '' ? (col.type === 'ratio' ? '—' : '') : col.type === 'date' ? new Date(`${v}T00:00:00Z`).getTime() / 86400_000 + 25569 : typeof v === 'number' ? Number(v.toFixed(6)) : v, { box: true, fill, font: { bold, ...(over ? { color: { rgb: 'B91C1C' }, bold: true } : {}) }, alignment: { horizontal: isNumber(col) ? 'right' : 'left' } }, col.type === 'date' ? FORMAT.date.toLowerCase() : isNumber(col) ? format(col) : undefined); };
  cols.forEach((c, i) => put(H, i, label(c.header), { box: true, fill: 'DBEAFE', font: { bold: true }, alignment: { horizontal: 'center', wrapText: true, textRotation: c.narrow ? 90 : 0 } }));
  report.rows.forEach((row: Row, r) => cols.forEach((c, i) => cell(H + 1 + r, i, c, valueOf(c, row), row)));
  let end = H + report.rows.length;
  if (report.total && report.rows.length) { end++; cols.forEach((c, i) => (i ? cell(end, i, c, totalOf(c, report.rows), undefined, 'F3F4F6') : put(end, 0, 'Total', { box: true, fill: 'F3F4F6', font: { bold: true } }))); }
  const S = end + 4; o.signs.forEach((n, i) => { const c = Math.min(last, Math.round((i * last) / Math.max(1, o.signs.length - 1))); put(S, c, n, { alignment: { horizontal: 'center' }, font: { bold: true } }); ws[at(S, c)].s.border = { top: LINE }; });
  ws['!ref'] = `A1:${at(S, last)}`; ws['!merges'] = merges;
  ws['!cols'] = Array.from({ length: last + 1 }, (_, i) => ({ wch: cols[i] ? (cols[i].narrow ? 6 : Math.max(9, Math.round((cols[i].width || 100) / 8))) : 12 }));
  ws['!rows'] = []; ws['!rows'][0] = { hpt: 20 }; ws['!rows'][4] = { hpt: 26 }; ws['!rows'][H] = { hpt: cols.some((c) => c.narrow) ? 96 : 30 };
  ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 }; ws['!autofilter'] = { ref: `${at(H, 0)}:${at(H + report.rows.length, cols.length - 1)}` };
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, ws, o.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)); return book;
}
export const saveReport = (o: Parameters<typeof reportBook>[0] & { file: string }) => XLSX.writeFile(reportBook(o), `${o.file}.xlsx`);
