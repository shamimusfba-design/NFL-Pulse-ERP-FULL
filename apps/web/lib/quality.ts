/** Garment quality: figures of the quality screens. DHU = defects / checked from line checks only; OQL = defective / audited from audits only. */
export type CheckType = 'END_LINE' | 'IN_LINE' | 'AUDIT';
export const CHECK_NAME: Record<CheckType, string> = { END_LINE: 'End line', IN_LINE: 'In line', AUDIT: 'Final audit' };
type Job = { jobNo: string; buyer: string; styleNo: string; ccd: string | null; merchandiser: string | null };
export type Check = Job & {
  id: string; date: string; checkType: CheckType; styleId: string; color: string | null; lineId: string | null; lineName: string | null; floor: string | null; hour: number | null; lotQty: number | null;
  checkedQty: number; defectiveQty: number; totalDefects: number; defects: { name: string; qty: number }[]; result: 'PASS' | 'FAIL' | null; remarks: string | null;
  releasedAt: string | null; releaseNote: string | null; releasedByName: string | null; voidedAt: string | null; voidReason: string | null; createdByName: string | null;
};
export type Action = Partial<Job> & {
  id: string; refKey: string; kind: 'LINE' | 'AUDIT'; date: string; styleId: string | null; lineId: string | null; lineName: string | null; floor: string | null;
  cause: string; action: string; owner: string; dueDate: string; doneAt: string | null; doneNote: string | null; doneByName: string | null;
};
export type AuditLine = Job & { id: string; styleId: string; color: string; packed: number; shipped: number; stock: number; state: 'PASSED' | 'RELEASED' | 'FAILED' | 'NONE'; audits: number; failed: number; last: string | null; lastId: string | null; oql: number | null; releaseNote: string | null };
export type Limits = { dhu: number; oql: number };
export type QualityData = { limits: Limits; defects: string[]; /** kinds that come from NFL Live */ live: string[]; more: boolean; rows: Check[]; actions: Action[] };

const DAY = 86400_000, NO_DATE = 'none';
/** Monday of the shipment week. */
export const weekOf = (d: string | null | undefined) => { if (!d) return NO_DATE; const t = Date.parse(d.slice(0, 10)); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
export const weekEnd = (w: string) => new Date(Date.parse(w) + 6 * DAY).toISOString().slice(0, 10);
export const isWeek = (w: string) => w !== NO_DATE;

/** The two factories. Cutting, sewing, finishing and what they need belong to one of them; all other sections work for both. */
export const FACTORIES = ['NFL', 'NCL'];
export type QualityFilter = { factory: string; week: string; mr: string; buyer: string; floor: string; line: string; q: string };
export const NO_FILTER: QualityFilter = { factory: '', week: '', mr: '', buyer: '', floor: '', line: '', q: '' };
/** Filter of a page that was opened from a task or a link with ?q=48000. */
export const startFilter = (): QualityFilter => ({ ...NO_FILTER, q: typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('q') || '').slice(0, 80) });
export const isFiltered = (f: QualityFilter) => Object.values(f).some(Boolean);
/** Another factory has other floors and lines, so those two choices fall away. */
export const inFactory = (f: QualityFilter, factory: string): QualityFilter => ({ ...f, factory, floor: '', line: '' });
export type Filterable = Partial<Job> & { /** the factory of the plan */ factory?: string | null; floor?: string | null; lineId?: string | null; lineName?: string | null; color?: string | null };
/** The factory where the pieces are: the line or floor of the row, else the one of the plan. */
export const factoryOf = (r: Pick<Filterable, 'factory' | 'floor' | 'lineId'>) => (/^([A-Z]{2,5})\|/.exec(r.lineId || '') || /^([A-Z]{2,5}) · /.exec(r.floor || ''))?.[1] || r.factory || '';
const KEY: Record<Exclude<keyof QualityFilter, 'q'>, (r: Filterable) => string> = { factory: factoryOf, week: (r) => (r.jobNo ? weekOf(r.ccd) : ''), mr: (r) => r.merchandiser || '', buyer: (r) => r.buyer || '', floor: (r) => r.floor || '', line: (r) => r.lineId || '' };
const KEYS = Object.keys(KEY) as (keyof typeof KEY)[];
export function filterQuality<T extends Filterable>(rows: T[], f: QualityFilter, skip?: keyof QualityFilter): T[] {
  const on = KEYS.filter((k) => k !== skip && f[k]), words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!on.length && !words.length) return rows;
  return rows.filter((r) => on.every((k) => KEY[k](r) === f[k]) && (!words.length || (() => { const t = `${r.jobNo || ''} ${r.styleNo || ''} ${r.buyer || ''} ${r.color || ''} ${r.lineName || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })()));
}
/** Choices of one filter, given the other filters, so a choice never leads to an empty screen. */
export const choices = (rows: Filterable[], f: QualityFilter, key: keyof typeof KEY) => [...new Set([...filterQuality(rows, f, key).map(KEY[key]), f[key]])].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const total = (rows: Check[], k: 'checkedQty' | 'defectiveQty' | 'totalDefects') => rows.reduce((s, r) => s + r[k], 0);
export const isLine = (r: Check) => r.checkType !== 'AUDIT';
export const dhuOf = (rows: Check[]) => { const l = rows.filter(isLine); return pct(total(l, 'totalDefects'), total(l, 'checkedQty')); };
export const oqlOf = (rows: Check[]) => { const l = rows.filter((r) => !isLine(r)); return pct(total(l, 'defectiveQty'), total(l, 'checkedQty')); };
export const showPct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);

export type Tone = 'done' | 'mid' | 'due' | '';
/** DHU must stay below the limit. Amber starts at three quarters of it. */
export const dhuTone = (v: number | null, limit: number): Tone => (v === null ? '' : v >= limit ? 'due' : v >= limit * 0.75 ? 'mid' : 'done');
export const oqlTone = (v: number | null, limit: number): Tone => (v === null ? '' : v > limit ? 'due' : 'done');

export function topDefects(rows: Check[]) {
  const m = new Map<string, number>();
  for (const r of rows) for (const d of r.defects) m.set(d.name, (m.get(d.name) || 0) + d.qty);
  return [...m].sort((a, b) => b[1] - a[1]).map(([name, qty]) => ({ name, qty }));
}
const group = <T,>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };

export function kpis(rows: Check[], limits: Limits) {
  const line = rows.filter(isLine), audits = rows.filter((r) => !isLine(r));
  return { dhu: dhuOf(rows), oql: oqlOf(rows), checked: total(line, 'checkedQty'), defective: total(line, 'defectiveQty'), audits: audits.length, passed: audits.filter((r) => r.result === 'PASS').length, linesOver: byLine(rows).filter((l) => l.dhu !== null && l.dhu >= limits.dhu).length };
}
export function byLine(rows: Check[]) {
  return [...group(rows.filter((r) => isLine(r) && r.lineId), (r) => r.lineId!)].map(([lineId, list]) => ({
    lineId, line: list[0].lineName || '', floor: list[0].floor || '', checked: total(list, 'checkedQty'), dhu: dhuOf(list), top: topDefects(list)[0]?.name || '',
    jobs: [...new Map(list.map((r) => [r.styleId, r])).values()], hours: new Map([...group(list.filter((r) => r.hour), (r) => String(r.hour))].map(([h, l]) => [Number(h), dhuOf(l)!])),
  })).sort((a, b) => a.floor.localeCompare(b.floor) || a.line.localeCompare(b.line, undefined, { numeric: true }));
}
export const byJob = (rows: Check[]) => [...group(rows, (r) => r.styleId)].map(([styleId, list]) => {
  const audits = list.filter((r) => !isLine(r)).sort((a, b) => b.date.localeCompare(a.date));
  return { styleId, job: list[0], list, dhu: dhuOf(list), oql: oqlOf(list), checked: total(list.filter(isLine), 'checkedQty'), lines: [...new Set(list.flatMap((r) => (isLine(r) && r.lineName ? [r.lineName] : [])))], top: topDefects(list.filter(isLine)).slice(0, 3), audit: audits[0] || null };
}).sort((a, b) => (b.dhu ?? -1) - (a.dhu ?? -1));
export const trend = (rows: Check[]) => [...group(rows.filter(isLine), (r) => r.date)].sort((a, b) => a[0].localeCompare(b[0])).map(([date, l]) => ({ date, dhu: dhuOf(l) }));
export const byHour = (rows: Check[]) => [...group(rows.filter((r) => isLine(r) && r.hour), (r) => String(r.hour))].map(([h, l]) => ({ hour: Number(h), dhu: dhuOf(l) })).sort((a, b) => a.hour - b.hour);

export type FollowUp = Filterable & { refKey: string; kind: 'LINE' | 'AUDIT'; date: string; value: number | null; jobs: string[]; top: string; state: 'NEW' | 'OPEN' | 'LATE' | 'DONE'; action: Action | null };
/** What needs a corrective action: line-days at or above the DHU limit, and failed audits. An open action stays, however old it is. */
export function followUps(rows: Check[], actions: Action[], limits: Limits, today: string): FollowUp[] {
  const by = new Map(actions.map((a) => [a.refKey, a])), out = new Map<string, FollowUp>();
  const stateOf = (a?: Action | null) => (!a ? 'NEW' : a.doneAt ? 'DONE' : a.dueDate < today ? 'LATE' : 'OPEN');
  const add = (refKey: string, x: Omit<FollowUp, 'refKey' | 'state' | 'action'>) => out.set(refKey, { ...x, refKey, action: by.get(refKey) || null, state: stateOf(by.get(refKey)) });
  for (const [k, list] of group(rows.filter((r) => isLine(r) && r.lineId), (r) => `LINE|${r.date}|${r.lineId}`)) {
    const dhu = dhuOf(list), r = list[0], one = new Set(list.map((x) => x.styleId)).size === 1;
    if ((dhu !== null && dhu >= limits.dhu) || by.has(k)) add(k, { ...(one ? r : { buyer: r.buyer }), kind: 'LINE', date: r.date, lineId: r.lineId, lineName: r.lineName, floor: r.floor, color: null, value: dhu, jobs: [...new Set(list.map((x) => x.jobNo))], top: topDefects(list)[0]?.name || '' });
  }
  for (const r of rows) if (r.checkType === 'AUDIT' && r.result === 'FAIL') add(`AUDIT|${r.id}`, { ...r, kind: 'AUDIT', value: oqlOf([r]), jobs: [r.jobNo], top: topDefects([r])[0]?.name || '' });
  for (const a of actions) if (!out.has(a.refKey)) add(a.refKey, { ...a, kind: a.kind, date: a.date, value: null, jobs: a.jobNo ? [a.jobNo] : [], top: '' });
  const ORDER = { LATE: 0, NEW: 1, OPEN: 2, DONE: 3 };
  return [...out.values()].sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.date.localeCompare(a.date) || (b.value ?? 0) - (a.value ?? 0));
}

// ---------- Excel sheet of hourly checks ----------
const HEADERS: Record<string, string[]> = {
  date: ['date', 'check date'], jobNo: ['job', 'job no', 'job no.'], styleNo: ['style', 'style no', 'style no.'], color: ['colour', 'color'], line: ['line', 'line no', 'line no.'], hour: ['hour'], type: ['check', 'type', 'check type'],
  checkedQty: ['checked', 'checked qty', 'inspected', 'inspected qty', 'audited'], defectiveQty: ['defective', 'defective pcs', 'defective qty'], lotQty: ['lot', 'lot qty'], result: ['result'], remarks: ['remarks', 'remark'],
};
/** Columns that a factory sheet often has and that the ERP works out itself. */
const IGNORED = ['dhu', 'dhu%', 'dhu %', 'oql', 'oql%', 'oql %', 'total', 'total defects', 'total defect', 'buyer', 'sl', 'floor'];
export const SHEET_COLUMNS = ['Date', 'Job No', 'Style No', 'Colour', 'Line', 'Hour', 'Check', 'Checked', 'Defective', 'Lot', 'Remarks'];
const dateOf = (v: unknown) => {
  if (v instanceof Date) return new Date(v.getTime() + 12 * 3600_000).toISOString().slice(0, 10);
  const s = String(v ?? '').trim(), m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/); // 24.12.26 = day first
  return m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10);
};
/** One row per hour and line. Every other column is a defect with its number of defects. */
export function sheetToChecks(rows: unknown[][]) {
  const text = (v: unknown) => String(v ?? '').trim(), keyFor = (h: unknown) => Object.keys(HEADERS).find((k) => HEADERS[k].includes(text(h).toLowerCase()));
  const at = rows.findIndex((r) => { const keys = r.map(keyFor); return ['date', 'jobNo', 'checkedQty', 'defectiveQty'].every((k) => keys.includes(k)); });
  if (at < 0) throw new Error('The sheet needs the columns Date, Job No, Checked and Defective');
  const head = rows[at], keys = head.map(keyFor), problems: string[] = [];
  const checks = rows.slice(at + 1).map((r, i) => ({ r, n: at + i + 2 })).filter(({ r }) => r.some((c) => text(c))).map(({ r, n }) => {
    const c: Record<string, any> = { checkType: 'END_LINE', defects: [] };
    const whole = (v: unknown, name: string) => { const x = Number(text(v).replace(/,/g, '')); if (!Number.isInteger(x) || x < 0) problems.push(`Row ${n}: ${name} must be a whole number`); return x; };
    head.forEach((h, i) => {
      const k = keys[i], v = r[i], name = text(h);
      if (!text(v)) return;
      if (!k) { if (name && !IGNORED.includes(name.toLowerCase())) { const q = whole(v, name); if (q > 0) c.defects.push({ name, qty: q }); } return; }
      if (k === 'date') c.date = dateOf(v);
      else if (['checkedQty', 'defectiveQty', 'hour', 'lotQty'].includes(k)) c[k] = whole(v, name);
      else if (k === 'type') c.checkType = /audit|final/i.test(text(v)) ? 'AUDIT' : /^in/i.test(text(v)) ? 'IN_LINE' : 'END_LINE';
      else if (k === 'result') { if (/^f/i.test(text(v))) c.result = 'FAIL'; } else c[k] = text(v);
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '')) problems.push(`Row ${n}: the date is missing or wrong`);
    if (!c.jobNo) problems.push(`Row ${n}: Job No is empty`);
    if (c.checkedQty === undefined) problems.push(`Row ${n}: Checked is empty`);
    if (c.defectiveQty === undefined) c.defectiveQty = 0;
    return c;
  });
  if (problems.length) throw new Error(problems.slice(0, 10).join('. ') + (problems.length > 10 ? `. ${problems.length - 10} more` : ''));
  return checks;
}
