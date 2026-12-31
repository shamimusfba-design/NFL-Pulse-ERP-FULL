'use client';
import { useRef, useState } from 'react';
import { toggle } from '../../lib/cross-filter';
import { crossRows, Dims } from '../../lib/cross';
import { Quick } from '../../lib/quick';
import { useScreenState } from '../../lib/screens';

/**
 * Click to filter on a page of cards, charts and one table. A click on a card, a bar, a button or a filter in a heading narrows everything else; a second click takes it off.
 *   const x = useCross<Row>(quick, { date: { of: (r) => r.date, name: fmtDate } });
 *   <Kpis {...x.cards} items={…from x.rows(all, 'cards'), with `pick`: the key of a button…} />
 *   <ColumnChart {...x.chart('date')} rows={…from x.rows(all, 'date')…} />
 *   <DataGrid {...x.table(all)} … />
 * What the filter line of the page can choose (week, buyer, floor …) stays there: `toggle` in lib/cross-filter.ts.
 */
export function useCross<T>(quick: Quick<T>[] = [], dims: Dims<T> = {}) {
  const own = `useCross.${Object.keys(dims)}`; // tells the tables of one page apart
  const [pick, setPick] = useScreenState(`${own}.pick`, ''), [picked, setPicked] = useScreenState<Record<string, string>>(`${own}.picked`, {}), [test, setTest] = useState<{ on: (row: T) => boolean } | null>(null);
  const kept = useRef<{ all: T[]; picked: typeof picked; rows: T[] } | null>(null), state = { quick, pick, dims, picked, test: test?.on || null };
  // the table counts its own buttons and headings; the same rows are handed over as long as nothing changed
  const left = (all: T[]) => { if (kept.current?.all !== all || kept.current.picked !== picked) kept.current = { all, picked, rows: crossRows(all, { ...state, pick: '', test: null }) }; return kept.current.rows; };
  const chips = Object.entries(picked).filter(([k, id]) => id && dims[k]).map(([k, id]) => ({ text: dims[k].name?.(id) ?? id, onClear: () => setPicked({ ...picked, [k]: '' }) }));
  return {
    chips, rows: <R extends T>(all: R[], skip = '') => crossRows(all, state as unknown as Parameters<typeof crossRows<R>>[1], skip),
    cards: { picked: pick, onPick: (key: string) => setPick(pick === key ? '' : key) },
    chart: (dim: string) => ({ picked: picked[dim] || '', onPick: (id: string) => setPicked(toggle(picked, dim, id)) }),
    table: (all: T[]) => ({
      rows: left(all), quick: quick.length ? quick : undefined, pick, onPick: setPick, chips, onFilter: (f: ((row: T) => boolean) | null) => setTest(f && { on: f }),
    }),
  };
}
