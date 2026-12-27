/** The rules behind a page whose cards, charts, buttons and table filter each other (components/ui/useCross.ts). */
import { Quick } from './quick';

/** A chart of the page that is not one of the lists of the filter line: what a row counts for in it, and how its value is written. */
export type Dim<T> = { of: (row: T) => string | string[] | null | undefined; /** beside the table, so that the choice can be seen and taken off */ name?: (id: string) => string };
export type Dims<T> = Record<string, Dim<T>>;
export const inDim = <T>(d: Dim<T>, row: T, id: string) => { const v = d.of(row); return Array.isArray(v) ? v.includes(id) : (v ?? '') === id; };
/** The rows that are left. `skip`: a chart is added up without its own choice, and the cards without the picked card or button, so the others stay in sight. */
export function crossRows<T>(rows: T[], c: { quick: Quick<T>[]; pick: string; dims: Dims<T>; picked: Record<string, string>; /** the filters in the headings of the table */ test: ((row: T) => boolean) | null }, skip = ''): T[] {
  const on = skip === 'cards' ? undefined : c.quick.find((q) => q.key === c.pick), own = Object.entries(c.picked).filter(([k, id]) => id && k !== skip && c.dims[k]);
  return on || own.length || c.test ? rows.filter((r) => (!on || on.test(r)) && (!c.test || c.test(r)) && own.every(([k, id]) => inDim(c.dims[k], r, id))) : rows;
}
