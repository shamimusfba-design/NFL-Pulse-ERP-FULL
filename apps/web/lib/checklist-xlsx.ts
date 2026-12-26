import XLSX from 'xlsx-js-style';
import { type BomHead, type BomLine, CHECKS, type Garments, garmentsFor, requiredOf, usedLines } from './checklist';

const LINE = { style: 'thin', color: { rgb: '000000' } }, BOX = { top: LINE, bottom: LINE, left: LINE, right: LINE };
/** 23.12.26, as the merchandisers write it. */
const dots = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.').replace(/20(\d\d)$/, '$1') : '');
const COLUMNS: [string, number][] = [['S. No', 6], ['Job No.', 14], ['Acc. Name', 28], ['Colour', 22], ['Measurement', 14], ['Order Qty (Pcs)', 11], ['Per Pc', 8], ['Extra %', 8], ['Required Qty', 12], ['Unit', 8], ['Import Item', 9], ['Supplier Name', 20], ['Booking Date', 12], ['Receive Qty', 10], ['Balance Qty', 10], ['Remarks', 24]];
/** The checklist as the factory's own Excel sheet. The Trims Store reads it with Import Excel (trims-checklist.ts). */
export function checklistBook(h: BomHead, lines: BomLine[], g: Garments) {
  const ws: Record<string, any> = {}, last = COLUMNS.length - 1, merges: any[] = [];
  const put = (r: number, c: number, v: string | number, s: any = {}) => { ws[XLSX.utils.encode_cell({ r, c })] = { t: typeof v === 'number' ? 'n' : 's', v, s: { font: { name: 'Arial', sz: 9, ...s.font }, alignment: { vertical: 'center', wrapText: true, ...s.alignment }, ...(s.box ? { border: BOX } : {}), ...(s.fill ? { fill: { patternType: 'solid', fgColor: { rgb: s.fill } } } : {}) } }; };
  const wide = (r: number, v: string, sz: number) => { put(r, 0, v, { font: { sz, bold: true }, alignment: { horizontal: 'center' } }); merges.push({ s: { r, c: 0 }, e: { r, c: last } }); };
  wide(0, 'NORTHERN FASHIONS LTD.', 14); wide(1, 'Accessories & Others Check List', 12);
  const facts: [string, string][] = [['Buyer', h.buyer], ['Style #', h.style], ['Style Name', h.styleName], ['Garment Desc', h.garment], ['P.O. No', h.po], ['Fabric Desc', h.fabric], ['Print/Emb', h.print], ['Order Qty', `${g.qty} Pcs`], ['Ship Date', h.ship], ['Merchandiser', h.merchandiser]];
  facts.forEach(([k, v], i) => { put(2 + i, 0, k, { font: { bold: true } }); put(2 + i, 1, ':'); put(2 + i, 2, v, { alignment: { wrapText: false } }); });
  put(9, 9, `UPDATE: ${dots(h.updated)}`, { font: { bold: true }, alignment: { wrapText: false } });
  const top = 2 + facts.length, rows = usedLines(lines);
  COLUMNS.forEach(([name], c) => put(top, c, name, { box: true, fill: 'DBEAFE', font: { bold: true }, alignment: { horizontal: 'center' } }));
  rows.forEach((l, i) => {
    const each = Number(l.perPc) || 0, need = requiredOf(l, g);
    const cells = [i + 1, i ? '' : h.job, l.name, l.colour, l.size, each ? garmentsFor(l, g) : '', each || '', each ? Number(l.wastePct) || 0 : '', need || '', l.unit, l.imported ? 'Yes' : '', l.supplier, dots(l.orderedAt), '', '', l.spec];
    cells.forEach((v, c) => put(top + 1 + i, c, v, { box: true, alignment: { horizontal: [2, 3, 11, 15].includes(c) ? 'left' : 'center' } }));
  });
  let r = top + rows.length + 2;
  for (const name of CHECKS) { put(r, 0, `${name}:`, { alignment: { wrapText: false } }); r++; }
  r += 2; for (const [c, name] of [[0, 'Prepared By'], [5, 'Checked By'], [11, 'Production Manager']] as [number, string][]) put(r, c, name, { font: { bold: true }, alignment: { wrapText: false } });
  put(r + 1, 0, h.merchandiser, { alignment: { wrapText: false } });
  ws['!ref'] = `A1:${XLSX.utils.encode_cell({ r: r + 1, c: last })}`; ws['!merges'] = merges; ws['!cols'] = COLUMNS.map(([, wch]) => ({ wch }));
  ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, ws, (h.job || 'Checklist').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)); return book;
}
export const saveChecklist = (h: BomHead, lines: BomLine[], g: Garments) => XLSX.writeFile(checklistBook(h, lines, g), `Checklist ${h.job.replace(/[\\/?*[\]:]/g, ' ')}.xlsx`);
