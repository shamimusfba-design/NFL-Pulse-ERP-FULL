import * as XLSX from 'xlsx';
import { isValidJobNo, normalizeJobNo } from '../master-cleaner';
import { dayOf } from './excel.rules';

/** The factory's own operation bulletin (one file per job) and its SMV data bank. Only the layout is read here; nothing is saved. */
export type SheetOperation = { operation: string; machineType: string; smv: number; manpower: number; code: string; note: string };
export type SheetBulletin = {
  sheet: string; jobNo: string; styles: string[]; buyer: string; item: string; line: string; fabric: string; quantity: number | null; date: string | null; changeover: number | null;
  smv: number; efficiency: number | null; operator: number; helper: number; finishing: number; machines: { machineType: string; qty: number }[]; operations: SheetOperation[]; notes: string[];
  /** set: the file contradicts itself and is not saved */
  problem: string;
  preparedBy: string;
  /** a model bulletin of the CM chart: the number of its garment, or empty when the file does not say it. No model belongs to a job. */
  standard?: string;
  /** other sheets of the same job, for the library */
  variants?: SheetBulletin[];
};
type Cell = { v: unknown; w: string };

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v: unknown) => { if (v === '' || v === null || v === undefined) return null; const x = Number(String(v).replace(/[,%]/g, '')); return Number.isFinite(x) ? x : null; };
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const word = (v: unknown) => text(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The value and the text that Excel shows: code 1.10 is stored as 1.1. */
function cells(ws: XLSX.WorkSheet): Cell[][] {
  const at = XLSX.utils.decode_range(ws['!ref'] || 'A1'), rows: Cell[][] = [];
  for (let r = 0; r <= Math.min(at.e.r, 3000); r++) { const row: Cell[] = []; for (let c = 0; c <= Math.min(at.e.c, 40); c++) { const x = ws[XLSX.utils.encode_cell({ r, c })]; row.push({ v: x?.v ?? '', w: text(x?.w ?? x?.v) }); } rows.push(row); }
  return rows;
}

/** Finishing work in the bulletin: iron, inspection and hand work after sewing. Everything else in the first table runs on a machine. */
const FINISHING = /^(ir|iron|q ?i|h ?w|hand ?work(er)?)$/;
export const isMachine = (type: string) => { const w = word(type); return !!w && w !== 'manual' && !FINISHING.test(w); };
/** SND, O/L and F/L are the bulletin's names of the common machines; blanks and case differ from file to file. */
const machineName = (v: unknown) => { const t = text(v).toUpperCase(); return /^[A-Z] ?\/ ?[A-Z]$/.test(t) ? t.replace(/ /g, '') : t; };
const refCode = (w: string) => (/^\d{1,3}\.\d{1,3}$/.test(w) ? w : '');

/** Machines by type: one for each operator, as the summary under the bulletin counts them, and one when the operator of another process also works on it. */
export function machinesOf(operations: { machineType: string; manpower: number }[]) {
  const m = new Map<string, number>(); for (const o of operations) if (isMachine(o.machineType)) m.set(o.machineType, (m.get(o.machineType) || 0) + o.manpower);
  return [...m].map(([machineType, qty]) => ({ machineType, qty: Math.max(1, Math.ceil(qty)) }));
}
const headAt = (rows: Cell[][], from: number) => rows.findIndex((r, i) => i >= from && r.some((c) => word(c.v).startsWith('process description')) && r.some((c) => word(c.v) === 'smv'));
/** In a model bulletin the number of the chart garment stands between "Buyer" and its name. */
const chartNo = (rows: Cell[][]) => { for (const r of rows) { const c = r.findIndex((x) => word(x.v) === 'buyer'); if (c >= 0) return r.slice(c + 1, c + 4).map((x) => x.w).find((w) => /^\d{1,2}$/.test(w)) || ''; } return ''; };
function label(rows: Cell[][], names: RegExp, skip?: RegExp): Cell | null {
  for (const row of rows) for (let c = 0; c < row.length; c++) {
    if (!names.test(word(row[c].v))) continue;
    // "Buyer | : | ONLY" and "Buyer | : ONLY" are both used; two cells further on, somebody's own notes begin.
    for (const x of row.slice(c + 1, c + 4)) if (x.w.replace(/^[:&\s]+/, '') && !skip?.test(x.w)) { const w = x.w.replace(/^[:\s]+/, ''); return { v: typeof x.v === 'string' ? w : x.v, w }; }
    return null;
  }
  return null;
}

function readSheet(name: string, ws: XLSX.WorkSheet): SheetBulletin | null {
  const rows = cells(ws), first = headAt(rows, 0); if (first < 0) return null;
  const top = rows.slice(0, first), notes: string[] = [], operations: SheetOperation[] = [];
  const id = label(top, /^(job|style)( style)?( no)?$|^job style no$/)?.w || '', [jobText, ...rest] = id.split('&').map(text), styles = rest.join('&').split(/[+,]/).map((s) => text(s.replace(/^[:&\s]+/, ''))).filter(Boolean);
  const second = headAt(rows, first + 1);
  const table = (from: number, to: number, manual: boolean) => {
    const head = rows[from].map((c) => word(c.v)), col = (re: RegExp) => head.findIndex((h) => re.test(h));
    const at = { name: col(/^process description/), smv: col(/^smv$/), machine: col(/^type of m c|^machine/), people: manual ? col(/^total h w/) : col(/^no of operator/), code: col(/^smv ref/), note: col(/^remarks?$/) };
    for (const r of rows.slice(from + 1, to)) {
      if (word(r[0]?.v) === 'total') return;
      const operation = r[at.name]?.w || '', smv = num(r[at.smv]?.v), get = (c: number) => (c >= 0 ? r[c]?.w || '' : '');
      if (!operation || !smv || smv <= 0) continue;
      const code = refCode(get(at.code)), bundle = /^bundle/i.test(operation);
      operations.push({ operation: bundle ? 'Bundle handling time' : operation.slice(0, 120), machineType: manual ? 'Manual' : bundle ? '' : machineName(r[at.machine]?.v).slice(0, 60), smv: round(smv, 4), manpower: Math.max(0, num(r[at.people]?.v) || 0), code: code && manual ? `H${code}` : code, note: (/^est/i.test(get(at.code)) ? ['Estimated', get(at.note)].filter(Boolean).join(', ') : get(at.note)).slice(0, 120) });
    }
  };
  table(first, second < 0 ? rows.length : second, false); if (second >= 0) table(second, rows.length, true);
  if (!operations.length) return null;
  const sum = (l: SheetOperation[], k: 'smv' | 'manpower') => l.reduce((a, o) => a + o[k], 0), hand = operations.filter((o) => o.machineType === 'Manual'), sew = operations.filter((o) => isMachine(o.machineType)), rest2 = operations.filter((o) => o.machineType !== 'Manual' && !isMachine(o.machineType));
  const typed = num(label(top, /^total smv$/)?.v), added = round(sum(operations, 'smv'), 4), people = num(label(top, /^total man ?power$/)?.v), counted = sum(operations, 'manpower');
  if (typed && Math.abs(typed - added) > 0.05) notes.push(`Total SMV in the file is ${round(typed, 2)}, its processes add up to ${round(added, 2)}`);
  if (people && Math.abs(people - counted) >= 1) notes.push(`Total manpower in the file is ${people}, its processes add up to ${counted}`);
  const change = top.flat().map((c) => text(c.v).match(/^c(?:hange)?\W*o(?:ver)?\W*time\D*(\d{1,3})/i)).find(Boolean), eff = num(label(top, /^target efficiency$/)?.v), operator = Math.round(sum(sew, 'manpower')), helper = Math.round(sum(hand, 'manpower'));
  const sign = rows.findIndex((r) => /^prepared by/.test(word(r[0]?.v))), name1 = sign >= 0 ? rows[sign + 1]?.[0]?.w || '' : '';
  const jobNo = isValidJobNo(jobText) ? normalizeJobNo(jobText) : '', no = chartNo(top), model = no || (!jobText && styles.length) ? { standard: no } : {};
  return {
    sheet: text(name), jobNo, styles, buyer: label(top, /^buyer$/, /^\d{1,2}$/)?.w || '', item: label(top, /^garments? description$/)?.w || '', line: label(top, /^line no$/)?.w || '', fabric: label(top, /^fabric description$/)?.w || '', quantity: num(label(top, /^order quantity/)?.v), date: dayOf(label(top, /^date$/)?.v)?.toISOString() || null, changeover: change ? Number(change[1]) : null,
    smv: added, efficiency: eff ? round(eff <= 2 ? eff * 100 : eff, 1) : null, operator, helper, finishing: Math.round(sum(rest2, 'manpower')), machines: machinesOf(sew), operations, notes, problem: '', preparedBy: /^section|technical/i.test(name1) ? '' : name1.slice(0, 80), ...model,
  };
}

const newest = (l: SheetBulletin[]) => l.find((s) => /revis|update/i.test(s.sheet)) || l.reduce((a, s) => ((s.date || '') > (a.date || '') ? s : a), l[0]);
const PART = /^(top|bottom|btm)\b/i;
/** Every job of a workbook once. A set of top and bottom is one bulletin; of other sheets of one job (solid and yarn dyed, first and revised) one is used and the rest are named. */
export function readBulletins(workbook: XLSX.WorkBook, fileName = ''): SheetBulletin[] {
  const base = text(fileName).replace(/\.(xlsx?|xlsm)$/i, ''), m = base.match(/#\s*([A-Za-z0-9./-]+)\s*&\s*([A-Za-z0-9./-]+)/), byFile = m && [m[1], m[2]].find((x) => isValidJobNo(x)), fileJob = byFile ? normalizeJobNo(byFile) : '';
  const read = workbook.SheetNames.map((n) => readSheet(n, workbook.Sheets[n])).filter((s): s is SheetBulletin => !!s), named = read.filter((s) => s.jobNo), out: SheetBulletin[] = [];
  const pool = named.length ? named : read.map((s) => ({ ...s, jobNo: fileJob })).filter((s) => s.jobNo);
  const models = read.filter((s) => s.standard !== undefined && (s.standard || (!byFile && !named.length)));
  if (models.length) {
    // Newest sheet first; the others stay beside it. A number at the end of the file name says the garment where the sheet does not.
    const use = newest(models), end = base.match(/[-\s](\d{1,2})\s*(?:(?:wo)?men|children|kids|update)?\s*$/i), standard = use.standard || (end && Number(end[1]) <= 40 ? end[1] : '');
    return [{ ...use, standard, styles: use.styles.length ? use.styles.slice(0, 1) : m ? [text(byFile === m[1] ? m[2] : m[1])] : [], variants: models.filter((s) => s !== use).slice(0, 5) }];
  }
  for (const jobNo of new Set(pool.map((s) => s.jobNo))) {
    const own = pool.filter((s) => s.jobNo === jobNo), parts = own.filter((s) => PART.test(s.sheet)), set = parts.length > 1 && new Set(parts.map((s) => s.sheet.match(PART)![1].toLowerCase())).size === parts.length;
    let use: SheetBulletin;
    if (set) {
      const total = (k: 'smv' | 'operator' | 'helper' | 'finishing') => round(parts.reduce((a, s) => a + s[k], 0)), machines = new Map<string, number>();
      for (const x of parts.flatMap((s) => s.machines)) machines.set(x.machineType, (machines.get(x.machineType) || 0) + x.qty);
      const effs = parts.map((s) => s.efficiency).filter((v): v is number => v !== null);
      use = { ...parts[0], sheet: parts.map((s) => s.sheet).join(' + '), item: [...new Set(parts.map((s) => s.item).filter(Boolean))].join(' + '), line: '', smv: total('smv'), operator: total('operator'), helper: total('helper'), finishing: total('finishing'), efficiency: effs.length ? Math.min(...effs) : null, changeover: Math.max(0, ...parts.map((s) => s.changeover || 0)) || null, machines: [...machines].map(([machineType, qty]) => ({ machineType, qty })), operations: parts.flatMap((s) => s.operations.map((o) => ({ ...o, operation: `${s.sheet}: ${o.operation}`.slice(0, 120) }))), notes: parts.flatMap((s) => s.notes) };
    } else {
      use = newest(own);
      const rest = own.filter((s) => s !== use); if (rest.length) use = { ...use, variants: rest.slice(0, 5), notes: [...use.notes, `Sheet ${use.sheet} is used, not ${rest.map((s) => `${s.sheet} (SMV ${round(s.smv, 2)})`).join(', ')}`] };
    }
    if (fileJob && fileJob !== jobNo && pool.every((s) => s.jobNo === jobNo)) use = { ...use, problem: `The file name says job ${fileJob}, the sheet says ${jobNo}` };
    if (!use.styles.length && m) use = { ...use, styles: [text(byFile === m[1] ? m[2] : m[1])] };
    out.push(use);
  }
  return out;
}

// ---------- SMV data bank ----------
export type BankRow = { code: string; part: 'SEWING' | 'HAND' | 'FINISHING'; groupName: string; operation: string; machineType: string; fabric: string; item: string; stitchLength: string; smv: number; estimated: boolean; studiedOn: string | null; remarks: string };
export const PART_PREFIX: Record<BankRow['part'], string> = { SEWING: '', HAND: 'H', FINISHING: 'F' };
const nice = (v: string) => { const t = text(v); return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t; };
/** Sewing, hand and finishing sheets of the factory's data bank. A code used twice keeps its first row; the others are counted as left out. */
export function readSmvBank(workbook: XLSX.WorkBook): { rows: BankRow[]; skipped: number; sheets: string[] } {
  const out = new Map<string, BankRow>(), sheets: string[] = []; let skipped = 0;
  for (const name of workbook.SheetNames) {
    const rows = cells(workbook.Sheets[name]), head = rows.findIndex((r) => r.some((c) => /^code ?no$/.test(word(c.v))) && r.some((c) => /^operation/.test(word(c.v))) && r.some((c) => /actual.*(smv|s m v)/.test(word(c.v)))); if (head < 0) continue;
    const heads = rows[head].map((c) => word(c.v)), title = rows.slice(0, head).flat().map((c) => word(c.v)).join(' '), col = (re: RegExp) => heads.findIndex((h) => re.test(h));
    if (/checking|quality/.test(title.replace(/data bank/g, ''))) continue; // inspection minutes are not sewing operations
    const at = { code: col(/^code ?no$/), op: col(/^operation/), machine: col(/^machine type|^m c type|^mac work type/), fabric: col(/^fabric type/), item: col(/^item$/), length: col(/^stitch length|^measure/), actual: col(/actual.*(smv|s m v)/), est: col(/^est (smv|s m v)$/), day: col(/last edition/), note: col(/^remarks?$/) };
    const part: BankRow['part'] = at.item >= 0 || /finish/.test(title) ? 'FINISHING' : /manual|hand/.test(title) || /hand/i.test(name) ? 'HAND' : 'SEWING'; sheets.push(text(name));
    let groupName = '', operation = '';
    for (const r of rows.slice(head + 1)) {
      const get = (c: number) => (c >= 0 ? r[c]?.w || '' : ''), shown = get(at.code), code = refCode(shown), sl = num(r[0]?.v);
      if (sl !== null && !code) { groupName = nice(shown || get(at.op)).replace(/ ?operation$/i, ''); operation = ''; continue; }
      if (get(at.op)) operation = nice(get(at.op)); else if (part !== 'FINISHING') operation = '';
      if (sl !== null && at.item >= 0 && get(at.op)) groupName = nice(get(at.op));
      const actual = num(r[at.actual]?.v), est = at.est >= 0 ? num(r[at.est]?.v) : null, smv = actual && actual > 0 ? actual : est && est > 0 ? est : null, op = operation || (part === 'FINISHING' ? groupName : '');
      if (!code) continue;
      const key = PART_PREFIX[part] + code; if (!smv || !op || out.has(key)) { skipped++; continue; }
      out.set(key, { code: key, part, groupName, operation: op.slice(0, 120), machineType: machineName(get(at.machine)).slice(0, 60), fabric: get(at.fabric).slice(0, 120), item: get(at.item).slice(0, 80), stitchLength: get(at.length).slice(0, 40), smv: round(smv), estimated: !(actual && actual > 0), studiedOn: at.day >= 0 ? dayOf(r[at.day]?.v)?.toISOString() || null : null, remarks: get(at.note).slice(0, 200) });
    }
  }
  return { rows: [...out.values()], skipped, sheets };
}
