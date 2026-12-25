/** Figures of the IE floor screens. The server cuts every line-day into jobs; here the pieces are only added up, then divided once. */
import type { Filterable } from './quality';
import { LIMIT } from './limits';

export type JobInfo = { jobNo: string; buyer: string; styleNo: string; orderQty: number; ccd: string | null; merchandiser: string | null; smv: number | null; smvOk: boolean; manpower: number | null; efficiency: number | null; machines: number | null };
type Place = { key: string; line: string; floor: string };
export type Slice = Place & {
  date: string; styleId: string | null; jobText: string | null; output: number; hours: Record<string, number>; smv: number | null; earned: number | null; available: number | null; overtime: number;
  target: number; due: number; hasTarget: boolean; people: number | null; source: 'LIVE' | 'MIS';
};
export type Stop = Place & { id: string; date: string; detail: boolean; hour: number | null; type: string; minutes: number | null; people: number | null; lost: number; styleId: string | null; machine: string | null; waiting: number | null; repair: number | null; responsible: string | null; remarks: string | null; by: string | null; voidedAt: string | null; voidReason: string | null };
export type Change = Place & { id: string; date: string; styleId: string | null; jobText: string | null; previousJob: string | null; smv: number; standard: number | null; actual: number; start: string | null; firstGood: string | null; reason: string | null; responsible: string | null; by: string | null; voidedAt: string | null; voidReason: string | null };
export type PlanRow = { id: string; date: string; key: string; styleId: string | null; jobNo: string; smv: number; efficiency: number; hours: number; balance: number | null; perHour: number; target: number; by: string | null };
export type PeopleRow = { date: string; key: string; operators: number; helpers: number; finishing: number; overtimePeople: number | null; workedHours: number | null; counted: number };
export type Setting = { countHelpers: boolean; countFinishing: boolean; normalHours: number; shortBelow: number; shortFactor: number; stopTypes: string[] };
export type Rule = { minSmv: number; maxSmv: number | null; standardMin: number };
export type IeData = { today: string; from: string; to: string; setting: Setting; rules: Rule[]; jobs: Record<string, JobInfo>; suggest: { key: string; styleId: string; wip: number }[]; lastMis: string | null; lines: (Place & { factory: string })[]; days: Slice[]; people: PeopleRow[]; plans: PlanRow[]; stops: Stop[]; changes: Change[] };

/** A row with its job facts, in the shape that the shared filter reads. */
export type Joined<T> = T & Filterable & { jobNo: string; buyer: string; styleNo: string; ccd: string | null; merchandiser: string | null; smvOk: boolean };
export function join<T extends Place & { styleId: string | null; jobText?: string | null }>(rows: T[], jobs: IeData['jobs']): Joined<T>[] {
  return rows.map((r) => { const j = r.styleId ? jobs[r.styleId] : undefined; return { ...r, lineId: r.key, lineName: r.line, jobNo: j?.jobNo || r.jobText || '', buyer: j?.buyer || (r as { buyer?: string | null }).buyer || '', styleNo: j?.styleNo || '', ccd: j?.ccd || null, merchandiser: j?.merchandiser || null, smvOk: j?.smvOk ?? false }; });
}

const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
export const group = <T,>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const lineDay = (r: { date: string; key: string }) => `${r.date}#${r.key}`;

export function totals(rows: Slice[]) {
  const known = rows.filter((r) => r.earned !== null && r.available), planned = rows.filter((r) => r.hasTarget), earned = sum(known, (r) => r.earned!), available = sum(known, (r) => r.available!), pieces = sum(known, (r) => r.output);
  // Output of a line without a target would push the achievement up, so only planned line-days are compared.
  return {
    output: sum(rows, (r) => r.output), target: sum(planned, (r) => r.target), due: sum(planned, (r) => r.due), achievement: pct(sum(planned.filter((r) => r.due || r.output), (r) => r.output), sum(planned, (r) => r.due)),
    earned, available, efficiency: pct(earned, available), smv: pieces ? Math.round((earned / pieces) * 100) / 100 : null, overtime: sum(rows, (r) => r.overtime) / 60,
    people: sum([...group(rows, lineDay).values()], (l) => Math.max(0, ...l.map((r) => r.people || 0))) / Math.max(1, new Set(rows.map((r) => r.date)).size), lines: new Set(rows.filter((r) => r.output > 0).map((r) => r.key)).size,
  };
}
export type Totals = ReturnType<typeof totals>;
export type Tone = 'done' | 'mid' | 'due' | '';
/** The line colours of the factory's floor screens: 100% of the target due is green, from 80% amber, below it red. */
export const toneOf = (achievement: number | null): Tone => (achievement === null ? '' : achievement >= LIMIT.lineGreen ? 'done' : achievement >= LIMIT.lineAmber ? 'mid' : 'due');
export const showPct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);

type Row = Joined<Slice>;
/** One tile per line. The small boxes are the hours of a single day, or the days of a longer period. */
export function byLine(rows: Row[], plans: PlanRow[]) {
  const perHour = new Map(plans.map((p) => [`${p.date}#${p.key}#${p.styleId}`, p.perHour])), days = [...new Set(rows.map((r) => r.date))].sort(), single = days.length <= 1;
  return [...group(rows, (r) => r.key)].map(([key, list]) => {
    const boxes: { label: string; title: string; tone: Tone }[] = [];
    if (single) for (const h of [...new Set(list.flatMap((r) => Object.keys(r.hours).map(Number)))].sort((a, b) => a - b)) {
      const here = list.filter((r) => r.hours[h]), qty = sum(here, (r) => r.hours[h]), goal = Math.max(0, ...here.map((r) => perHour.get(`${r.date}#${key}#${r.styleId}`) || 0));
      boxes.push({ label: String(h), title: `Hour ${h}: ${qty}${goal ? ` of ${goal}` : ''}`, tone: toneOf(goal ? (qty / goal) * 100 : null) });
    } else for (const d of days.slice(-10)) { const a = totals(list.filter((r) => r.date === d)).achievement; boxes.push({ label: d.slice(8), title: `${d}: ${showPct(a)}`, tone: toneOf(a) }); }
    return { key, line: list[0].line, floor: list[0].floor, total: totals(list), boxes, jobs: [...new Map(list.filter((r) => r.jobNo).map((r) => [r.styleId || r.jobNo, r])).values()] };
  }).sort((a, b) => a.floor.localeCompare(b.floor) || a.line.localeCompare(b.line, undefined, { numeric: true }));
}
export const byJob = (rows: Row[], stops: Joined<Stop>[]) => [...group(rows.filter((r) => r.jobNo), (r) => r.styleId || r.jobNo)].map(([id, list]) => ({
  id, job: list[0], total: totals(list), lines: [...new Set(list.map((r) => r.line))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), lost: sum(counted(stops).filter((s) => (s.styleId || s.jobNo) === id), (s) => s.lost),
})).sort((a, b) => (a.total.achievement ?? 999) - (b.total.achievement ?? 999) || b.total.output - a.total.output);
export const byDay = (rows: Slice[]) => [...group(rows, (r) => r.date)].sort((a, b) => a[0].localeCompare(b[0])).map(([date, l]) => ({ date, ...totals(l) }));
export const byFloor = (rows: Slice[]) => [...group(rows, (r) => r.floor)].sort((a, b) => a[0].localeCompare(b[0])).map(([floor, l]) => ({ floor, ...totals(l) }));

/** Stoppages that count. The machine sheet of the NPT workbook only explains minutes that are already in it. */
export const counted = <T extends Stop>(stops: T[]) => stops.filter((s) => !s.voidedAt && !s.detail);
export const topReasons = (stops: Stop[]) => [...group(counted(stops), (s) => s.type)].map(([name, l]) => ({ name, lost: Math.round(sum(l, (s) => s.lost)), times: l.length })).sort((a, b) => b.lost - a.lost);

export type ToDo = { id: string; kind: 'PEOPLE' | 'TARGET' | 'SMV' | 'CHANGE'; date: string; key: string; line: string; floor: string; styleId: string | null; text: string };
export const TODO_NAME: Record<ToDo['kind'], string> = { PEOPLE: 'People not entered', TARGET: 'No target', SMV: 'SMV not confirmed', CHANGE: 'Changeover not entered' };
/** A line that sews a job it did not sew on its working day before had a changeover. */
export function newJobs(rows: Row[]) {
  const out: (Row & { before: string })[] = [];
  for (const list of group(rows.filter((r) => r.source === 'LIVE' && r.output > 0 && r.styleId), (r) => r.key).values()) {
    const days = [...group(list, (r) => r.date)].sort((a, b) => a[0].localeCompare(b[0]));
    days.forEach(([, today], i) => { if (!i) return; const before = days[i - 1][1]; for (const r of today) if (!before.some((b) => b.styleId === r.styleId)) out.push({ ...r, before: [...new Set(before.map((b) => b.jobNo))].join(', ') }); });
  }
  return out;
}
export function toDo(rows: Row[], people: PeopleRow[], changes: Change[]): ToDo[] {
  const has = new Set(people.map(lineDay)), entered = new Set(changes.filter((c) => !c.voidedAt).map((c) => `${lineDay(c)}#${c.styleId}`)), out: ToDo[] = [];
  const add = (kind: ToDo['kind'], r: Row, text: string, one = '') => { const id = `${kind}|${lineDay(r)}|${one}`; if (!out.some((t) => t.id === id)) out.push({ id, kind, date: r.date, key: r.key, line: r.line, floor: r.floor, styleId: r.styleId, text }); };
  for (const r of rows) if (r.source === 'LIVE' && r.output > 0) {
    if (!has.has(lineDay(r))) add('PEOPLE', r, r.people ? 'Planned people are used' : 'No efficiency without it');
    if (!r.hasTarget) add('TARGET', r, r.jobNo);
    if (!r.smvOk) add('SMV', r, `${r.jobNo}${r.smv ? ` · ${r.smv}` : ' · none'}`, r.styleId || '');
  }
  for (const r of newJobs(rows)) if (!entered.has(`${lineDay(r)}#${r.styleId}`)) add('CHANGE', r, `${r.before} to ${r.jobNo}`, r.styleId || '');
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.line.localeCompare(b.line, undefined, { numeric: true }));
}

/** The same rule as the server (apps/api/src/ie/floor.rules.ts), for the figures shown while typing. */
export const peopleOf = (p: { operators: number; helpers: number; finishing: number }, s: Setting) => p.operators + (s.countHelpers ? p.helpers : 0) + (s.countFinishing ? p.finishing : 0);
export function planTarget(p: { smv: number; people: number; efficiency: number; hours: number; balance: number }, s: Setting) {
  const factor = p.balance && p.balance < s.shortBelow ? s.shortFactor : 1, smv = p.smv * factor, perHour = smv > 0 && p.people > 0 && p.efficiency > 0 ? Math.floor((p.people * 60 * p.efficiency) / 100 / smv + 1e-9) : 0, full = Math.floor(perHour * p.hours);
  return { factor, perHour, target: p.balance ? Math.min(full, p.balance) : full };
}
export const standardFor = (smv: number | null, rules: Rule[]) => (smv ? [...rules].sort((a, b) => a.minSmv - b.minSmv).find((r) => r.maxSmv === null || smv <= r.maxSmv)?.standardMin ?? null : null);

// ---------- bulletin ----------
export type Operation = { operation: string; machineType: string; smv: number; manpower: number; /** SMV data bank */ code?: string; note?: string };
export type BankOperation = { id: string; code: string; part: 'SEWING' | 'HAND' | 'FINISHING'; groupName: string; operation: string; machineType: string; fabric: string; item: string; stitchLength: string; smv: number; estimated: boolean; studiedOn: string | null; remarks: string; by: string | null; used: number; average: number | null };
/** Iron, inspection and hand work need people, not a sewing machine. */
export const isMachine = (type: string) => { const t = type.toLowerCase().replace(/[^a-z]+/g, ' ').trim(); return !!t && !/^(ir|q ?i|h ?w)$|manual|helper|iron|hand ?work/.test(t); };
/** Operations of the data bank for what was typed: a code first, then every word of the text. */
export function findOperations(bank: BankOperation[], typed: string, take = 8) {
  const q = typed.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean); if (!words.length) return [];
  const byCode = bank.filter((o) => o.code.toLowerCase() === q || (/\d/.test(q) && o.code.toLowerCase().startsWith(q))), text = (o: BankOperation) => `${o.operation} ${o.machineType} ${o.fabric} ${o.item} ${o.groupName}`.toLowerCase();
  return [...new Set([...byCode.sort((a, b) => Number(b.code.toLowerCase() === q) - Number(a.code.toLowerCase() === q)), ...bank.filter((o) => words.every((w) => text(o).includes(w)))])].slice(0, take);
}
export type Bulletin = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; orderQty: number; ccd: string | null; merchandiser: string | null; item: string | null; image: string | null; line: string | null; start: string | null; status: 'RELEASED' | 'DRAFT' | 'MISSING'; wait: number | null; steps: Record<string, string> | null;
  smv: number | null; operator: number | null; helper: number; finishing: number; manpower: number | null; machineQty: number | null; machines: { machineType: string; qty: number }[]; operations: Operation[]; efficiency: number | null; hours: number | null; dailyTarget: number | null; revision: number | null; releasedAt: string | null; by: string | null; sampleCollected: boolean; remarks: string | null; file: string | null;
};
/** Line balance: the slowest operation decides how many pieces an hour gives. */
export function balance(ops: Operation[]) {
  const list = ops.filter((o) => o.smv > 0 && o.manpower > 0), cycle = list.map((o) => o.smv / o.manpower), slowest = Math.max(0, ...cycle), people = sum(list, (o) => o.manpower), smv = sum(ops, (o) => o.smv || 0);
  return { smv: Math.round(smv * 1000) / 1000, people, slow: slowest ? list[cycle.indexOf(slowest)] : null, perHour: slowest ? Math.floor(60 / slowest + 1e-9) : null, balance: slowest && ops.every((o) => o.manpower > 0 || (o.smv > 0 && !o.machineType.trim() && o.operation.toLowerCase().startsWith('bundle'))) ? pct(sum(list, (o) => o.smv), slowest * people) : null };
}
