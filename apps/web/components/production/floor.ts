import { publishedDay } from '../../lib/tv';

/** Shared definitions of the floor production screens. The rules themselves live in the API (apps/api/src/production). */
export type Process = 'CUT' | 'PRINT_SEND' | 'PRINT_RECEIVE' | 'EMB_SEND' | 'EMB_RECEIVE' | 'INPUT' | 'SEW' | 'FINISH' | 'PACK' | 'SHIP';
export type BalanceKey = 'inCutting' | 'readyForInput' | 'atPrint' | 'atEmb' | 'sewingWip' | 'packingWip' | 'packedStock';

export const PROCESS: Record<Process, { label: string; color: string; sizes?: boolean; table?: boolean; reject?: boolean; line?: boolean; hour?: boolean; party?: string; challan?: string; cartons?: boolean }> = {
  CUT: { label: 'Cutting', color: '#2563eb', sizes: true, table: true },
  PRINT_SEND: { label: 'Print send', color: '#d97706', party: 'Printer', challan: 'Challan no.' },
  PRINT_RECEIVE: { label: 'Print receive', color: '#16a34a', reject: true, party: 'Printer', challan: 'Challan no.' },
  EMB_SEND: { label: 'Embroidery send', color: '#d97706', party: 'Embroiderer', challan: 'Challan no.' },
  EMB_RECEIVE: { label: 'Embroidery receive', color: '#16a34a', reject: true, party: 'Embroiderer', challan: 'Challan no.' },
  INPUT: { label: 'Sewing input', color: '#2563eb', sizes: true, line: true },
  SEW: { label: 'Sewing output', color: '#16a34a', reject: true, line: true, hour: true },
  /** old entries only: packing follows the sewing output, which is counted after ironing, quality check and poly */
  FINISH: { label: 'Finishing', color: '#2563eb', reject: true },
  PACK: { label: 'Packing', color: '#16a34a', reject: true, cartons: true },
  SHIP: { label: 'Shipment', color: '#16a34a', sizes: true, cartons: true, party: 'Forwarder', challan: 'Challan / invoice no.' },
};
export const PROCESSES = Object.keys(PROCESS) as Process[];

export const BALANCE: Record<BalanceKey, { label: string; tone: 'blue' | 'green' | 'amber' | 'red' }> = {
  inCutting: { label: 'In cutting', tone: 'blue' }, readyForInput: { label: 'Ready for input', tone: 'green' }, atPrint: { label: 'At printer', tone: 'amber' }, atEmb: { label: 'At embroidery', tone: 'amber' },
  sewingWip: { label: 'Sewing WIP', tone: 'amber' }, packingWip: { label: 'Packing WIP', tone: 'amber' }, packedStock: { label: 'Packed stock', tone: 'green' },
};

export type Desk = { title: string; entry: Process[]; columns: Process[]; balances: BalanceKey[] };
export const DESKS = {
  cutting: { title: 'Cutting & Input', entry: ['CUT', 'INPUT', 'PRINT_SEND', 'EMB_SEND'], columns: ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT'], balances: ['readyForInput', 'atPrint', 'atEmb'] },
  printing: { title: 'Printing', entry: ['PRINT_SEND', 'PRINT_RECEIVE'], columns: ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE'], balances: ['atPrint', 'readyForInput'] },
  embroidery: { title: 'Embroidery', entry: ['EMB_SEND', 'EMB_RECEIVE'], columns: ['CUT', 'EMB_SEND', 'EMB_RECEIVE'], balances: ['atEmb', 'readyForInput'] },
  finishing: { title: 'Finishing & Packing', entry: ['PACK'], columns: ['SEW', 'PACK'], balances: ['packingWip', 'packedStock'] },
  shipment: { title: 'Shipment', entry: ['SHIP'], columns: ['PACK', 'SHIP'], balances: ['packedStock'] },
} satisfies Record<string, Desk>;
export type DeskId = keyof typeof DESKS;

export type StyleHit = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; orderQty: number; ccd: string | null;
  needs: { print: boolean; emb: boolean }; /** purchase orders, for a shipment */ pos?: string[]; colors: { color: string; qty: number; available: number | null; holders?: { party: string; qty: number }[] }[]; sizes: string[];
};
export type SummaryRow = Record<Process, number> & Record<`${Process}_REJECT`, number> & Record<BalanceKey, number> & {
  id: string; styleId: string; jobNo: string; buyer: string; styleNo: string; color: string; orderQty: number | null; styleOrderQty: number; ccd: string | null; lastEntry: string | null;
};
export type EntryRow = {
  /** rows of one packing entry */ batch?: string | null;
  id: string; date: string; process: Process; styleId: string; jobNo: string; buyer: string; styleNo: string; color: string; qty: number; rejectQty: number;
  lineId: string | null; lineName: string | null; tableCode: string | null; fabricKg: string | number | null; hour: number | null; cartons: number | null; party: string | null; challanNo: string | null; poNo?: string | null; shipMode?: string | null; remarks: string | null; reversalOfId: string | null; reversed: boolean; createdByName: string | null;
};
export type Overview = { date: string; trend: Array<{ date: string } & Record<Process, number>>; lines: { lineId: string; line: string; output: number; target: number | null; hours: Record<string, number> }[]; dhu: number | null; oql: number | null };

/** How goods leave the factory. */
export const SHIP_MODE: [string, string][] = [['SEA', 'Sea'], ['AIR', 'Air'], ['SEA_AIR', 'Sea-Air'], ['ROAD', 'Road']];
export const modeText = (m: string | null | undefined) => SHIP_MODE.find(([k]) => k === m)?.[1] || '';

/** Calendar day in Dhaka, whatever the browser's time zone is. */
export const todayDhaka = (shift = 0) => new Date((Date.parse(publishedDay()) || Date.now() + 6 * 3600_000) + shift * 86400_000).toISOString().slice(0, 10);

const HEADERS: Record<string, string[]> = {
  date: ['date', 'entry date', 'production date'], jobNo: ['job', 'job no', 'job no.', 'job number'], styleNo: ['style', 'style no', 'style no.'], color: ['color', 'colour'], qty: ['qty', 'quantity', 'good qty', 'pcs'],
  rejectQty: ['reject', 'reject qty'], line: ['line', 'line no', 'line no.'], table: ['table', 'cutting table', 'table no', 'table no.'], fabricKg: ['fabric', 'fabric kg', 'fabric (kg)', 'kg'], hour: ['hour'], cartons: ['carton', 'cartons', 'ctn', 'ctns', 'carton qty'], party: ['supplier', 'printer', 'embroiderer', 'forwarder', 'vendor'], challanNo: ['challan', 'challan no', 'challan no.', 'invoice', 'invoice no', 'challan / invoice no.'], poNo: ['po', 'po no', 'po no.', 'po number', 'order no', 'order no.'], shipMode: ['mode', 'ship mode', 'ship by', 'air/sea', 'sea/air', 'shipment mode'], remarks: ['remarks', 'remark'],
};
const cellDate = (v: unknown) => {
  if (v instanceof Date) return new Date(v.getTime() + 12 * 3600_000).toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/); // 01.07.26 = day first, the factory's format
  return m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10);
};
/** Excel rows → entries. The header row is found by its names, so extra title rows above it do not matter. */
export function sheetToEntries(rows: unknown[][], process: Process) {
  const keyFor = (h: unknown) => { const t = String(h ?? '').trim().toLowerCase(); return Object.keys(HEADERS).find((k) => HEADERS[k].includes(t)); };
  const [by, byName] = process === 'PACK' ? ['poNo', 'PO No'] : ['color', 'Colour']; // packing is entered by purchase order
  const at = rows.findIndex((r) => { const keys = r.map(keyFor); return ['date', 'jobNo', by, 'qty'].every((k) => keys.includes(k)); });
  if (at < 0) throw new Error(`The sheet needs the columns Date, Job No, ${byName} and Qty`);
  const cols = rows[at].map(keyFor);
  const problems: string[] = [];
  const entries = rows.slice(at + 1).map((r, i) => ({ r, row: at + i + 2 })).filter(({ r }) => r.some((c) => String(c ?? '').trim() !== '')).map(({ r, row }) => {
    const e: Record<string, any> = { process };
    cols.forEach((k, i) => {
      const v = r[i];
      if (!k || v === null || v === undefined || String(v).trim() === '') return;
      e[k] = k === 'date' ? cellDate(v) : ['qty', 'rejectQty', 'hour', 'fabricKg', 'cartons'].includes(k) ? Number(String(v).replace(/,/g, '')) : String(v).trim();
    });
    for (const [k, name] of [['date', 'Date'], ['jobNo', 'Job No'], [by, byName], ['qty', 'Qty']]) if (e[k] === undefined) problems.push(`Row ${row}: ${name} is empty`);
    if (e.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) problems.push(`Row ${row}: ${e.date} is not a date`);
    for (const [k, name] of [['qty', 'Qty'], ['rejectQty', 'Reject'], ['hour', 'Hour'], ['cartons', 'Cartons']]) if (e[k] !== undefined && (!Number.isInteger(e[k]) || e[k] < 0)) problems.push(`Row ${row}: ${name} must be a whole number`);
    if (e.fabricKg !== undefined && !(e.fabricKg >= 0)) problems.push(`Row ${row}: Fabric kg must be a number`);
    if (!PROCESS[process].table) { delete e.table; delete e.fabricKg; }
    if (!PROCESS[process].cartons) delete e.cartons;
    if (process !== 'SHIP') delete e.shipMode;
    if (process !== 'SHIP' && process !== 'PACK') delete e.poNo;
    return e;
  });
  if (problems.length) throw new Error(problems.slice(0, 10).join('. ') + (problems.length > 10 ? `. ${problems.length - 10} more` : ''));
  return entries;
}
export const TEMPLATE_COLUMNS = (p: Process) => ['Date', 'Job No', 'Style No', p === 'PACK' ? 'PO No' : 'Colour', 'Qty', ...(PROCESS[p].reject ? ['Reject'] : []), ...(PROCESS[p].table ? ['Table', 'Fabric kg'] : []), ...(PROCESS[p].cartons ? ['Cartons'] : []), ...(PROCESS[p].line ? ['Line'] : []), ...(PROCESS[p].hour ? ['Hour'] : []), ...(PROCESS[p].party ? [PROCESS[p].party!] : []), ...(PROCESS[p].challan ? ['Challan No'] : []), ...(p === 'SHIP' ? ['PO No', 'Mode'] : []), 'Remarks'];
