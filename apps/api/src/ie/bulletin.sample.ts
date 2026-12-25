import * as XLSX from 'xlsx';

/** Invented workbooks in the layout of the factory's operation bulletin and SMV data bank, for the tests and the demo. */
export type SampleProcess = [name: string, smv: number, machine: string, people: number, code: string, note?: string];
export type SampleBulletin = { name: string; job: string; style: string; processes: SampleProcess[]; manual: [name: string, smv: number, people: number, code: string][]; total?: number; date?: string; /** number of the chart garment, only in a model bulletin */ garment?: number };
const book = (sheets: [string, unknown[][], [string, string][]?][]) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows, shown] of sheets) { const ws = XLSX.utils.aoa_to_sheet(rows); for (const [cell, w] of shown || []) ws[cell] = { t: 'n', v: Number(w), z: `0.${'0'.repeat(w.split('.')[1]?.length || 1)}`, w }; XLSX.utils.book_append_sheet(wb, ws, name); }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};
export function bulletinBook(sheets: SampleBulletin[]) {
  return book(sheets.map((s) => {
    const bundle = Math.round(s.processes.length * 0.04 * 1000) / 1000, total = s.total ?? [...s.processes, ...s.manual].reduce((a, p) => a + p[1], bundle), people = s.processes.reduce((a, p) => a + p[3], 0) + s.manual.reduce((a, p) => a + p[2], 0), codes: [string, string][] = [];
    const rows: unknown[][] = [['OPERATION BULLETIN'], [], ['Change Over Time - 100 Mint'], ['Buyer', s.garment ?? '', ': TEST BUYER', '', '', 'Line no', '', ': T1'], ['Job & Style No', '', `: ${s.job} & ${s.style}`, '', '', 'Total SMV', '', ':', total], ['Garment Description', '', ': Test tee', '', '', 'Total Manpower', '', ':', people], ['Fabric Description', '', ': S/J 160', '', '', 'Target Efficiency', '', ':', 0.8], ['Order Quantity (Pcs )', '', ': 1,200', '', '', 'Date', '', ':', s.date || '05-03-2025'], [],
      ['SL No', 'Process Description', '', 'SMV', 'Type Of M/C', 'No. Of M/C', 'Target Pcs/Hr', '', 'No of Operator', 'SMV Ref. Code', 'Remarks']];
    const code = (c: string) => { if (/^\d+\.\d+$/.test(c)) codes.push([XLSX.utils.encode_cell({ r: rows.length, c: 9 }), c]); return /^\d+\.\d+$/.test(c) ? Number(c) : c; };
    s.processes.forEach(([name, smv, machine, n, c, note], i) => rows.push([i + 1, name, '', smv, machine, '', 60 / smv, '', n || '', code(c), note || '']));
    rows.push(['', 'Bundle Handing Time', '', bundle, '.'], ['Total', '', '', total, '', '', '', '', people], [], ['', 'SND', '', '', '', 9], [], ['SL No', 'Process Description ( Manual )', '', 'SMV', '', '', 'Total H/W', '', 'SMV Ref. Code', 'Remarks']);
    s.manual.forEach(([name, smv, n, c], i) => { if (/^\d+\.\d+$/.test(c)) codes.push([XLSX.utils.encode_cell({ r: rows.length, c: 8 }), c]); rows.push([i + 1, name, '', smv, '', '', n, '', Number(c) || c]); });
    rows.push(['Total', '', '', 0]);
    return [s.name, rows, codes];
  }));
}
export function smvBankBook(rows: [code: string, operation: string, machine: string, smv: number][], hand: [code: string, operation: string, smv: number][] = []) {
  const sheet = (title: string, group: string, lines: [string, string, string, number][]): [unknown[][], [string, string][]] => [[[title], ['SL', 'Code No', 'Operation', 'Machine Type', 'Fabric Type', 'Stitch Length', 'Actual SMV', 'Remarks'], [1, '', group], ...lines.map(([c, op, m, smv]) => ['', Number(c), op, m, 'S/J 160', '12 Cm', smv, ''])], lines.map(([c], i) => [`B${i + 4}`, c])];
  const [a, ac] = sheet('SMV DATA BANK', 'SHOULDER OPERATION', rows), [b, bc] = sheet('SMV DATA BANK MANUAL', 'THREAD CUT', hand.map(([c, op, smv]) => [c, op, 'MANUAL', smv]));
  return book([['Process(Op)', a, ac], ['Hand Worker', b, bc]]);
}
/** Two price blocks as in the factory's file: the proposed one, then the old one. */
export function cmChartBook(rows: [garment: string, smv: number, child: number, childBulk: number, adult: number, adultBulk: number][], title = 'Date: 30.11.26') {
  return book([['Proposed CM', [['TEST GARMENTS LTD'], ['Style Wise Garment SMV & CM'], ['', '', 'CPM = 1.00Tk', '', '', title, '', 'OLD CM'], ['SL \r\nNO.', 'Garment Description or Styling ', '\r\nSMV', 'Children Wear', 'If per Style Order Quantity is ≥12000', 'Men &\r\nWomen\r\nWear', 'If per Style Order Quantity is ≥12000', 'Men &\r\nWomen\r\nWear', 'Children Wear'], [], ['', '', '', 'CM', '', 'CM', '', 'CM', 'CM'], ...rows.map((r, i) => [i + 1, ...r, 99, 98]), ['Note:'], ['A: For LS add $ 0.40/Dz'], ['B: For Cut & Sew add $ 1.00 to $2.00/Dz  depending on complication'], ['E. For Garment Dye or Garment wash $ 1.00/Dz extra']]]]);
}
/** Cutting, sewing and packing minutes by garment for men, women and children, with a hidden older chart in front. */
export function cutPackBook(rows: [garment: string, cutting: number, sewing: number, packing: number][]) {
  const part = (wear: string) => [`${wear} Wear Update SMV-Cutting`, 'Sewing & Finishing  SMV', 'Packing', `${wear} Wear Update SMV-TTL`], wb = XLSX.read(cmChartBook([['Old garment', 1, 1, 1, 1, 1]]), { type: 'buffer' });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['TEST GARMENTS LTD'], ['Date: 08.12.2026'], ['SL NO.', 'Garment Description or Styling', ...part('Men'), ...part('Women '), ...part('Children')], ...rows.map(([g, c, s, p], i) => [i + 1, g, c, s, p, c + s + p, '', '', '', '', c / 2, s, p, c / 2 + s + p])]), 'Revised SMV');
  wb.Workbook = { Sheets: [{ name: 'Proposed CM', Hidden: 1 }, { name: 'Revised SMV', Hidden: 0 }] }; return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
