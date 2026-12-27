import { Entry, figuresOf } from '../dyeing/dyeing.rules';
import { Needs, Process } from '../production/production.rules';

/** Production status of a job (no database): what every section has done and what is left, for the job and for each of its colours. */
export const FABRIC_STEPS = ['aop', 'peach', 'brush'] as const;
/** Section of the page ← the process whose good pieces are its work. Print and embroidery are done when the pieces are back. */
export const FLOOR_STEPS = { cut: 'CUT', print: 'PRINT_RECEIVE', emb: 'EMB_RECEIVE', sew: 'SEW', pack: 'PACK', ship: 'SHIP' } as const satisfies Record<string, Process>;
type Floor = keyof typeof FLOOR_STEPS;
/** `cut` is done, `cutBal` is left. A figure that nobody has entered, or that does not belong to the job, is not there: never a zero that looks like a fact. */
export type Figures = Partial<Record<string, number>>;
export type StatusInput = {
  qty: number; needs: Needs; /** kg of the CAD, for a job without a dyeing line */ fabricRequired: number;
  order: { color: string; qty: number }[];
  made: { color: string; process: string; qty: number }[];
  knit: { color: string; order: number; made: number }[];
  dye: { color: string; line: any; entries: Entry[] }[];
};
const keyOf = (c: string) => c.trim().toLowerCase().replace(/\s+/g, ' ');
/** The line of an imported job whose report names no colour. */
export const isAll = (c: string) => /^all colou?rs?$/i.test(c.trim());
const left = (need: number, done: number) => Math.max(0, Math.round(need - done));

export function statusOf(x: StatusInput) {
  const colours = new Map<string, { color: string; qty: number; fig: Figures }>(), at = (color: string) => { const k = keyOf(color || ''), c = colours.get(k) || { color: color || 'No colour', qty: 0, fig: {} }; colours.set(k, c); return c; };
  const total: Figures = {}, plus = (f: Figures, k: string, v: number) => { f[k] = (f[k] || 0) + v; };
  for (const o of x.order) at(o.color).qty += o.qty;
  const known = new Set(x.order.filter((o) => o.qty > 0).map((o) => keyOf(o.color)));

  for (const k of x.knit) for (const f of [at(k.color).fig, total]) { plus(f, 'knitOrder', k.order); plus(f, 'knit', k.made); }
  for (const d of x.dye) { const g = figuresOf(d.line, d.entries); for (const f of [at(d.color).fig, total]) { plus(f, 'fabric', g.required); plus(f, 'dye', g.dyed); plus(f, 'dlv', g.delivered); for (const p of FABRIC_STEPS) if (g.process[p]) { plus(f, p, g.process[p].back); plus(f, `${p}Need`, g.process[p].sent || g.required); } } }
  for (const f of [total, ...[...colours.values()].map((c) => c.fig)]) {
    if (f.knitOrder !== undefined) f.knitBal = left(f.knitOrder, f.knit!);
    if (f.fabric !== undefined) { f.dyeBal = left(f.fabric, f.dye!); f.dlvBal = left(f.fabric, f.dlv!); }
    for (const p of FABRIC_STEPS) if (f[p] !== undefined) { f[`${p}Bal`] = left(f[`${p}Need`]!, f[p]!); delete f[`${p}Need`]; }
  }
  if (total.fabric === undefined && x.fabricRequired > 0) total.fabric = x.fabricRequired;

  for (const [name, process] of Object.entries(FLOOR_STEPS) as [Floor, Process][]) {
    const own = x.made.filter((m) => m.process === process && m.qty);
    if ((name === 'print' && !x.needs.print && !own.length) || (name === 'emb' && !x.needs.emb && !own.length)) continue;
    const done = own.reduce((n, m) => n + m.qty, 0); total[name] = done; total[`${name}Bal`] = left(x.qty, done);
    // Pieces entered under a colour that the order does not have: what is left of each colour is then not known.
    const split = own.every((m) => known.has(keyOf(m.color)));
    for (const m of own) plus(at(m.color).fig, name, m.qty);
    if (split) for (const c of colours.values()) if (c.qty > 0) { c.fig[name] ||= 0; c.fig[`${name}Bal`] = left(c.qty, c.fig[name]!); }
  }
  const round = (f: Figures) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Math.round(v!)])) as Figures;
  const rows = [...colours.values()].filter((c) => c.qty > 0 || Object.values(c.fig).some(Boolean)).map((c) => ({ ...round(c.fig), color: c.color, qty: c.qty }) as { color: string; qty: number } & Record<string, any>);
  return { total: round(total), colours: rows, /** how many colours the order names */ count: new Set(x.order.filter((o) => o.qty > 0 && !isAll(o.color)).map((o) => keyOf(o.color))).size };
}
