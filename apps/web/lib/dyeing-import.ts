/** Reads the "Finish Fabric Plan & Execution Status" workbook: one sheet per month (June'26), two heading rows, one row per job and colour. */
const T = (v: unknown) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return /^#[A-Z]+[/!?0A-Z]*$/.test(t) ? '' : t; };
const code = (v: unknown) => T(v).replace(/\.0$/, '');
/** A cell may hold a sum that was typed by hand: 226+15. */
const N = (v: unknown) => { const n = typeof v === 'number' ? v : T(v).replace(/,/g, '').split('+').reduce((a, x) => a + Number(x), 0); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** June'26 → 2026-06. */
export function monthOf(sheet: string) { const m = sheet.trim().match(/^([A-Za-z]{3})[a-z]*\W*(\d{2}|\d{4})$/), i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1; return i < 0 ? null : `${m![2].length === 2 ? `20${m![2]}` : m![2]}-${String(i + 1).padStart(2, '0')}`; }
/** First date of a cell. A cell with several dates (12-09-2026+14.09) also gives its text. */
export function dates(v: unknown): [string, string] {
  if (v instanceof Date) return v.getFullYear() < 2000 ? ['', ''] : [new Date(v.getTime() + 12 * 3600_000).toISOString().slice(0, 10), ''];
  const t = T(v), m = t.match(/(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2}(?!\d))/);
  if (!m) return [/^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : '', ''];
  const d = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return Number.isNaN(Date.parse(d)) ? ['', ''] : [d, m[0] === t ? '' : t];
}
const PROCESS: [RegExp, string][] = [[/^aop/, 'aop'], [/^peach\s*\/\s*brush/, 'brush'], [/^peach/, 'peach'], [/^brush/, 'brush'], [/^s[h]?[e]?[a]?ring|^shear/, 'shear'], [/^singe/, 'singe'], [/^finishing/, 'fin']];
type Cols = Record<string, number>;
/** Column of every value, by the group heading (Dyeing Details) and the heading under it (Send Qty). */
export function columnsOf(groups: unknown[], heads: unknown[]): Cols {
  const col: Cols = {}, put = (k: string, i: number) => { if (col[k] === undefined) col[k] = i; };
  let g = '';
  for (let i = 0; i < Math.max(groups.length, heads.length); i++) {
    if (T(groups[i])) g = T(groups[i]).toLowerCase();
    const h = T(heads[i]).toLowerCase(); if (!h) continue;
    if (i < 8) { for (const [re, k] of [[/^buyer/, 'b'], [/^job/, 'j'], [/^style/, 'st'], [/^additional/, 'ap'], [/^gsm/, 'gsm'], [/^width|^dia/, 'dia'], [/^colou?r/, 'c'], [/^fabric/, 'f']] as [RegExp, string][]) if (re.test(h)) put(k, i); continue; }
    if (/^delivery pending|^total balance|^balance %/.test(h)) continue;
    if (/^brand/.test(h)) { put('br', i); continue; } if (/^merch/.test(h)) { put('mr', i); continue; } if (/^remark/.test(h)) { put('rm', i); continue; } if (/^slot/.test(h)) { col.sl = i; continue; }
    const part = /^body/.test(h) ? 'b' : /^l\W*rib/.test(h) ? 'l' : /^s\W*jersey/.test(h) ? 's' : /^total/.test(h) ? 't' : '';
    const proc = PROCESS.find(([re]) => re.test(g))?.[1];
    if (/^order/.test(g)) { if (part) put(`r${part}`, i); }
    else if (/^knitting/.test(g) || /^grey|^greige/.test(g)) { if (part && part !== 't') put(`g${part}`, i); }
    else if (/^t\W*a/.test(g) && col.df === undefined) { if (/^start/.test(h)) put('ks', i); if (/^end/.test(h)) put('ke', i); }
    else if (/^t\W*a/.test(g)) { if (/^aop/.test(h)) put(/end/.test(h) ? 'tae' : 'tas', i); else if (/^start/.test(h)) put('tps', i); else if (/^end/.test(h)) put('tpe', i); }
    else if (/^dyeing/.test(g)) { if (/^factory/.test(h)) put('df', i); else if (/^batch/.test(h)) put('bn', i); else if (/^dyeing date/.test(h)) put('dd', i); else if (/^send date/.test(h)) put('sd', i); else if (/^send/.test(h)) put('sq', i); else if (/rece?i?v|recv/.test(h)) put('rd', i); else if (part) put(`d${part}`, i); }
    else if (proc) { const k = /^factory/.test(h) ? 0 : /^send date/.test(h) ? 1 : /^send/.test(h) ? 3 : /^rec\w* date/.test(h) ? 4 : /^rec/.test(h) ? 6 : /^balance/.test(h) ? 7 : -1; if (k >= 0) put(`${proc}.${k}`, i); }
    else if (/^actual/.test(g)) { if (/^start/.test(h)) put('as', i); if (/^end/.test(h)) put('ae', i); }
    else if (/^delivered/.test(g)) { if (/^challan/.test(h)) put(`ch${['1', '2', '3'].find((n) => col[`ch${n}`] === undefined)}`, i); else if (part) put(`v${part}`, i); }
  }
  return col;
}
export type ReportLine = Record<string, any>;
export function sheetLines(rows: unknown[][], month: string): ReportLine[] {
  const at = rows.findIndex((r) => /^buyer$/i.test(T(r?.[0])) && /^job/i.test(T(r?.[1])) && r.some((c) => /^colou?r$/i.test(T(c))));
  if (at < 1) return [];
  const g = [at - 1, at - 2].find((i) => i >= 0 && (rows[i] || []).some((c) => /^dyeing details/i.test(T(c)))); if (g === undefined) return [];
  const col = columnsOf(rows[g], rows[at]), cell = (r: unknown[], k: string) => (col[k] === undefined ? undefined : r[col[k]]), out: ReportLine[] = [];
  for (const r of rows.slice(at + 1)) {
    const b = T(cell(r, 'b')), j = code(cell(r, 'j')), c = T(cell(r, 'c')); if (/^dyeing factory/i.test(b)) break; // the factory's own totals start here
    if (!b || !j || !c) continue;
    const x: ReportLine = { m: month, b, j }, unit = T(cell(r, 'rb')).toUpperCase(), item = /^(YDS|PCS|YARDS?|PC|SET)$/.test(unit);
    const put = (k: string, v: string | number) => { if (v !== '' && v !== 0) x[k] = v; }, day = (k: string, raw?: string) => { const [d, t] = dates(cell(r, k)); put(k, d); if (raw && d) put(raw, t); };
    put('st', T(cell(r, 'st'))); put('ap', T(cell(r, 'ap'))); put('gsm', code(cell(r, 'gsm'))); put('dia', code(cell(r, 'dia')));
    if (item) { x.it = c; x.iq = N(cell(r, 'f')); x.iu = unit; } else { x.c = c; put('f', T(cell(r, 'f'))); for (const k of ['rb', 'rl', 'rs', 'rt', 'gb', 'gl', 'gs']) put(k, N(cell(r, k))); put('df', T(cell(r, 'df'))); }
    day('ks'); day('ke'); put('bn', code(cell(r, 'bn'))); day('dd', 'ddr'); day('sd', 'sdr'); put('sq', N(cell(r, 'sq'))); day('rd', 'rdr'); for (const k of ['db', 'dl', 'ds', 'dt']) put(k, N(cell(r, k)));
    for (const k of ['aop', 'peach', 'brush', 'shear', 'singe', 'fin']) {
      const v = (i: number) => cell(r, `${k}.${i}`), [sd, sr] = dates(v(1)), [rd, rr] = dates(v(4)), sent = N(v(3)), back = N(v(6));
      if (T(v(0)) || sent || back) x[k] = [T(v(0)), sd, sr, sent, rd, rr, back, N(v(7))];
    }
    for (const k of ['tps', 'tpe', 'tas', 'tae', 'as', 'ae']) day(k);
    put('ch', ['ch1', 'ch2', 'ch3'].map((k) => code(cell(r, k))).filter(Boolean).join(' / ')); for (const k of ['vb', 'vl', 'vs', 'vt']) put(k, N(cell(r, k)));
    put('br', T(cell(r, 'br'))); put('mr', T(cell(r, 'mr'))); put('rm', T(cell(r, 'rm'))); x.sl = code(cell(r, 'sl')) || '1';
    if (x.c || x.it) out.push(x);
  }
  return out;
}
export type DyeingBook = { date: string; lines: ReportLine[]; months: string[] };
type Sheets = { names: string[]; rows: (name: string) => unknown[][] };
/** The date is on the Summary sheet after "Update", or above the headings of a month. */
export function readBook({ names, rows }: Sheets): DyeingBook {
  const lines: ReportLine[] = [], months: string[] = []; let date = '';
  for (const n of names) {
    const month = monthOf(n); if (!month && !/^summary$/i.test(n.trim())) continue;
    const r = rows(n);
    if (!month) { for (const x of r.slice(0, 8)) if ((x || []).some((c) => /^update/i.test(T(c)))) date = (x || []).map((c) => dates(c)[0]).find(Boolean) || date; continue; }
    const l = sheetLines(r, month); if (l.length) { lines.push(...l); months.push(month); }
    if (!date) date = (r[0] || []).map((c) => dates(c)[0]).find(Boolean) || '';
  }
  if (!lines.length) throw new Error("The file needs month sheets (June'26) with the headings of the Finish Fabric Plan & Execution report");
  return { date, lines, months: [...new Set(months)].sort() };
}
export async function readDyeingFile(file: File) {
  const XLSX = await import('xlsx'), book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  return readBook({ names: book.SheetNames, rows: (n) => XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true }) as unknown[][] });
}
