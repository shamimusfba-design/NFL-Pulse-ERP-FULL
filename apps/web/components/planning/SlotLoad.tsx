'use client';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { type CapacityData, type Cell, cells, loadTone, nearSlots, slotTitle } from '../../lib/planning';
import { slotName } from '../../lib/ta';
import './approval.css';

/** The load of all sections, read once: the T&A on the screen is laid over it without asking again. */
export function useSections(from: string | undefined, months = 6) {
  const [data, setData] = useState<CapacityData | null>(null);
  useEffect(() => { if (!from) return; let live = true; api(`/planning/capacity/load?from=${from}&months=${months}`).then((d) => live && Array.isArray(d?.sections) && setData(d)).catch(() => {}); return () => { live = false; }; }, [from, months]);
  return { data, map: useMemo(() => (data ? cells(data, null) : null), [data]) };
}
export type Loaded = { data: CapacityData; map: Map<string, Cell>; today: string };

/** Slots shown before and after the slot of the step. */
const REACH = 3;
export const SLOTS = 2 * REACH + 1;
export const SlotHead = () => <th colSpan={SLOTS}>Load, 3 slots before to 3 after</th>;
/** The heat map of a step: the slots before it, its own slot and the slots after it, in-house. The hover text of a slot that this job changes tells the load without it. */
export function SlotCells({ data, map, today, section, id, start, end, qty, outside }: Loaded & { section?: string; id: string; start: string; end: string; qty: number; outside?: boolean }) {
  const list = section ? nearSlots(data, map, section, id, { start, end, qty, outside }, today, REACH) : [];
  if (!list.length) return <td colSpan={SLOTS} />;
  return <>{list.map((c, i) => { const own = i === REACH ? ' is-own' : ''; if (!c.slot || c.after === null) return <td key={i} className={`sl-none${own}`} title={c.slot ? slotTitle(c.slot) : undefined}>{c.slot && <small>{slotName(c.slot)}</small>}</td>; const was = Math.round(c.before || 0), now = Math.round(c.after); return <td key={i} title={`${slotTitle(c.slot)}${was !== now ? `, ${was}% without this job` : ''}`} className={`sl-cell is-${loadTone(c.after, data.thresholds) || 'none'}${own}`}><small>{slotName(c.slot)}</small><b>{now}%</b></td>; })}</>;
}
