/** The bars of a page's charts, made the same way in every section. */
import { fmtNum } from './format';

type Tone = 'red' | 'amber' | 'green' | 'blue';
export type Bar = { id: string; name: string; parts: [number, Tone][]; value: string; sub: string };
type HasJob = { jobNo?: string | null; styleId?: string | null };
export const jobsText = (n: number) => `${fmtNum(n)} ${n === 1 ? 'job' : 'jobs'}`;
/** One bar per name, the longest first. What does not fit in `top` stands together in the last bar, so the bars always add up to the figure of the page. A bar without an id cannot be clicked. */
export function barsBy<T extends HasJob>(rows: T[], key: (r: T) => string | null | undefined, parts: [Tone, (r: T) => number][], o: { unit?: string; none?: string; top?: number; keep?: string; name?: (id: string) => string; sort?: 'size' | 'id'; sub?: (rows: T[]) => string; rest?: (n: number) => string } = {}): Bar[] {
  const { unit = 'pcs', none = 'Not set', top = 7, keep = '', name = (id) => id, sort = 'size', sub = (l) => jobsText(new Set(l.map((r) => r.jobNo || r.styleId)).size), rest: others = (n) => `${n} others` } = o;
  const by = new Map<string, T[]>(); for (const r of rows) { if (parts.reduce((n, [, f]) => n + f(r), 0) <= 0) continue; const k = key(r) || '', l = by.get(k); if (l) l.push(r); else by.set(k, [r]); }
  const bar = (id: string, text: string, l: T[]) => { const p = parts.map(([tone, f]): [number, Tone] => [l.reduce((n, r) => n + f(r), 0), tone]), total = p.reduce((n, [v]) => n + v, 0); return { id, name: text, parts: p, value: `${fmtNum(Math.round(total))}${unit ? ` ${unit}` : ''}`, sub: sub(l), total }; };
  const named = [...by].filter(([k]) => k).map(([k, l]) => bar(k, name(k), l)).sort((a, b) => (sort === 'id' ? a.id.localeCompare(b.id) : b.total - a.total));
  // the picked one stays in sight, also when it is small
  const shown = named.length > top ? named.filter((b, i) => i < top || b.id === keep) : named, rest = named.filter((b) => !shown.includes(b));
  return [...shown, ...(rest.length ? [bar('', others(rest.length), rest.flatMap((b) => by.get(b.id)!))] : []), ...(by.has('') ? [bar('', none, by.get('')!)] : [])].map(({ total: _, ...b }) => b);
}
