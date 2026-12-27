/** The questions behind the one-click filters above the lists, the same on every page. */
import { LIMIT } from './limits';

const dayOf = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
/** From today up to so many days ahead. What is already past is late, not soon. */
export const isSoon = (d: string | null | undefined, today: string, days: number) => !!d && d >= today && d <= dayOf(today, days);
export const isPast = (d: string | null | undefined, today: string) => !!d && d < today;
/** Fabric in the store against what the job needs. A job without a fabric quantity is neither in nor due. */
export const fabricIn = (pct: number | null | undefined) => typeof pct === 'number' && pct >= LIMIT.doneShare;
export const fabricDue = (pct: number | null | undefined) => typeof pct === 'number' && pct < LIMIT.doneShare;
/** A step that does not reach the order yet: fabric and trims are only waited for until then. */
export const notDone = (made: number, qty: number) => made < (qty * LIMIT.doneShare) / 100;
export const trimsDue = (t: { items: number; inHouse: number } | null | undefined) => !!t && t.items > 0 && t.inHouse < t.items;

export type QuickTone = 'red' | 'amber' | 'blue' | 'green' | null;
export type Quick<T> = { key: string; label: string; /** red: late or stopped, amber: due soon or waiting, blue: running, green: ready or done */ tone: QuickTone; test: (row: T) => boolean; /** what a card of the page counts, for a click on the card; without a button of its own */ card?: boolean };
export type QuickCount = { rows: number; jobs: number };

const jobOf = (r: unknown): unknown => { const x = r as { jobNo?: string; styleId?: string }; return x.jobNo || x.styleId; };
/** Counted with the same test that filters the list, on the rows the column filters leave. */
export const quickCount = <T>(rows: T[], q: Quick<T>): QuickCount => { const l = rows.filter(q.test); return { rows: l.length, jobs: new Set(l.map(jobOf).filter(Boolean)).size }; };
/** What the list holds: the rows of the picked button; without one, the rows the page shows by itself. */
export const quickRows = <T>(rows: T[], quick: Quick<T>[] | undefined, pick: string, base?: (row: T) => boolean): T[] => {
  const on = quick?.find((q) => q.key === pick), test = on ? on.test : base;
  return test ? rows.filter(test) : rows;
};
/** A button for a status that the list already has, in the words and the colour of that status. */
export const statusQuick = <T>(map: Record<string, [label: string, tone: QuickTone]>, of: (row: T) => string | null, keys: readonly string[]): Quick<T>[] => keys.map((key) => ({ key, label: map[key][0], tone: map[key][1], test: (row) => of(row) === key }));
