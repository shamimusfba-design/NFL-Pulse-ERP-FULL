import React, { useCallback, useRef, useState } from 'react';
import { Num, Text } from '../fabric/kit';
import { DateInput } from '../ui/DateInput';

/** What was typed in the boxes of a table and is not saved yet, by "field|line". */
export type Typed = { map: Map<string, string>; n: number; count: () => void };
export function useTyped(): Typed { const map = useRef(new Map<string, string>()), [n, setN] = useState(0), count = useCallback(() => setN(map.current.size), []); return { map: map.current, n, count }; }
/** A box keeps its own text, so that the table is not drawn again with every key. */
export function EntryBox({ id, start, typed: { map, count }, label, kind = 'kg', said }: { id: string; start: string; typed: Pick<Typed, 'map' | 'count'>; label: string; kind?: 'kg' | 'pcs' | 'text' | 'date'; said?: string }) {
  const [v, setV] = useState(map.get(id) ?? start), set = (x: string) => { setV(x); if (x === start) map.delete(id); else map.set(id, x); count(); };
  if (kind === 'date') return <DateInput className="fl-input sq-in" aria-label={label} title={said} said={said} value={v} onChange={(e) => set(e.target.value)} />;
  if (kind === 'text') return <Text className="sq-in" aria-label={label} title={v} maxLength={300} value={v} onText={set} />;
  return <Num className="sq-in" aria-label={label} step={kind === 'pcs' ? 1 : 'any'} value={v} onFocus={(e) => e.currentTarget.select()} onText={set} />;
}
