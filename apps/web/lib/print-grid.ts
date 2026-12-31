import type { PartRow } from './garment-parts';

export type Kind = { type: string; /** colours of the artwork in this type; null: not said */ clr: number | null };
/** One part of one garment colour, print and embroidery side by side. */
export type Line = { part: string; note: string; pcs: number | null; print: Kind[]; emb: Kind[] };
/** The lines of every garment colour. A job without colours has the one name ''. */
export type Grid = Record<string, Line[]>;
export const namesOf = (colours: string[]) => (colours.length ? colours : ['']);

/** The saved rows by garment colour. Pieces typed for several colours together are shared out by the colours' quantities, so the sum stays. */
export function toGrid(rows: PartRow[], colours: string[], qty: Record<string, number> = {}): Grid {
  const names = namesOf(colours), grid: Grid = Object.fromEntries(names.map((c) => [c, []]));
  for (const r of rows) {
    const on = r.colors.length ? names.filter((c) => r.colors.includes(c)) : names, all = on.reduce((a, c) => a + (qty[c] || 1), 0), k = r.kind === 'PRINT' ? 'print' : 'emb'; let left = r.pcs || 0;
    on.forEach((c, i) => {
      const pcs = r.pcs ? (i === on.length - 1 ? left : Math.round((r.pcs * (qty[c] || 1)) / all)) : null; left -= pcs || 0;
      // The same type twice on a part is a second artwork: it gets its own line.
      let line = grid[c].find((l) => l.part === r.part && l.note === r.note && l.pcs === pcs && !l[k].some((x) => x.type === r.type));
      if (!line) { line = { part: r.part, note: r.note, pcs, print: [], emb: [] }; grid[c].push(line); }
      line[k].push({ type: r.type, clr: r.clr });
    });
  }
  return grid;
}
/** Back to the saved rows: what reads the same on several colours is one row with those colours, on every colour a row without any. */
export function toRows(grid: Grid, colours: string[]): PartRow[] {
  const out = new Map<string, PartRow>(), names = namesOf(colours);
  for (const c of names) {
    const seen = new Map<string, number>();
    for (const l of grid[c] || []) for (const kind of ['PRINT', 'EMB'] as const) for (const t of kind === 'PRINT' ? l.print : l.emb) {
      const base = [kind, l.part, t.type, t.clr, l.note, l.pcs].join('|'), n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const key = `${base}|${l.pcs ? c : ''}|${n}`, old = out.get(key); // pieces belong to their own colour
      if (old) old.colors.push(c); else out.set(key, { kind, part: l.part, type: t.type, clr: t.clr, colors: [c], note: l.note, ...(l.pcs ? { pcs: l.pcs } : {}) });
    }
  }
  return [...out.values()].map((r) => ({ ...r, colors: r.colors.length === names.length ? [] : r.colors }));
}
/** The lines of one colour on all the others, in place of what stands there. Pieces are of one colour and stay behind. */
export const copyTo = (grid: Grid, from: string): Grid => Object.fromEntries(Object.keys(grid).map((c) => [c, c === from ? grid[c] : grid[from].map((l) => ({ ...l, pcs: null, print: l.print.map((t) => ({ ...t })), emb: l.emb.map((t) => ({ ...t })) }))]));
/** Colours in the print of a part: 3 puff, 2 rubber and 1 pigment are 6. */
export const coloursIn = (l: Line) => l.print.reduce((a, t) => a + (t.clr || 0), 0);
/** A report often says "print" without its type, on every colour. Choosing it once gives it to that part on all of them. */
export const nameType = (grid: Grid, side: 'print' | 'emb', part: string, type: string): Grid => Object.fromEntries(Object.entries(grid).map(([c, lines]) => [c, lines.map((l) => (l.part !== part ? l : { ...l, [side]: l[side].flatMap((t) => (t.type ? [t] : l[side].some((x) => x.type === type) ? [] : [{ ...t, type }])) }))]));
