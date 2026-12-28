/** Execution summary: the jobs of one section against their T&A end date, by ten-day slot, buyer, merchandiser or factory. */
import { group, sum } from './cutting';
import { slotDays } from './planning';
import { slotName, slotOf as slotOfDay } from './ta';

export type SectionId = 'knitting' | 'dyeing' | 'cutting' | 'printing' | 'embroidery' | 'input' | 'sewing' | 'finishing' | 'shipment';
export const SECTIONS: [SectionId, string][] = [['knitting', 'Knitting'], ['dyeing', 'Dyeing'], ['cutting', 'Cutting'], ['printing', 'Printing'], ['embroidery', 'Embroidery'], ['input', 'Input'], ['sewing', 'Sewing'], ['finishing', 'Packing'], ['shipment', 'Shipment']];
export type ExecRow = { id: string; jobNo: string; buyer: string; merchandiser: string | null; styleNo: string | null; color: string | null; item: string | null; factory: string | null; plant?: string | null; due: string | null; order: number; made: number; doneOn: string | null; done: boolean; day: number; week: number };
export type ExecData = { section: SectionId; date: string; unit: 'kg' | 'pcs'; rows: ExecRow[] };

export const NO_SLOT = 'none';
/** "2026-12-2": the second slot of December (day 11 to 20). */
export const slotOf = (d: string | null) => (d ? slotOfDay(d) : NO_SLOT);
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthText = (m: string) => (m === NO_SLOT ? 'No T&A date' : `${MONTH[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`);
export const slotText = (s: string) => (s === NO_SLOT ? 'No T&A date' : slotName(s));

export type TaState = 'PASS' | 'LATE_DONE' | 'LATE' | 'OPEN' | 'DONE';
/** PASS and LATE_DONE: complete, in time or after the date. LATE: open and the date has passed. DONE: complete, but no day or no T&A date to compare. */
export const taState = (r: ExecRow, today: string): TaState => (r.done ? (r.due && r.doneOn ? (r.doneOn <= r.due ? 'PASS' : 'LATE_DONE') : 'DONE') : r.due && r.due < today ? 'LATE' : 'OPEN');
/** What is left of a job. More than ordered never hides what another job is short of. */
export const leftOf = (r: ExecRow) => (r.done ? 0 : Math.max(0, r.order - r.made));

export type ExecBy = 'slot' | 'month' | 'buyer' | 'mr' | 'factory';
export type ExecFilter = { q: string; /** NFL or NCL, for the floor sections; their `factory` is the floor */ plant: string; period: string; slot: string; buyer: string; mr: string; factory: string; state: string };
export const NO_EXEC: ExecFilter = { q: '', plant: '', period: 'now', slot: '', buyer: '', mr: '', factory: '', state: '' };
const KEY = { slot: (r: ExecRow) => slotOf(r.due), buyer: (r: ExecRow) => r.buyer, mr: (r: ExecRow) => r.merchandiser || '', factory: (r: ExecRow) => r.factory || '' };
/** "now": the T&A dates from this month on, and everything older that is still open. */
export const inPeriod = (r: ExecRow, period: string, today: string) => (period === 'all' ? true : period === 'now' ? !r.done || (!!r.due && r.due >= `${today.slice(0, 7)}-01`) : (r.due?.slice(0, 7) || NO_SLOT) === period);
export function cutExec(rows: ExecRow[], f: ExecFilter, today: string, skip?: keyof ExecFilter) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean), on = (['slot', 'buyer', 'mr', 'factory'] as const).filter((k) => k !== skip && f[k]);
  return rows.filter((r) => inPeriod(r, f.period, today) && (!f.plant || r.plant === f.plant) && on.every((k) => KEY[k](r) === f[k]) && (skip === 'state' || !f.state || taState(r, today) === f.state) && (!words.length || (() => { const t = `${r.jobNo} ${r.styleNo || ''} ${r.buyer} ${r.color || ''} ${r.item || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); })()));
}
export const execChoices = (rows: ExecRow[], f: ExecFilter, today: string, key: 'slot' | 'buyer' | 'mr' | 'factory') => [...new Set([...cutExec(rows, f, today, key).map(KEY[key]), f[key]])].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
export const execMonths = (rows: ExecRow[]) => [...new Set(rows.map((r) => r.due?.slice(0, 7) || NO_SLOT))].sort();

export type Summary = { id: string; jobs: number; complete: number; open: number; order: number; made: number; left: number; achieved: number | null; pass: number; late: number; passPct: number | null; day: number };
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
export function summary(id: string, l: ExecRow[], today: string): Summary {
  const s = l.map((r) => taState(r, today)), complete = l.filter((r) => r.done).length, order = sum(l, (r) => r.order), left = sum(l, leftOf), pass = s.filter((x) => x === 'PASS').length, late = s.filter((x) => x === 'LATE' || x === 'LATE_DONE').length;
  // Reports that count a total give no day: when most finished work has none, a share "in time" would only count the late rest.
  const blind = l.filter((r) => r.done && r.due && !r.doneOn).length > pass + s.filter((x) => x === 'LATE_DONE').length;
  return { id, jobs: l.length, complete, open: l.length - complete, order, made: sum(l, (r) => r.made), left, achieved: pct(order - left, order), pass, late, passPct: blind ? null : pct(pass, pass + late), day: sum(l, (r) => r.day) };
}
export function summaries(rows: ExecRow[], by: ExecBy, today: string): Summary[] {
  const key = by === 'month' ? (r: ExecRow) => r.due?.slice(0, 7) || NO_SLOT : KEY[by], l = [...group(rows, key)].map(([id, x]) => summary(id, x, today));
  return l.sort((a, b) => (by === 'slot' || by === 'month' ? a.id.localeCompare(b.id) : b.left - a.left || b.order - a.order));
}
/** What has to be made each day to finish this slot, or the chosen later one, in time (older open work included), against the average of the last seven days. */
export function pace(rows: ExecRow[], today: string, slot = '') {
  const now = slotOf(today), end = slotDays(slot && slot !== NO_SLOT && slot > now ? slot : now).to, days = Math.round((Date.parse(end) - Date.parse(today)) / 864e5) + 1, due = sum(rows.filter((r) => r.due && r.due <= end), leftOf);
  return { end, days, due, need: due / days, now: sum(rows, (r) => r.week) / 7 };
}
