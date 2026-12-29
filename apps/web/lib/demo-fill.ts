/** Made-up figures for places that still have no entry, so that a page shows how it will look. Each is marked "Demo" on the page, is never added to a real figure, and goes away as soon as the real one is entered. */
import type { TimeLine } from './follow-tabs';
import type { DashRow, TrimsState } from './plan-dash';
import { addDays, daysBetween } from './planning';
import type { QuotaReport } from './quota';

/** The same text gives the same part (0 to 1) every time, so that nothing jumps when the page is read again. */
export function partOf(text: string) { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32; }
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0), near = (v: number, to: number) => Math.round(v / to) * to;

/** The nearer the ship date, the more trims are in house. */
export function demoTrims(id: string, ccd: string | null, today: string): Exclude<TrimsState, 'NONE'> {
  const left = ccd ? daysBetween(today, ccd) : 60, p = partOf(`${id}trims`), inHouse = left < 30 ? 0.8 : left < 60 ? 0.45 : 0.15;
  return p < inHouse ? 'IN' : p < inHouse + (1 - inHouse) * 0.75 ? 'ORDERED' : 'DUE';
}

const SEASON = [0.95, 0.8, 0.85, 0.7, 0.9, 1.1, 1.2, 1.25, 1.05, 1.1, 0.95, 0.75];
export type OrderMonth = { m: string; now: number; last: number };
/** Last year when none of it is there, and the months of this year before the first one that was really entered. */
export function demoOrders(months: OrderMonth[], thisMonth: string) {
  const most = Math.max(0, ...months.map((x) => x.now)), real = months.filter((x) => x.now > most * 0.1), base = mean(real.map((x) => x.now)), noLast = !months.some((x) => x.last), first = real[0]?.m || '99';
  return months.map((x, i) => ({ ...x, lastDemo: noLast ? near(base * SEASON[i], 1000) : 0, nowDemo: x.m < first && x.m <= thisMonth ? near(base * SEASON[i] * (0.92 + partOf(x.m) * 0.2), 1000) : 0 }));
}

export type ShipWeek = { w: string; sea: number; air: number };
/** The weeks before the first entered shipment, up to `count` weeks in all. */
export function demoWeeks(weeks: ShipWeek[], count = 10): (ShipWeek & { demo: number })[] {
  if (!weeks.length) return [];
  const base = mean(weeks.map((x) => x.sea + x.air)), more = Math.max(0, count - weeks.length);
  return [...Array.from({ length: more }, (_, i) => { const w = addDays(weeks[0].w, -7 * (more - i)); return { w, sea: 0, air: 0, demo: near(base * (0.75 + partOf(w) * 0.5), 100) }; }), ...weeks.map((x) => ({ ...x, demo: 0 }))];
}

/** Bulk quota only while not one sub-brand has any: a sub-brand without a quota beside others that have one is left as it is. */
export const noQuota = (d: QuotaReport) => d.rows.length > 0 && d.rows.every((r) => r.monthQty === null && Object.values(r.months).every((c) => c.quota === null));
export function demoQuota(d: QuotaReport): QuotaReport {
  return { ...d, rows: d.rows.map((r) => { const base = Math.max(...Object.values(r.months).map((c) => c.ordered), 0) || 40000 + partOf(r.id) * 80000, quota = Math.max(5000, near(base * (0.9 + partOf(`${r.id}q`) * 0.3), 5000)); return { ...r, months: Object.fromEntries(Object.entries(r.months).map(([m, c]) => [m, { ...c, quota }])) }; }) };
}

/** Steps of which no job has a real last day. The T&A days are real, the days taken are not. */
export const DEMO_STEPS = ['knitting', 'dyeing', 'trims'];
export function demoTimes(lines: TimeLine[], jobs: DashRow[], key: (j: DashRow) => string, missing: string[]): TimeLine[] {
  const days = new Map<string, number[]>();
  for (const j of jobs) for (const s of j.steps) if (missing.includes(s.key) && s.start) { const k = `${key(j)}|${s.key}`; days.set(k, [...(days.get(k) || []), Math.max(1, daysBetween(s.start, s.end) + 1)]); }
  return lines.map((l) => ({ ...l, steps: { ...l.steps, ...Object.fromEntries(missing.flatMap((k) => { const d = days.get(`${l.id}|${k}`); if (!d) return []; const given = mean(d), p = partOf(`${l.id}${k}`); return [[k, { n: 100, given, taken: given * (0.85 + p * 0.6), late: Math.round(5 + p * 40) }]]; })) } }));
}

/** Factories outside for print and embroidery, with jobs that are not real either. */
export function demoOutside(section: string, today: string) {
  return Array.from({ length: 12 }, (_, i) => {
    const p = partOf(`${section}${i}`), given = near(2000 + p * 9000, 100), sent = i % 4 === 3 ? 0 : near(given * (0.6 + p * 0.4), 100), received = i % 3 === 0 ? sent : near(sent * p * 0.8, 100);
    return { section, id: null, jobNo: `DEMO-${101 + i}`, buyer: 'Demo', styleNo: '', ccd: addDays(today, 30 + i * 3), factory: `Demo factory ${(i % 3) + 1}`, given, sent, received, due: addDays(today, i * 3 - 7), order: true };
  });
}
