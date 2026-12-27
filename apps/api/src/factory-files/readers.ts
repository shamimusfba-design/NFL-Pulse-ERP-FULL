import { readBook, ReportLine } from '../dyeing/report.sheet';
import { buyersIn } from '../quota/quota.rules';
import { sheetName, sheetRows } from '../samples/schedule.sheet';
import { addDays, Book, colourKey, day, firstJob, int, jobKeys, kg, monthIn, num, openBook, Row, text } from './cells';

/**
 * Reads the reports that the factory already keeps in Excel. A report is known by its sheets and headings, never by its file name,
 * so next month's file of the same form is read the same way.
 */
export const KINDS = {
  TNA: 'T&A Plan & Execution Summary', TNA_MONTHS: 'Monthly T&A Follow Up', EXECUTION: 'Production Execution Summary', CUTTING: 'Cutting, Print & Input Summary', FABRIC: 'Finish Fabric Plan & Execution Status',
  FABRIC_STOCK: 'Finished Fabric Stock Report', KNITTING: 'Knitting Production Execution Summary', LINE_PLAN_NFL: 'NFL Sewing Line Plan', LINE_PLAN_NCL: 'NCL Sewing Line Plan', PRINT: 'Daily Print Production Report',
  PRINT_EMB: 'Print, Embroidery, Sequins, Wash Summary', SIZE_SET: 'Daily Size Set Status', TRIMS_STATUS: 'Trims & Accessories Tracking Sheet', MIS: 'Daily MIS', EXPORT: 'Daily Export Report', BULLETIN: 'IE Bulletin Summary',
  END_LINE: 'Daily End Line Inspection Report', LINE_AUDIT: 'Daily End-Line Audit Report', NEEDLE: 'Broken Needle Analysis Report', CUT_FEEDBACK: 'Stitching Feedback on Cutting Quality', OQL: 'Daily End-line (OQL) Audit Report', SAMPLES: 'Garments Sample Production & Delivery Schedule',
  QUOTA: 'Buyer wise Quota', ORDER_SUMMARY: 'Month & Buyer Wise Order Summary',
} as const;
export type Kind = keyof typeof KINDS;
/** part: a report that comes in pieces (a day of MIS, a month of exports) keeps every piece; the others keep only the newest file. */
export type Piece = { kind: Kind; part: string; date: string; rows: any[]; extra?: any };

const has = (row: Row | undefined, ...want: RegExp[]) => want.every((w) => row?.some((c) => w.test(text(c))));
const headAt = (rows: Row[], ...want: RegExp[]) => rows.slice(0, 40).findIndex((r) => has(r, ...want));
/** The production date above the headings; without one, the newest date there. */
const dayIn = (rows: Row[], upTo = 8) => {
  const top = rows.slice(0, Math.max(1, upTo));
  for (const r of top) { const i = r.findIndex((c) => /production date/i.test(text(c))); if (i >= 0) { const d = r.slice(i, i + 4).map(day).find(Boolean); if (d) return d; } }
  return top.flatMap((r) => r.map(day)).filter(Boolean).sort().pop() || '';
};
const trim = <T extends Record<string, any>>(x: T): T => { for (const k of Object.keys(x)) if (x[k] === '' || x[k] === 0 || x[k] === undefined || x[k] === null) delete x[k]; return x; };
const real = (v: unknown) => (num(v) > 0.5 ? num(v) : 0); // the MIS and quality sheets fill empty cells with tiny numbers

// ---------- merchandising and planning ----------
export const TNA_DAYS = ['po', 'ta', 'ydStart', 'ydEnd', 'knitStart', 'knitEnd', 'dyeStart', 'dyeEnd', 'aopStart', 'aopEnd', 'trims', 'file', 'ppm', 'cutStart', 'cutEnd', 'printStart', 'printEnd', 'stoneStart', 'stoneEnd', 'embStart', 'embEnd', 'sewStart', 'sewEnd', 'washStart', 'washEnd', 'finish', 'preFinal', 'final', 'exFactory', 'ccd'] as const;
const TNA_COL: Record<(typeof TNA_DAYS)[number], number> = { po: 5, ta: 6, ydStart: 9, ydEnd: 10, knitStart: 11, knitEnd: 12, dyeStart: 13, dyeEnd: 14, aopStart: 15, aopEnd: 16, trims: 17, file: 18, ppm: 19, cutStart: 20, cutEnd: 21, printStart: 22, printEnd: 23, stoneStart: 24, stoneEnd: 25, embStart: 26, embEnd: 27, sewStart: 28, sewEnd: 29, washStart: 30, washEnd: 31, finish: 32, preFinal: 33, final: 34, exFactory: 35, ccd: 36 };
function tnaRows(rows: Row[], full: boolean) {
  const top = headAt(rows, /^buyer$/i, /^job/i, /^style/i); if (top < 0) return [];
  return rows.slice(top + 1).flatMap((r) => {
    const key = firstJob(r[1]), qty = int(r[3]); if (!key || !text(r[0])) return [];
    const x: any = { key, buyer: text(r[0]), job: text(r[1]).replace(/\.0$/, ''), style: text(r[2]).replace(/\.0$/, ''), qty, fabricReq: kg(r[4]), desc: text(r[7]), item: text(r[8]), line: text(r[38]).replace(/\.0$/, ''), merch: text(r[39]), printPos: text(r[40]), embPos: text(r[41]), peDesc: text(r[42]), fabricPrint: text(r[43]) };
    for (const k of TNA_DAYS) x[k] = day(r[TNA_COL[k]]);
    for (const k of ['stone', 'emb', 'print', 'aop', 'yd', 'wash']) if (!x[`${k}Start`] && !x[`${k}End`]) x[`${k}Text`] = text(r[TNA_COL[`${k}Start` as 'ydStart']]).slice(0, 60);
    if (full) Object.assign(x, { remarks: text(r[44]).slice(0, 300), floor: text(r[45]), pp: text(r[46]), ppSent: day(r[47]) || text(r[47]).slice(0, 40), status: text(r[48]), fabRcv: kg(r[50]) });
    return [trim(x)];
  });
}
const tna = (b: Book): Piece[] => {
  const n = b.names.find((x) => /^central report/i.test(x.trim())); if (!n) return [];
  const all = b.rows(n), rows = tnaRows(all, true); return rows.length ? [{ kind: 'TNA', part: '', date: dayIn(all, 1), rows }] : [];
};
const tnaMonths = (b: Book, today: string): Piece[] => {
  const months = b.names.filter((x) => /^\d{2}\.\s*[a-z]+/i.test(x.trim())); if (months.length < 3) return [];
  const from = addDays(today, -62).slice(0, 7), rows = months.filter((n) => monthIn(n) >= from).flatMap((n) => tnaRows(b.rows(n), false)); return rows.length ? [{ kind: 'TNA_MONTHS', part: '', date: '', rows }] : [];
};
const execution = (b: Book, today: string): Piece[] => {
  const from = addDays(today, -95).slice(0, 7), months = b.names.filter((x) => /^[a-z]{3,9}-\d{2}\s*$/i.test(x) && monthIn(x) >= from); if (!months.length) return [];
  const out: any[] = [];
  for (const n of months) {
    const rows = b.rows(n), top = headAt(rows, /^job no/i, /up ?to ?day sew/i, /^shipped/i); if (top < 0) continue;
    let head = ''; const month = monthIn(n), year = Number(month.slice(0, 4));
    /** A ship date a year away from its month sheet is a slip in the year. */
    const near = (v: unknown) => { const d = day(v), off = d ? (Number(d.slice(0, 4)) - year) * 12 + Number(d.slice(5, 7)) - Number(month.slice(5, 7)) : 0; return off >= 11 ? `${Number(d.slice(0, 4)) - 1}${d.slice(4)}` : d; };
    for (const r of rows.slice(top + 1)) {
      const key = firstJob(r[0]);
      if (!key) { if (text(r[0])) head = text(r[0]); continue; }
      out.push(trim({ key, month, head, style: text(r[1]).replace(/\.0$/, ''), name: text(r[2]), qty: int(r[3]), fabric: text(r[4]), item: text(r[5]), print: text(r[6]), emb: text(r[7]), ship: near(r[8]), firstShip: near(r[9]), revised: near(r[10]), exFactory: near(r[11]), sewn: int(r[13]), shipped: int(r[14]), line: text(r[15]).replace(/\.0$/, ''), remarks: text(r[16]) || text(r[17]) }));
    }
  }
  return out.length ? [{ kind: 'EXECUTION', part: '', date: '', rows: out }] : [];
};
const sizeSet = (b: Book): Piece[] => {
  const n = b.names.find((x) => /^sheet ?1$/i.test(x.trim())); if (!n) return []; const rows = b.rows(n), top = headAt(rows, /^job no/i, /^ppm t/i, /size set/i); if (top < 0) return [];
  return [{ kind: 'SIZE_SET', part: '', date: dayIn(rows, top), rows: rows.slice(top + 1).flatMap((r) => { const key = firstJob(r[2]); return key ? [trim({ key, fileIn: day(r[10]), cadDone: day(r[11]), ppSent: day(r[16]), pp: text(r[17]), status: text(r[18]), reportOn: day(r[20]), ppmDone: day(r[22]), remarks: text(r[27]) })] : []; }) }];
};
const trimsStatus = (b: Book): Piece[] => {
  const n = b.names.find((x) => /^tracking sheet/i.test(x.trim())); if (!n) return []; const rows = b.rows(n), top = headAt(rows, /^job$/i, /trims/i, /present status/i); if (top < 0) return [];
  return [{ kind: 'TRIMS_STATUS', part: '', date: dayIn(rows, top), rows: rows.slice(top + 1).flatMap((r) => { const key = firstJob(r[1]); return key && (text(r[13]) || text(r[14])) ? [trim({ key, due: day(r[5]), status: text(r[13]), remarks: text(r[14]) })] : []; }) }];
};

// ---------- sewing line plan ----------
/** "BS-ONL-Exp # 50015+162 # 9900+5088 M/C-16" */
export function planCell(v: unknown) {
  const t = text(v), p = t.split('#').map((x) => x.trim()); if (p.length < 2) return null;
  const jobs = jobKeys(p[1]); if (!jobs.length) return null;
  const mc = t.match(/M\s*\/?\s*C\s*[-:]?\s*(\d+)/i), raw = (p.slice(2).join(' ').replace(/M\s*\/?\s*C.*$/i, '').match(/\d[\d,]*/g) || []).map((x) => int(x));
  return { buyer: p[0], jobs, qty: jobs.map((_, i) => (raw.length === jobs.length ? raw[i] : jobs.length === 1 ? raw.reduce((a, x) => a + x, 0) : 0)), machines: mc ? +mc[1] : 0, note: t.replace(/^.*?M\s*\/?\s*C\s*[-:]?\s*[\d+ ]*/i, '').slice(0, 60) };
}
function linePlan(b: Book, today: string): Piece[] {
  const n = b.names.filter((x) => /2025|line ?plan/i.test(x)).map((x) => [x, b.rows(x)] as const).sort((x, y) => y[1].length - x[1].length)[0]; if (!n) return [];
  const rows = n[1], ends = new Map(b.merges(n[0]).map((m) => [`${m.s.r}|${m.s.c}`, m.e.c])), from = addDays(today, -31).slice(0, 7), out: any[] = []; let date = '', ncl = false;
  for (let i = 0; i < rows.length; i++) {
    const title = text(rows[i][0]); if (!/^sewing line plan/i.test(title)) continue;
    const month = monthIn(title.split(',').pop() || ''); if (!month || month < from) continue;
    const headRow = rows.slice(i, i + 5).findIndex((r) => /^line/i.test(text(r[0]))); if (headRow < 0) continue;
    const head = i + headRow, first = rows[head].findIndex((c) => num(c) === 1); if (first < 0) continue;
    ncl = first === 1; // the NCL sheet has no column for machines
    const updated = rows.slice(i, head).flatMap((r) => r.map(day)).filter(Boolean).pop() || ''; if (updated > date) date = updated;
    let line = '', nth = 0;
    for (let r = head + 1; r < rows.length; r++) {
      const name = text(rows[r][0]).replace(/\.0$/, ''); if (/^(sewing line plan|month|total|grand)/i.test(name) || num(rows[r][0]) > 999) break;
      if (/^sewing/i.test(name)) { line = ''; continue; }
      if (name) { nth = name === line ? nth + 1 : 1; line = name; } else if (line) nth++;
      if (!line) continue;
      for (let c = first; c < first + 31; c++) {
        const p = planCell(rows[r][c]); if (!p) continue;
        const start = c - first + 1, last = (ends.get(`${r}|${c}`) ?? c) - first + 1; let next = 32; for (let k = c + 1; k < first + 31; k++) if (planCell(rows[r][k])) { next = k - first + 1; break; }
        const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(); if (start > days) continue;
        const d = (x: number) => `${month}-${String(Math.min(x, days)).padStart(2, '0')}`;
        out.push({ line, nth, start: d(start), end: d(Math.max(start, last > start ? Math.min(last, next - 1) : next - 1)), open: next > days && last <= start, ...p });
      }
    }
  }
  return out.length ? [{ kind: ncl ? 'LINE_PLAN_NCL' : 'LINE_PLAN_NFL', part: '', date, rows: out }] : [];
}

// ---------- cutting, print, embroidery ----------
const cutting = (b: Book): Piece[] => {
  const n = b.names.find((x) => /^production\s*$/i.test(x)); if (!n) return []; const rows = b.rows(n), top = headAt(rows, /^job/i, /^colou?r/i, /cutting/i, /input/i); if (top < 0) return [];
  let had = { key: '', job: '', style: '', buyer: '', floor: '' }; const out: any[] = [];
  for (const r of rows.slice(top + 1)) {
    if (/total/i.test(text(r[1])) || /total/i.test(text(r[2])) || /sub total/i.test(text(r[0]))) continue;
    const key = firstJob(r[2]); if (key) had = { key, job: text(r[2]).replace(/\.0$/, ''), style: text(r[3]).replace(/\.0$/, '') || (key === had.key ? had.style : ''), buyer: text(r[1]) || had.buyer, floor: text(r[9]) || (key === had.key ? had.floor : '') };
    const colour = text(r[4]); if (!had.key || !colour || /total/i.test(colour)) continue;
    out.push(trim({ ...had, colour, qty: int(r[5]), cutBy: day(r[6]), printBy: day(r[7]), inputBy: day(r[8]), cutToday: int(r[11]), cut: int(r[12]), firstSent: day(r[14]), sentToday: int(r[15]), sent: int(r[16]), backToday: int(r[17]), back: int(r[18]), inToday: int(r[21]), input: int(r[22]), print: text(r[24]), party: text(r[25]), closed: text(r[26]), remarks: text(r[27]), reason: text(r[28]), status: text(r[29]) }));
  }
  return out.length ? [{ kind: 'CUTTING', part: '', date: dayIn(rows, top), rows: out }] : [];
};
const print = (b: Book): Piece[] => {
  const n = b.names.find((x) => /^printing production report/i.test(x.trim())); if (!n) return []; const rows = b.rows(n), top = headAt(rows, /^style/i, /^job/i, /total production/i); if (top < 0) return [];
  let had = { key: '', style: '' }; const out: any[] = [];
  for (const r of rows.slice(top + 1)) {
    if (/total/i.test(text(r[0]))) { had = { key: '', style: '' }; continue; } const key = firstJob(r[1]); if (key) had = { key, style: text(r[0]).replace(/\.0$/, '') };
    if (had.key && text(r[6])) out.push(trim({ ...had, place: 'IN', factory: text(r[2]), start: day(r[3]), end: day(r[4]), first: day(r[5]), colour: text(r[6]), qty: int(r[7]), parts: int(r[8]), rcvToday: int(r[10]), rcv: int(r[11]), madeToday: int(r[13]), made: int(r[14]), machine: text(r[17]), ship: day(r[18]), approval: text(r[19]), remarks: text(r[20]).slice(0, 120) }));
  }
  const sub = b.names.find((x) => /^sub report/i.test(x.trim()));
  if (sub) {
    let party = ''; had = { key: '', style: '' };
    for (const r of b.rows(sub).slice(2)) {
      const f = text(r[0]).match(/^factory\s*[-:]\s*(.+)/i); if (f) { party = f[1]; had = { key: '', style: '' }; continue; } if (/total/i.test(text(r[0]))) { had = { key: '', style: '' }; continue; }
      const key = firstJob(r[1]); if (key) had = { key, style: '' };
      if (party && had.key && text(r[3])) out.push(trim({ ...had, place: 'OUT', party, factory: text(r[0]), first: day(r[2]), colour: text(r[3]), qty: int(r[4]), sentToday: int(r[5]), sent: int(r[6]), backToday: int(r[8]), back: int(r[9]), approval: text(r[11]), ship: day(r[13]) }));
    }
  }
  return out.length ? [{ kind: 'PRINT', part: '', date: dayIn(rows, top), rows: out }] : [];
};
/** Day sheets are named 24.12.26 or 24.12.2026 (2). */
const daySheets = (b: Book) => b.names.map((n) => [n, /^\s*\d{1,2}[.-]\d{1,2}[.-]\d{2,4}/.test(n) ? day(n) : ''] as const).filter((x) => x[1]);
const printEmb = (b: Book): Piece[] => {
  const s = daySheets(b).sort((x, y) => (x[1] < y[1] ? 1 : -1))[0]; if (!s) return []; const rows = b.rows(s[0]), top = headAt(rows, /^job/i, /print\/seq/i, /t & a/i); if (top < 0) return [];
  let type = ''; const out: any[] = [];
  for (const r of rows.slice(top + 1)) {
    if (text(r[0])) type = text(r[0]); const key = firstJob(r[2]);
    if (key) out.push(trim({ key, type, colour: text(r[4]), qty: int(r[5]), kindOf: text(r[8]), cut: int(r[9]), sent: int(r[10]), start: text(r[11]), madeToday: int(r[14]), made: int(r[15]), backToday: int(r[16]), back: int(r[17]), due: text(r[19]), party: text(r[20]), remarks: text(r[21]).slice(0, 100) }));
  }
  return out.length ? [{ kind: 'PRINT_EMB', part: '', date: s[1], rows: out }] : [];
};

// ---------- fabric and knitting ----------
const fabric = (b: Book, _t: string, buffer: Buffer): Piece[] => {
  const months = b.names.filter((n) => /^[a-z]{3,9}\W*\d{2}\s*$/i.test(n)); if (!months.length || !has(b.rows(months[0]).find((r) => /^buyer$/i.test(text(r[0]))), /^job/i, /^colou?r$/i)) return [];
  const dated = openBook(buffer, true); let x: { date: string; lines: ReportLine[] }; try { x = readBook({ names: dated.names, rows: (n) => dated.rows(n).map((r) => r.map((c) => (c === '' ? undefined : c))) }); } catch { return []; }
  return [{ kind: 'FABRIC', part: '', date: x.date, rows: x.lines }];
};
const fabricStock = (b: Book): Piece[] => {
  const out: any[] = []; let date = '';
  for (const n of b.names) {
    const month = monthIn(n), left = /left ?over/i.test(n); if (!month && !left) continue; const rows = b.rows(n), top = headAt(rows, /^job/i, /fabrics? type/i, /location/i); if (top < 0) continue;
    const d = left ? '' : dayIn(rows, top); if (d > date) date = d;
    for (const r of rows.slice(top + 1)) {
      const job = text(r[0]) || text(r[1]), at = 1, key = firstJob(r[at]); if (!key || !text(r[8])) continue;
      out.push(trim({ month, left: left ? 1 : 0, key, job: text(r[at]) || job, style: text(r[2]).replace(/\.0$/, ''), fabric: text(r[3]), comp: text(r[4]), process: text(r[5]), gsm: text(r[6]).replace(/\.0$/, ''), dia: text(r[7]), colour: text(r[8]), orderB: kg(r[9]), orderR: kg(r[10]), inB: kg(r[11]), inR: kg(r[12]), outB: kg(r[13]), outR: kg(r[14]), stockB: kg(r[15]), stockR: kg(r[16]), location: text(r[17]), excess: kg(r[19]), cutLeft: kg(r[20]) }));
    }
  }
  return out.length ? [{ kind: 'FABRIC_STOCK', part: '', date, rows: out }] : [];
};
const knitting = (b: Book): Piece[] => {
  const out: any[] = []; let date = '';
  for (const n of b.names) {
    const month = monthIn(n), advance = /^advance/i.test(n.trim()), collar = /collar/i.test(n); if (!month && !advance && !collar) continue;
    const rows = b.rows(n), top = headAt(rows, /^job/i, /knit/i, /deliver/i); if (top < 0) continue; const d = dayIn(rows, top); if (d > date) date = d;
    let had = { buyer: '', job: '' };
    for (const r of rows.slice(top + 1)) {
      if (/total/i.test(`${text(r[0])} ${text(r[1])}`)) continue; if (text(r[1])) had = { buyer: text(r[0]) || had.buyer, job: text(r[1]).replace(/\.0$/, '') };
      const order = kg(r[12]); if (!had.job || !text(r[8]) || !order) continue;
      out.push(trim({ month, ...had, key: firstJob(had.job), count: text(r[2]), countType: text(r[3]), brand: text(r[4]), lot: text(r[5]).replace(/\.0$/, ''), gsm: text(r[6]).replace(/\.0$/, ''), colour: text(r[7]), fabric: text(r[8]), mcDia: text(r[9]), dia: text(r[10]).replace(/\.0$/, ''), factory: text(r[11]), order, made: kg(r[14]), delToday: kg(r[13]), delivered: kg(r[16]), stock: kg(r[18]), fos: day(r[19]), start: day(r[20]), end: day(r[21]), done: day(r[22]), remarks: text(r[23]).slice(0, 200), season: text(r[24]), ship: day(r[25]), slot: text(r[26]).replace(/\.0$/, '') }));
    }
  }
  return out.length ? [{ kind: 'KNITTING', part: '', date, rows: out }] : [];
};

// ---------- sewing ----------
const mis = (b: Book): Piece[] => daySheets(b).flatMap(([n, date]) => {
  const rows = b.rows(n); if (!rows.slice(0, 3).some((r) => /daily mis/i.test(text(r[0])))) return [];
  const second = rows.findIndex((r, i) => i > 20 && /^line$/i.test(text(r[1])) && /style/i.test(text(r[2]))); if (second < 0) return [];
  const io = new Map<string, any>();
  for (const r of rows.slice(second + 1, second + 90)) { const l = text(r[1]).toUpperCase().replace(/\s+/g, ''); if (l && real(r[4]) + real(r[6]) + real(r[8]) + real(r[11]) + real(r[12]) > 0) io.set(l, { order: int(r[4]), ttlIn: int(r[6]), ttlOut: int(r[8]), wip: int(r[10]), today: int(r[11]), out: int(r[12]) }); }
  let floor = ''; const out: any[] = [];
  for (const r of rows.slice(4, second - 2)) {
    const f = text(r[0]).match(/^sewing-?\s*0?([123])$/i); if (f) floor = `Sewing-0${f[1]}`; const line = text(r[1]).toUpperCase().replace(/\s+/g, ''); if (!line || !floor || /TOTAL|AVE/.test(line)) continue;
    const made = real(r[38]), people = real(r[3]), job = text(r[17]); if (!people || !jobKeys(job).length) continue;
    out.push(trim({ floor, line, job, start: day(r[18]), smv: Math.round(real(r[2]) * 100) / 100, people: Math.round(people), op: Math.round(real(r[4])), hel: Math.round(real(r[5])), fin: Math.round(real(r[6])), hours: real(r[8]), ot: (real(r[9]) ? num(r[10]) : 0) + (real(r[11]) ? num(r[12]) : 0) + (real(r[13]) ? num(r[14]) : 0), otMin: Math.round(num(r[9]) * num(r[10]) + num(r[11]) * num(r[12]) + num(r[13]) * num(r[14])) * 60, spent: Math.round(real(r[15])), spentAll: Math.round(real(r[16])), tgtPct: Math.round(num(r[20]) * 1000) / 10, tph: Math.round(real(r[21])), tgt: Math.round(real(r[22])), hour: Array.from({ length: 15 }, (_, k) => Math.round(real(r[23 + k]))), made: Math.round(made), cum: Math.round(real(r[39])), eff: Math.round(num(r[40]) * 1000) / 10, effAll: Math.round(num(r[41]) * 1000) / 10, prodMin: Math.round(real(r[44])), prodMinAll: Math.round(real(r[45])), remarks: text(r[47]), ...io.get(line) }));
  }
  return out.length ? [{ kind: 'MIS' as const, part: date, date, rows: out }] : [];
});
const bulletin = (b: Book, today: string): Piece[] => {
  const n = b.names.find((x) => /^summary$/i.test(x.trim())); if (!n) return []; const rows = b.rows(n); if (!has(rows[0], /^line/i, /^job/i, /actual smv/i)) return []; const from = addDays(today, -500), last = new Map<string, any>();
  for (const r of rows.slice(1)) { const on = day(r[5]), smv = Math.round(num(r[8]) * 100) / 100; if (on && on < from) continue; for (const key of jobKeys(r[2])) if (smv > 0.5 && smv < 120) last.set(key, trim({ key, style: text(r[3]).replace(/\.0$/, ''), line: text(r[0]), item: text(r[4]), on, machines: int(r[7]), smv, tgt: int(r[9]), cutSmv: Math.round(num(r[12]) * 100) / 100, planSmv: Math.round(num(r[14]) * 100) / 100 })); }
  return last.size ? [{ kind: 'BULLETIN', part: '', date: '', rows: [...last.values()] }] : [];
};

// ---------- shipment ----------
const exports_ = (b: Book): Piece[] => {
  const out: any[] = [];
  for (const [n, date] of daySheets(b)) {
    const rows = b.rows(n), top = headAt(rows, /^export/i, /^style/i, /shipment/i); if (top < 0) continue; let buyer = '', style = '', challan = '';
    for (const r of rows.slice(top + 1)) {
      const t = (v: unknown, had: string) => { const x = text(v).replace(/\.0$/, ''); return !x || /^["”“']+$/.test(x) || /^do$/i.test(x) ? had : x; }, qty = int(r[5]), po = text(r[4]).replace(/\.0$/, '');
      if (!day(r[0]) || !qty || /total/i.test(text(r[3]))) { if (text(r[2]) && !qty) buyer = text(r[2]); continue; }
      style = t(r[3], style); challan = t(r[1], challan); out.push(trim({ date: day(r[0]) || date, buyer: t(r[2], buyer), style, po, qty, cartons: int(r[6]), mode: text(r[7]).toUpperCase(), challan }));
    }
  }
  const last = out.map((x) => x.date).sort().pop(); return last ? [{ kind: 'EXPORT', part: last.slice(0, 7), date: last, rows: out }] : [];
};

// ---------- quality ----------
const defects = (heads: Row, r: Row, from: number, to: number) => { const out: { name: string; qty: number }[] = []; for (let c = from; c <= to; c++) { const q = Math.round(real(r[c])); if (q && text(heads[c])) out.push({ name: text(heads[c]), qty: q }); } return out; };
const eachLine = (rows: Row[], from: number, put: (floor: string, line: string, r: Row) => void) => { let floor = ''; for (const r of rows.slice(from)) { if (/total/i.test(`${text(r[0])} ${text(r[1])}`)) continue; if (text(r[0])) floor = text(r[0]); if (/^(sewing|shift)/i.test(floor) && text(r[1])) put(floor, text(r[1]).toUpperCase().replace(/\s+/g, ''), r); } };
const quality = (b: Book): Piece[] => {
  const days = daySheets(b); if (!days.length) return []; const sample = b.rows(days[days.length - 1][0]), title = sample.slice(0, 6).flat().map(text).join(' ').toLowerCase();
  const kind: Kind | '' = /stitching feed ?back|cutting qty/.test(title) && /rectif/.test(title) ? 'CUT_FEEDBACK' : /needle/.test(title) && /(broken|change)/.test(title) && !/skip/.test(title) ? 'NEEDLE' : /oql/.test(title) ? 'OQL' : /audit/.test(title) && /(lot|inspected)/.test(title) ? 'LINE_AUDIT' : /broken stitch/.test(title) && /defective/.test(title) && !/audit|oql/.test(title) ? 'END_LINE' : ''; if (!kind) return [];
  return days.flatMap(([n, date]) => {
    const rows = b.rows(n), out: any[] = [], heads = rows.slice(0, 6).find((r) => r.filter((c) => /stitch|fault|shad|stain|reject/i.test(text(c))).length >= 3) || [];
    eachLine(rows, 3, (floor, line, r) => {
      if ((kind === 'END_LINE' || kind === 'OQL') && real(r[28])) out.push({ floor, line, checked: Math.round(num(r[28])), defective: Math.round(real(r[29])), total: Math.round(real(r[25])), defects: defects(heads, r, 2, 24) });
      if (kind === 'LINE_AUDIT' && real(r[5])) out.push(trim({ floor, line, buyer: text(r[2]), style: text(r[3]).replace(/\.0$/, ''), lot: int(r[4]), checked: int(r[5]), total: int(r[6]), pass: int(r[9]), fail: int(r[10]) }));
      if (kind === 'NEEDLE' && real(r[2])) out.push(trim({ floor, line, machines: Math.round(num(r[2])), changed: Math.round(real(r[3])), broken: Math.round(real(r[5])), missing: Math.round(real(r[7])) }));
      if (kind === 'CUT_FEEDBACK' && firstJob(r[3])) out.push(trim({ floor, line, buyer: text(r[2]), key: firstJob(r[3]), style: text(r[4]).replace(/\.0$/, ''), lot: int(r[5]), total: Math.round(real(r[20])), fixed: Math.round(real(r[21])), checked: Math.round(real(r[23])), defective: Math.round(real(r[24])), defects: defects(heads, r, 6, 19) }));
    });
    return out.length ? [{ kind, part: date, date, rows: out }] : [];
  });
};
const samples = (b: Book, _t: string, buffer: Buffer): Piece[] => {
  const sheets = b.names.map((n) => [n, sheetName(n)] as const).filter((x) => x[1]); if (!sheets.length) return [];
  const last = sheets.map((x) => x[1]!.month).sort().pop()!, dated = openBook(buffer, true), rows = sheets.filter((x) => x[1]!.month === last).flatMap(([n, s]) => sheetRows(dated.rows(n), s!.category, s!.month));
  return rows.length ? [{ kind: 'SAMPLES', part: '', date: '', rows, extra: { month: last } }] : [];
};

// ---------- quota of the sub-brands ----------
const cell = (v: unknown) => (text(v) === '' ? undefined : int(v)); // an empty cell is no limit, 0 is "none allowed"
const quota = (b: Book): Piece[] => {
  for (const n of [...b.names].reverse()) { // an older table is kept on a hidden sheet before the one in use
    if (/\bold\b/i.test(n)) continue; const rows = b.rows(n), top = headAt(rows, /monthly sales quota/i); if (top < 0 || !rows.slice(0, top).some((r) => has(r, /buyer wise quota/i))) continue;
    const heads = [...(rows[top + 1] || [])].map((v, c) => text(v) || text(rows[top][c])), col = (w: RegExp) => heads.findIndex((h) => w.test(h)), at = { qty: rows[top].findIndex((v) => /monthly sales quota/i.test(text(v))), dev: col(/offer/i), sms: col(/^sms/i), other: col(/^others/i) };
    let team = '', leaders = '', buyers: string[] = []; const out: any[] = [];
    for (const r of rows.slice(top + 1)) {
      if (/^total/i.test(text(r[0]))) break; const head = text(r[0]).match(/^(team\s*\d+)\s*(.*)$/i); if (head) { team = head[1]; leaders = head[2]; buyers = []; }
      let name = text(r[1]); if (!name) continue; let leader = leaders;
      // "(name)- Name It- NOOS": the leader of the team who runs this line stands before it.
      const own = name.match(/^([a-z]+)\s*-\s*(.+)$/i); if (own && leaders.toLowerCase().split(/[\s,]+/).includes(own[1].toLowerCase())) { leader = own[1]; name = own[2]; }
      buyers = buyersIn(name).length ? buyersIn(name) : buyers; // "Girl Dep-222" goes on with the buyer above it
      out.push({ team, leader, name, buyers, monthQty: cell(r[at.qty]), dev: cell(r[at.dev]), sms: cell(r[at.sms]), other: cell(r[at.other]) });
    }
    return out.length ? [{ kind: 'QUOTA', part: '', date: rows.slice(0, top).flatMap((r) => r.map(day)).filter(Boolean).sort().pop() || '', rows: out }] : [];
  }
  return [];
};
/** The newest sheet: confirmed pieces of every sub-brand and month, the sales target, and below them the orders that are promised without a PO. */
const orderSummary = (b: Book): Piece[] => {
  const sheets = b.names.filter((n) => /^summary\b/i.test(n.trim()) && day(n)).sort((x, y) => day(y).localeCompare(day(x))); if (!sheets.length) return [];
  const rows = b.rows(sheets[0]), cells = new Map<string, any>(), out: any[] = [], put = (name: string, month: string, f: 'projected' | 'confirmed', v: number) => { if (!v) return; const k = `${month}|${name.toLowerCase()}`, x = cells.get(k) || { name, month }; x[f] = (x[f] || 0) + v; cells.set(k, x); };
  if (!rows.slice(0, 4).some((r) => has(r, /buyer wise order summary/i))) return [];
  let part: 'confirmed' | 'projected' = 'confirmed', months: [number, string][] = [];
  for (const r of rows) {
    const name = text(r[0]), found: [number, string][] = []; for (let c = 1; c < r.length && !/total/i.test(text(r[c])); c++) { const m = typeof r[c] === 'string' ? monthIn(r[c]) : ''; if (m) found.push([c, m]); }
    if (found.length >= 2) { months = found; continue; }
    if (/^projected quantity/i.test(name)) { if (/confirmed/i.test(name)) { part = 'projected'; months = []; } continue; }
    if (/^sales target/i.test(name)) { for (const [c, month] of months) if (int(r[c])) out.push({ month, target: int(r[c]) }); continue; }
    if (!name || !months.length || /^(month total|sales balance|buyer|checked)/i.test(name)) { if (part === 'projected' && /^month total$/i.test(name)) break; continue; }
    for (const [c, month] of months) put(name, month, part, int(r[c]));
  }
  out.push(...cells.values()); return cells.size ? [{ kind: 'ORDER_SUMMARY', part: '', date: day(sheets[0]), rows: out }] : [];
};

const READERS: ((b: Book, today: string, buffer: Buffer) => Piece[])[] = [tna, tnaMonths, execution, sizeSet, trimsStatus, cutting, print, printEmb, samples, exports_, mis, quality, fabricStock, knitting, linePlan, bulletin, quota, orderSummary, fabric];
/** Every report of a workbook, or nothing when it is not one of ours. */
export function readFactoryFile(buffer: Buffer, today: string): Piece[] {
  const b = openBook(buffer);
  for (const read of READERS) { const out = read(b, today, buffer); if (out.length) return out; }
  return [];
}
export { colourKey };
