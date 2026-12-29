'use client';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { type CapacityData, type Cell, cells, loadTone, nearSlots } from '../../lib/planning';
import { slotName } from '../../lib/ta';
import './approval.css';

/** The load of all sections, read once: the T&A on the screen is laid over it without asking again. */
export function useSections(from: string | undefined, months = 6) {
  const [data, setData] = useState<CapacityData | null>(null);
  useEffect(() => { if (!from) return; let live = true; api(`/planning/capacity/load?from=${from}&months=${months}`).then((d) => live && Array.isArray(d?.sections) && setData(d)).catch(() => {}); return () => { live = false; }; }, [from, months]);
  return { data, map: useMemo(() => (data ? cells(data, null) : null), [data]) };
}
export type Loaded = { data: CapacityData; map: Map<string, Cell>; today: string };

/** The slot before, the slot of the step and the slot after, in-house. A slot that this job changes shows the load without it first. */
export function SlotCells({ data, map, today, section, id, start, end, qty, outside }: Loaded & { section?: string; id: string; start: string; end: string; qty: number; outside?: boolean }) {
  const list = section ? nearSlots(data, map, section, id, { start, end, qty, outside }, today) : [];
  return <>{[0, 1, 2].map((i) => { const c = list[i]; if (!c?.slot || c.after === null) return <td key={i} className="sl-none">{c?.slot ? <small>{slotName(c.slot)}</small> : ''}</td>; const was = Math.round(c.before || 0), now = Math.round(c.after); return <td key={i} className={`sl-cell is-${loadTone(c.after, data.thresholds) || 'none'}`}><small>{slotName(c.slot)}</small><b>{was !== now && <i>{was}%</i>}{now}%</b></td>; })}</>;
}
