/** The bars of a page's charts, made the same way in every section. */
import { fmtNum } from './format';
import { weekName, weekOf } from './week';

type Tone = 'red' | 'amber' | 'green' | 'blue';
export type Bar = { id: string; name: string; parts: [number, Tone][]; value: string; sub: string };
type HasJob = { jobNo?: string | null; styleId?: string | null };
export const jobsText = (n: number) => `${fmtNum(n)} ${n === 1 ? 'job' : 'jobs'}`;
/** One bar per name, the longest first. What does not fit in `top` stands together in the last bar, so the bars always add up to the figure of the page. A bar without an id cannot be clicked. */
export function barsBy<T extends HasJob>(rows: T[], key: (r: T) => string | null | undefined, parts: [Tone, (r: T) => number][], o: { unit?: string; none?: string; top?: number; keep?: string; name?: (id: string) => string; /** `id` for dates; a list of ids for the order of the work */ sort?: 'size' | 'id' | string[]; sub?: (rows: T[]) => string; rest?: (n: number) => string } = {}): Bar[] {
  const { unit = 'pcs', none = 'Not set', top = 7, keep = '', name = (id) => id, sort = 'size', sub = (l) => jobsText(new Set(l.map((r) => r.jobNo || r.styleId)).size), rest: others = (n) => (n === 1 ? '1 other' : `${n} others`) } = o;
  const by = new Map<string, T[]>(); for (const r of rows) { if (parts.reduce((n, [, f]) => n + f(r), 0) <= 0) continue; const k = key(r) || '', l = by.get(k); if (l) l.push(r); else by.set(k, [r]); }
  const bar = (id: string, text: string, l: T[]) => { const p = parts.map(([tone, f]): [number, Tone] => [l.reduce((n, r) => n + f(r), 0), tone]), total = p.reduce((n, [v]) => n + v, 0); return { id, name: text, parts: p, value: `${fmtNum(Math.round(total))}${unit ? ` ${total === 1 && /^(jobs|styles)$/.test(unit) ? unit.slice(0, -1) : unit}` : ''}`, sub: sub(l), total }; };
  const named = [...by].filter(([k]) => k).map(([k, l]) => bar(k, name(k), l)).sort((a, b) => (Array.isArray(sort) ? sort.indexOf(a.id) - sort.indexOf(b.id) : sort === 'id' ? a.id.localeCompare(b.id) : b.total - a.total));
  // the picked one stays in sight, also when it is small
  // one name too many is shown as itself, not as "1 others"
  const shown = named.length > top + 1 ? named.filter((b, i) => i < top || b.id === keep) : named, rest = named.filter((b) => !shown.includes(b));
  return [...shown, ...(rest.length ? [bar('', others(rest.length), rest.flatMap((b) => by.get(b.id)!))] : []), ...(by.has('') ? [bar('', none, by.get('')!)] : [])].map(({ total: _, ...b }) => b);
}
/** Work by shipment week. What is past its ship date stands in one red bar in front. `red`: a coming job that is in danger. */
export function weekBars<T extends HasJob>(rows: T[], ship: (r: T) => string | null | undefined, left: (r: T) => number, today: string, o: { keep?: string; unit?: string; /** weeks that stand on their own */ top?: number; sub?: (rows: T[]) => string; red?: (r: T) => boolean } = {}): Bar[] {
  const { red = () => false, keep = '', ...rest } = o, past = (r: T) => !!ship(r) && ship(r)! < today;
  return [...barsBy(rows.filter(past), () => '', [['red', left]], { ...rest, none: 'Date passed' }), ...barsBy(rows.filter((r) => !past(r)), (r) => (ship(r) ? weekOf(ship(r)!) : ''), [['blue', (r) => (red(r) ? 0 : left(r))], ['red', (r) => (red(r) ? left(r) : 0)]], { ...rest, sort: 'id', top: rest.top ?? 6, keep, name: weekName, none: 'No ship date', rest: (n) => (n === 1 ? '1 later week' : `${n} later weeks`) })];
}
