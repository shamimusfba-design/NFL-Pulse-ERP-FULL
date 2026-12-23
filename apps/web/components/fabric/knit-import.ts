import { cellDay } from './yarn-import';
/** Reads the "Machine wise Knitting Program" workbook (sheet "Summary" and the latest month sheet) or the blank sheet of this screen. */
const T = (v: unknown) => String(v ?? '').trim();
const code = (v: unknown) => T(v).replace(/\.0$/, '');
const num = (v: unknown) => Math.round((Number(String(v ?? '').replace(/,/g, '')) || 0) * 100) / 100;
export type KnitMachineRow = { id: string; dia: string; capKgDay: number };
export type KnitProgramRow = { mc: string; buyer: string; job: string; fabric: string; colour: string; order: number; prod: number; ta?: string; count?: string; brand?: string; lot?: string; gsm?: string; fwid?: string; sl?: string; prog?: string; progRcv?: string; pos?: string; remark?: string; ship?: string };
const MC = (v: unknown) => (typeof v === 'number' ? `M-${String(Math.trunc(v)).padStart(2, '0')}` : T(v));
const inches = (d: string) => (d.match(/\d+/g) || []).slice(0, 2).join('-');

/** Machines that are in the program but not in the machine list get the average kg per day of the same diameter; they are returned in `assumed`. */
function addMissing(machines: KnitMachineRow[], rows: (KnitProgramRow & { dia: string })[]) {
  const known = new Set(machines.map((m) => m.id)), assumed: string[] = [];
  const avg = (x: KnitMachineRow[]) => Math.round(x.reduce((s, m) => s + m.capKgDay, 0) / x.length);
  for (const p of rows) {
    if (known.has(p.mc)) continue;
    if (!machines.length) throw new Error('The file has no machine with kg per day');
    const like = machines.filter((m) => inches(m.dia) === inches(p.dia));
    machines.push({ id: p.mc, dia: p.dia.replace(/''/g, '"'), capKgDay: avg(like.length ? like : machines) }); known.add(p.mc); assumed.push(p.mc);
  }
  return assumed;
}
export function fromFactoryBook(summary: unknown[][], month: unknown[][]) {
  const machines = summary.slice(2).filter((r) => typeof r[1] === 'number' && num(r[25]) > 0).map((r) => ({ id: MC(r[1]), dia: T(r[0]), capKgDay: num(r[25]) }));
  const rows = month.slice(2).filter((r) => typeof r[2] === 'number' && T(r[4]) && T(r[5])).map((r) => ({
    mc: MC(r[2]), dia: T(r[3]), buyer: T(r[4]), job: code(r[5]), ta: cellDay(r[6]), count: T(r[7]), brand: T(r[8]), lot: code(r[9]), fabric: T(r[10]) || '-', gsm: code(r[11]), fwid: code(r[12]), sl: T(r[13]), colour: T(r[14]),
    order: num(r[15]), prod: num(r[17]), prog: code(r[19]), progRcv: cellDay(r[20]), pos: code(r[21]).toUpperCase(), remark: T(r[22]), ship: cellDay(r[23]),
  })).filter((r) => !['CLOSED', 'STOP'].includes(r.pos) && r.order - r.prod > 0);
  const assumed = addMissing(machines, rows);
  return { machines, program: rows.map(({ dia, ...r }) => r as KnitProgramRow), assumed };
}
const HEAD = ['Machine', 'Buyer', 'Job No', 'Fabric', 'Colour', 'Order (kg)', 'Knitted (kg)', 'Position', 'Yarn count', 'Yarn brand', 'Yarn lot', 'GSM', 'Finish width', 'Stitch length', 'Program no', 'T&A close', 'Shipment', 'Remarks'];
export function fromBlankBook(machineRows: unknown[][], programRows: unknown[][]) {
  const machines = machineRows.slice(1).filter((r) => T(r[0])).map((r, i) => { if (!(num(r[2]) > 0)) throw new Error(`Machines row ${i + 2}: kg per day is empty`); return { id: MC(r[0]), dia: T(r[1]), capKgDay: num(r[2]) }; });
  const program = programRows.slice(1).filter((r) => r.some((c) => T(c))).map((r, i) => {
    for (const [c, name] of [[0, 'Machine'], [1, 'Buyer'], [2, 'Job No'], [3, 'Fabric'], [5, 'Order (kg)']] as [number, string][]) if (!T(r[c])) throw new Error(`Program row ${i + 2}: ${name} is empty`);
    return { mc: MC(r[0]), buyer: T(r[1]), job: code(r[2]), fabric: T(r[3]), colour: T(r[4]), order: num(r[5]), prod: num(r[6]), pos: code(r[7]).toUpperCase() || String(i + 1), count: T(r[8]), brand: T(r[9]), lot: code(r[10]), gsm: code(r[11]), fwid: code(r[12]), sl: T(r[13]), prog: code(r[14]), ta: cellDay(r[15]), ship: cellDay(r[16]), remark: T(r[17]) } as KnitProgramRow;
  });
  return { machines, program, assumed: [] as string[] };
}
export async function readKnitBook(file: File) {
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const get = (n?: string) => (n ? (XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true }) as unknown[][]) : null);
  const named = (n: string) => get(book.SheetNames.find((s) => s.trim().toLowerCase() === n));
  const program = named('program');
  const out = program ? fromBlankBook(named('machines') || [], program) : (() => {
    const summary = named('summary'), month = get(book.SheetNames.filter((s) => /^[A-Z][a-z]{2}-\d{2}$/.test(s)).pop());
    if (!summary || !month) throw new Error('The file needs a "Program" sheet, or the "Summary" and month sheets of the knitting program');
    return fromFactoryBook(summary, month);
  })();
  if (!out.program.length && !out.machines.length) throw new Error('The file has no open program lines');
  return out;
}
export async function knitTemplate() {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Machine', 'Dia x gauge', 'Kg per day']]), 'Machines');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([HEAD]), 'Program');
  XLSX.writeFile(book, 'knitting-program.xlsx');
}
