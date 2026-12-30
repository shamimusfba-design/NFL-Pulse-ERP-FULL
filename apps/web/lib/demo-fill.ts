/** Demo mode only (demo-mode.ts): figures that no entry of the ERP can give yet, such as the orders of last year. A real figure always stands first. With Demo mode off, and on the factory's own server, nothing of it shows. */
import { demoMode } from './demo-mode';
import type { TimeLine } from './follow-tabs';
import type { DashRow } from './plan-dash';
import { addDays, daysBetween } from './planning';

/** The same text gives the same part (0 to 1) every time, so that nothing jumps when the page is read again. */
export function partOf(text: string) { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32; }
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0), near = (v: number, to: number) => Math.round(v / to) * to;

const SEASON = [0.95, 0.8, 0.85, 0.7, 0.9, 1.1, 1.2, 1.25, 1.05, 1.1, 0.95, 0.75];
export type OrderMonth = { m: string; now: number; last: number };
/** Last year when none of it is there, and the months of this year before the first one that was really entered. */
export function demoOrders(months: OrderMonth[], thisMonth: string) {
  if (demoMode() !== 'on') return months;
  const most = Math.max(0, ...months.map((x) => x.now)), real = months.filter((x) => x.now > most * 0.1), base = mean(real.map((x) => x.now)), noLast = !months.some((x) => x.last), first = real[0]?.m || '99';
  return months.map((x, i) => ({ ...x, last: noLast ? near(base * SEASON[i], 1000) : x.last, now: x.m < first && x.m <= thisMonth ? near(base * SEASON[i] * (0.92 + partOf(x.m) * 0.2), 1000) : x.now }));
}

export type ShipWeek = { w: string; sea: number; air: number };
/** The weeks before the first entered shipment, up to `count` weeks in all. */
export function demoWeeks(weeks: ShipWeek[], count = 10): ShipWeek[] {
  if (!weeks.length || demoMode() !== 'on') return weeks;
  const base = mean(weeks.map((x) => x.sea + x.air)), more = Math.max(0, count - weeks.length);
  return [...Array.from({ length: more }, (_, i) => { const w = addDays(weeks[0].w, -7 * (more - i)); const n = near(base * (0.75 + partOf(w) * 0.5), 100), air = partOf(`${w}air`) < 0.3 ? near(n * 0.06, 10) : 0; return { w, sea: n - air, air }; }), ...weeks];
}

/** Steps of which no job has a real last day. The T&A days are real, the days taken are not. */
export const DEMO_STEPS = ['knitting', 'dyeing', 'trims'];
export function demoTimes(lines: TimeLine[], jobs: DashRow[], key: (j: DashRow) => string, missing: string[]): TimeLine[] {
  if (demoMode() !== 'on') return lines;
  const days = new Map<string, number[]>();
  for (const j of jobs) for (const s of j.steps) if (missing.includes(s.key) && s.start) { const k = `${key(j)}|${s.key}`; days.set(k, [...(days.get(k) || []), Math.max(1, daysBetween(s.start, s.end) + 1)]); }
  return lines.map((l) => ({ ...l, steps: { ...l.steps, ...Object.fromEntries(missing.flatMap((k) => { const d = days.get(`${l.id}|${k}`); if (!d) return []; const given = mean(d), p = partOf(`${l.id}${k}`); return [[k, { n: 100, given, taken: given * (0.85 + p * 0.6), late: Math.round(5 + p * 40) }]]; })) } }));
}
