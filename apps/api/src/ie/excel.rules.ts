import * as XLSX from 'xlsx';
import { qcoStandard, QcoRule } from './floor.rules';

/** The factory's own IE workbooks: daily MIS, NPT, quick changeover and daily present / assigned people. The kind is read from the sheets. */
export type IeSheet = { kind: 'MIS' | 'NPT' | 'QCO' | 'PEOPLE'; rows: Record<string, any>[]; skipped: number };
export const IE_SHEET_NAME: Record<IeSheet['kind'], string> = { MIS: 'Daily MIS', NPT: 'Stoppages', QCO: 'Changeovers', PEOPLE: 'Line people' };

const txt = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v: any) => { if (v === null || v === undefined || v === '') return null; const x = Number(String(v).replace(/[,%]/g, '')); return Number.isFinite(x) ? x : null; };
const int = (v: any) => Math.max(0, Math.round(num(v) || 0));
const lineOf = (v: any) => txt(v).toUpperCase().replace(/\s+/g, '');
/** 0.74 and 74 both mean 74%. */
const pct = (v: any) => { const x = num(v); return x === null ? null : Math.abs(x) <= 2 ? x * 100 : x; };
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
/** Day first, as the factory writes it: 24.12.26. */
export function dayOf(v: any): Date | null {
  if (v instanceof Date && !Number.isNaN(+v)) { const d = new Date(+v + 12 * 3600_000); return utc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); } // midnight can be off by a time zone or some seconds
  if (typeof v === 'number') { const p = v > 30000 && v < 80000 ? XLSX.SSF.parse_date_code(v) : null; return p ? utc(p.y, p.m, p.d) : null; }
  const s = txt(v), m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/), iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return Number(m[2]) > 12 ? null : utc(Number(m[3]) + (m[3].length === 2 ? 2000 : 0), Number(m[2]), Number(m[1]));
  if (iso) return utc(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const d = /[a-z]{3}/i.test(s) && /\d/.test(s) ? new Date(`${s} 12:00 UTC`) : null;
  return d && !Number.isNaN(+d) ? utc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) : null;
}
const table = (ws: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '', raw: true, blankrows: false });
const word = (v: any) => txt(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function mis(rows: any[][], sheet: string) {
  let date: Date | null = null, floor = '', skipped = 0;
  for (const cell of rows.slice(0, 8).flatMap((r) => r.slice(0, 8))) { const m = txt(cell).match(/Production\s*Date\s*:\s*(.+)/i); if (m) date = dayOf(m[1]); }
  if (!date) return null;
  const out: Record<string, any>[] = [];
  for (const r of rows.slice(5, 90)) {
    const f = txt(r[0]).match(/^Sewing-0?([123])$/i); if (f) floor = `Sewing-0${f[1]}`;
    const line = lineOf(r[1]); if (!line || /SUB|TOTAL|AVERAGE/.test(line)) continue;
    const employee = num(r[3]) || 0, smv = num(r[2]) || 0, output = num(r[38]) || 0, jobNo = txt(r[17]);
    if (employee <= 0 && smv <= 0 && output <= 0 && !jobNo) { skipped++; continue; }
    const operator = num(r[4]);
    out.push({
      date, floorCode: floor || null, lineCode: line, jobNo, smv: num(r[2]), employee: num(r[3]), operator, helper: num(r[5]), finishing: num(r[6]), normalWorkers: num(r[7]), normalHours: num(r[8]), overtimeHours: (num(r[10]) || 0) + (num(r[12]) || 0) + (num(r[14]) || 0),
      spentMinutes: num(r[15]), cumulativeSpentMinutes: num(r[16]), targetEfficiencyPct: pct(r[20]), targetPerHour: num(r[21]), dailyTarget: num(r[22]), hourlyOutput: Array.from({ length: 15 }, (_, k) => num(r[23 + k]) || 0), totalOutput: num(r[38]), cumulativeOutput: num(r[39]),
      efficiencyPct: pct(r[40]), cumulativeEfficiencyPct: pct(r[41]), performancePct: pct(r[42]), targetProducedMinutes: num(r[43]), achievedProducedMinutes: num(r[44]), cumulativeAchievedMinutes: num(r[45]), lostProducedMinutes: num(r[46]),
      productivity: operator && num(r[38]) !== null ? num(r[38])! / operator : null, areaGroup: txt(r[49]) || null, remarks: txt(r[47]) || null, sourceSheet: sheet,
    });
  }
  return { rows: out, skipped };
}

const PEOPLE_COLUMNS: Record<string, string[]> = {
  line: ['line', 'sewing line', 'line no'], date: ['date', 'production date'], operators: ['operator present', 'op present', 'operator'], helpers: ['helper present', 'helper'],
  finishing: ['finishing ironman present', 'ironman present', 'finishing present', 'ironman', 'finishing'], total: ['total present', 'actual present', 'present'], assigned: ['assigned manpower', 'actual assigned', 'assigned', 'utilize', 'utilized'], remarks: ['remarks', 'remark'],
};
function people(rows: any[][], sheet: string) {
  const at = rows.slice(0, 30).findIndex((r) => { const w = r.map(word); return w.some((x) => PEOPLE_COLUMNS.line.includes(x)) && w.some((x) => /present|assign/.test(x)); });
  if (at < 0) return null;
  const heads = rows[at].map(word), column = Object.fromEntries(Object.entries(PEOPLE_COLUMNS).map(([k, names]) => [k, names.map((x) => heads.indexOf(x)).find((i) => i >= 0) ?? -1]));
  const titled = rows.slice(0, at).flat().map((c) => dayOf(txt(c).replace(/^.*date\s*:?\s*/i, ''))).find(Boolean) || dayOf(sheet);
  const cell = (r: any[], k: string) => (column[k] >= 0 ? r[column[k]] : ''), byLine = new Map<string, Record<string, any>>();
  let skipped = 0;
  for (const r of rows.slice(at + 1)) {
    const line = lineOf(cell(r, 'line')); if (!line || /TOTAL|SUB/.test(line)) continue;
    const date = dayOf(cell(r, 'date')) || titled, operators = int(cell(r, 'operators')), helpers = int(cell(r, 'helpers')), finishing = int(cell(r, 'finishing')), total = int(cell(r, 'total')) || operators + helpers + finishing;
    if (!date || !total) { skipped++; continue; }
    const k = `${+date}|${line}`, old = byLine.get(k); // a line with two jobs has two rows
    const add = (key: string, v: number) => (old?.[key] || 0) + v;
    byLine.set(k, { date, lineCode: line, operatorPresent: add('operatorPresent', operators || helpers || finishing ? operators : total), helperPresent: add('helperPresent', helpers), finishingPresent: add('finishingPresent', finishing), totalPresent: add('totalPresent', total), assignedManpower: add('assignedManpower', int(cell(r, 'assigned')) || total), remarks: txt(cell(r, 'remarks')) || null });
  }
  return { rows: [...byLine.values()], skipped };
}

export function readIeWorkbook(buffer: Buffer, rules: QcoRule[]): IeSheet {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true }), sheets = wb.SheetNames.map((n) => [n, table(wb.Sheets[n])] as const), named = (n: string) => sheets.find(([x]) => x.trim().toLowerCase() === n)?.[1];
  const all = named('all npt'), broken = named('machine breakdown');
  if (all || broken) {
    const out: Record<string, any>[] = []; let skipped = 0;
    for (const r of (all || []).slice(1)) {
      const date = dayOf(r[0]), line = lineOf(r[1]), type = txt(r[2]), minutes = num(r[6]);
      if (!date || !line || !type || !minutes || minutes <= 0) { skipped++; continue; }
      out.push({ date, lineCode: line, recordKind: 'NPT', nptType: type, totalMinutes: minutes, lostMoney: num(r[7]), responsiblePerson: txt(r[8]) || null, ieName: txt(r[9]) || null, daySpendMinutes: num(r[10]), dayProduceMinutes: num(r[11]) });
    }
    for (const r of (broken || []).slice(3)) {
      const line = lineOf(r[0]), date = dayOf(r[1]), minutes = num(r[9]);
      if (!date || !line || !minutes || minutes <= 0) { skipped++; continue; }
      out.push({ date, lineCode: line, recordKind: 'MACHINE_BREAKDOWN', nptType: 'Machine breakdown', totalMinutes: minutes, processName: txt(r[2]) || null, machineType: txt(r[3]) || null, waitingMinutes: num(r[7]), repairMinutes: num(r[8]), responsiblePerson: txt(r[10]) || null, remarks: [txt(r[11]), txt(r[12])].filter(Boolean).join(' / ') || null });
    }
    return { kind: 'NPT', rows: out, skipped };
  }
  const collect = (kind: IeSheet['kind'], read: (rows: any[][], name: string) => { rows: Record<string, any>[]; skipped: number } | null): IeSheet | null => {
    const found = sheets.map(([n, rows]) => read(rows, n)).filter(Boolean) as { rows: Record<string, any>[]; skipped: number }[];
    return found.length ? { kind, rows: found.flatMap((f) => f.rows), skipped: found.reduce((a, f) => a + f.skipped, 0) } : null;
  };
  const qco = (rows: any[][]) => {
    const at = rows.slice(0, 20).findIndex((r) => word(r[0]) === 'date' && word(r[1]) === 'line' && /smv/.test(word(r[5]))); if (at < 0) return null;
    const out: Record<string, any>[] = []; let skipped = 0;
    for (const r of rows.slice(at + 1)) {
      const date = dayOf(r[0]), line = lineOf(r[1]), actual = num(r[8]) || 0; if (!date || !line || actual <= 0) { skipped++; continue; }
      const smv = num(r[5]) || 0, standard = Math.round(num(r[7]) || qcoStandard(smv, rules) || 0);
      out.push({ date, lineCode: line, buyer: txt(r[2]) || null, jobNo: txt(r[3]) || null, item: txt(r[4]) || null, smv, machineQty: int(r[6]), standardMinutes: standard, actualMinutes: actual, lossMinutes: standard ? actual - standard : 0, achievementPct: standard ? (standard / actual) * 100 : 0, failureReason: txt(r[11]) || null, remarks: txt(r[12]) || null });
    }
    return { rows: out, skipped };
  };
  const hit = collect('MIS', mis) || collect('QCO', qco) || collect('PEOPLE', people);
  if (!hit) throw new Error('This is not a daily MIS, NPT, changeover or line people workbook');
  if (!hit.rows.length) throw new Error(`${IE_SHEET_NAME[hit.kind]}: no row with a date, a line and a value was found`);
  return hit;
}
