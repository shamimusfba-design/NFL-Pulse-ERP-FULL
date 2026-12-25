import XLSX from 'xlsx-js-style';
import { autoBundle, COMPANY, figures, Head, Sheet } from './bulletin';
import { fmtDate } from './format';

type Cell = string | number | { f: string; z?: string; v?: number } | null;
const at = (r: number, c: number) => XLSX.utils.encode_cell({ r, c });
/** The bulletin as the factory's Excel form, in its columns A to K and with its formulas, so that it can be worked on there as before. */
export function bulletinBook(head: Head, sheet: Sheet, changeover: number | null) {
  const g = figures(sheet, Number(head.efficiency) || 0), ws: any = {}, merges: any[] = [], line = { style: 'thin', color: { rgb: '000000' } }, rows: { hpt: number }[] = [];
  const put = (r: number, c: number, v: Cell, o: { left?: boolean; right?: boolean; bold?: boolean; box?: boolean; z?: string; size?: number; wrap?: boolean; color?: string } = {}) => {
    const cell: any = v === null || v === '' ? { t: 's', v: '' } : typeof v === 'object' ? { t: 'n', f: v.f, v: v.v ?? 0 } : typeof v === 'number' ? { t: 'n', v } : { t: 's', v };
    const z = o.z || (typeof v === 'object' && v?.z); if (z) cell.z = z;
    cell.s = { font: { name: 'Arial', sz: o.size || 9, bold: !!o.bold, ...(o.color ? { color: { rgb: o.color } } : {}) }, alignment: { horizontal: o.left ? 'left' : o.right ? 'right' : 'center', vertical: 'center', wrapText: !!o.wrap }, ...(o.box ? { border: { top: line, bottom: line, left: line, right: line } } : {}) };
    ws[at(r, c)] = cell;
  };
  const merge = (r: number, a: number, b: number, box = false) => { merges.push({ s: { r, c: a }, e: { r, c: b } }); if (box) for (let c = a + 1; c <= b; c++) put(r, c, null, { box }); };
  const text = (v: string) => (/^[=+\-@]/.test(v) ? ` ${v}` : v), two = '0.00', R = (r: number) => r + 1;
  put(0, 0, COMPANY(head.line), { size: 14 }); merge(0, 0, 10); put(1, 0, 'Operation Bulletin / IE Bulletin', { size: 12, color: '006100' }); merge(1, 0, 10); put(2, 8, `Change Over Time = ${changeover ?? ''} Min`, { right: true, color: '006100' }); merge(2, 8, 10);
  const table = sheet.table.filter((l) => l.operation.trim()), manual = sheet.manual.filter((l) => l.operation.trim()), T0 = 11, bundleRow = T0 + table.length, totalRow = bundleRow + 1, sumRow = totalRow + 1, M0 = sumRow + g.summary.length + 3, manualTotal = M0 + manual.length, P = manualTotal + 3;
  const left: [string, Cell][] = [['Buyer', `: ${head.buyer}`], ['Job & Style No', `: ${head.jobNo} & ${head.styleNo}`], ['Garment Description', `: ${head.garment}`], ['Fabric Description', `: ${head.fabric}`], ['Order Quantity (Pcs )', `: ${head.orderQty ?? ''}`]];
  const right: [string, Cell, string?][] = [['Line no', head.line], ['Total SMV', { f: `D${R(totalRow)}+D${R(manualTotal)}`, v: g.smv }, two], ['Total Manpower', { f: `I${R(totalRow)}+G${R(manualTotal)}`, v: g.people }], ['Target Efficiency', (Number(head.efficiency) || 0) / 100, '0%'], ['Hourly Target (Pcs)', { f: `I6*60/I5*I7`, v: g.perHour }, '0'], ['Date', fmtDate(head.date).replace(/\./g, '-').replace(/-(\d\d)$/, '-20$1')]];
  left.forEach(([k, v], i) => { put(3 + i, 0, k, { left: true }); put(3 + i, 2, v, { left: true }); }); right.forEach(([k, v, z], i) => { put(3 + i, 5, k, { left: true }); put(3 + i, 7, ':'); put(3 + i, 8, v, { left: true, z }); });
  const heads = (r: number, l: string[]) => { l.forEach((h, c) => put(r, c, h, { box: true, wrap: true })); merge(r, 1, 2, true); rows[r] = { hpt: 25 }; };
  const code = (r: number, c: number, v: string) => { const n = /^\d+\.\d+$/.test(v); put(r, c, n ? Number(v) : text(v), { box: true, z: n ? `0.${'0'.repeat(v.split('.')[1].length)}` : undefined }); };
  heads(10, ['SL No', 'Process Description', '', 'SMV', 'Type Of M/C', 'No. Of M/C', 'Target Pcs P/Hr.', '', 'No of Operator', 'SMV Ref. Code', 'Remarks']); merge(10, 6, 7, true);
  const counted = table.filter((l) => !/^h ?\/? ?w$/i.test(l.machineType.trim())), noPitch = table.map((l, i) => ({ l, i })).filter(({ l }) => g.needed.get(l.id) === undefined || /^ir/i.test(l.machineType.trim()));
  table.forEach((l, i) => {
    const r = T0 + i, need = g.needed.get(l.id), smv = Number(l.smv) || 0; put(r, 0, i + 1, { box: true }); put(r, 1, text(l.operation), { left: true, box: true }); merge(r, 1, 2, true); put(r, 3, smv || null, { box: true, z: two }); put(r, 4, l.machineType, { box: true });
    put(r, 5, need ? { f: `D${R(r)}/$B$${R(P + 1)}`, v: need } : null, { box: true, z: two }); put(r, 6, smv ? { f: `60/D${R(r)}`, v: 60 / smv } : null, { box: true, z: '0' }); merge(r, 6, 7, true); put(r, 8, Number(l.manpower) || null, { box: true }); code(r, 9, l.code); put(r, 10, text(l.note), { left: true, box: true });
  });
  const box = (r: number, l: Cell[], z: (string | undefined)[] = []) => l.forEach((v, c) => put(r, c, v, { box: true, z: z[c], left: c === 1 }));
  const own = Number(sheet.bundle) > 0; box(bundleRow, ['*', 'Bundle Handing Time', null, own ? Number(sheet.bundle) : { f: `0.04*${counted.length}`, v: autoBundle(sheet.table) }, null, { f: `SUM(F${R(T0)}:F${R(bundleRow - 1)})`, v: g.calculated }, null, null, null, null, null], [, , , two, , two]); merges.push({ s: { r: bundleRow, c: 1 }, e: { r: bundleRow, c: 2 } }, { s: { r: bundleRow, c: 6 }, e: { r: bundleRow, c: 7 } });
  box(totalRow, ['Total', null, null, { f: `SUM(D${R(T0)}:D${R(bundleRow)})`, v: g.tableSmv }, null, { f: `SUM(F${R(sumRow)}:F${R(sumRow + g.summary.length - 1)})`, v: g.machineQty }, null, null, { f: `SUM(I${R(T0)}:I${R(bundleRow - 1)})`, v: g.operators }, null, null], [, , , two]); merges.push({ s: { r: totalRow, c: 0 }, e: { r: totalRow, c: 2 } }, { s: { r: totalRow, c: 6 }, e: { r: totalRow, c: 7 } });
  const range = (c: string) => `$${c}$${R(T0)}:$${c}$${R(bundleRow - 1)}`;
  g.summary.forEach((m, i) => { const r = sumRow + i; put(r, 3, m.type, { box: true, left: true }); put(r, 4, null, { box: true }); put(r, 5, m.qty % 1 ? m.qty : { f: `SUMIF(${range('E')},D${R(r)},${range('I')})`, v: m.qty }, { box: true }); });
  const fr = sumRow + g.summary.length; put(fr, 3, 'Folder', { box: true, left: true }); put(fr, 4, g.folders.size, { box: true }); put(fr, 5, g.folders.qty, { box: true });
  put(sumRow, 6, 'Balancing Loss', { box: true }); merge(sumRow, 6, 9, true); ['Operator', null, 'Helper', 'Total'].forEach((v, i) => put(sumRow + 1, 6 + i, v, { box: true })); merges.push({ s: { r: sumRow + 1, c: 6 }, e: { r: sumRow + 1, c: 7 } }, { s: { r: sumRow + 2, c: 6 }, e: { r: sumRow + 2, c: 7 } });
  const F = R(totalRow), C = R(bundleRow), H = R(manualTotal), loss = (f: string, v: number | null) => ({ f: `IFERROR(${f},0)`, v: v ?? 0 }); put(sumRow + 2, 6, loss(`F${F}/F${C}-1`, g.loss.operator), { box: true, z: '0%' }); put(sumRow + 2, 7, null, { box: true }); put(sumRow + 2, 8, loss(`G${H}/E${H}-1`, g.loss.helper), { box: true, z: '0%' }); put(sumRow + 2, 9, loss(`(G${H}+F${F})/(E${H}+F${C})-1`, g.loss.total), { box: true, z: '0%' });
  heads(M0 - 1, ['SL.', 'Process Description ( Manual )', '', 'SMV', 'Required  H/W', 'Target (Pcs) P/Hr.', 'Total H/W', '', 'SMV Ref. Code', 'REMARKS', '']); merge(M0 - 1, 6, 7, true); merge(M0 - 1, 9, 10, true);
  manual.forEach((l, i) => { const r = M0 + i, smv = Number(l.smv) || 0; put(r, 0, i + 1, { box: true }); put(r, 1, text(l.operation), { left: true, box: true }); merge(r, 1, 2, true); put(r, 3, smv || null, { box: true, z: two }); put(r, 4, smv ? { f: `D${R(r)}/$B$${R(P + 1)}`, v: g.hand.get(l.id) || 0 } : null, { box: true, z: two }); put(r, 5, smv ? { f: `60/D${R(r)}`, v: 60 / smv } : null, { box: true, z: '0' }); put(r, 6, Number(l.manpower) || null, { box: true }); merge(r, 6, 7, true); code(r, 8, l.code); put(r, 9, text(l.note), { left: true, box: true }); merge(r, 9, 10, true); });
  const sum = (c: string, v: number) => (manual.length ? { f: `SUM(${c}${R(M0)}:${c}${R(manualTotal - 1)})`, v } : 0); box(manualTotal, ['Total', null, null, sum('D', g.manualSmv), sum('E', g.required), null, sum('G', g.helpers), null, null, null, null], [, , , two, two]); merges.push({ s: { r: manualTotal, c: 0 }, e: { r: manualTotal, c: 2 } }, { s: { r: manualTotal, c: 6 }, e: { r: manualTotal, c: 7 } }, { s: { r: manualTotal, c: 9 }, e: { r: manualTotal, c: 10 } });
  // P.TIME: total less bundle and everything that is not sewing, over the processes up to the quality check.
  const minus = [bundleRow, ...noPitch.map(({ i }) => T0 + i)].map((r) => `-D${R(r)}`).join('');
  ([['UCL', { f: `B${R(P + 1)}/0.85`, v: g.ucl }], ['P.TIME', { f: `(D${F}${minus})/${counted.length || 1}`, v: g.pitch }], ['LCL', { f: `2*B${R(P + 1)}-B${R(P)}`, v: g.lcl }]] as [string, Cell][]).forEach(([k, v], i) => { put(P + i, 0, k, { box: true, left: true }); put(P + i, 1, v, { box: true, z: two }); });
  put(P + 4, 0, 'Prepared  By', { left: true }); put(P + 5, 0, head.preparedBy, { left: true }); ([[0, 'Section IE'], [2, 'Technical Dept'], [5, 'Checked By'], [9, 'Authorized By']] as [number, string][]).forEach(([c, v]) => put(P + 6, c, v, { left: true }));
  ws['!ref'] = `A1:K${R(P + 6)}`; ws['!merges'] = merges; ws['!rows'] = rows; ws['!cols'] = [6, 9, 19, 7, 8, 8, 7, 2, 8, 9, 13].map((wch) => ({ wch })); ws['!margins'] = { left: 0.3, right: 0.2, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'IE BULLETIN'); return wb;
}
export function writeBulletin(head: Head, sheet: Sheet, changeover: number | null) {
  XLSX.writeFile(bulletinBook(head, sheet, changeover), `Job & Style # ${head.jobNo} & ${head.styleNo} ${head.garment} - ${figures(sheet, 0).smv.toFixed(2)}.xlsx`.replace(/[\\/:*?"<>|]+/g, '-'));
}
