'use client';
import { useEffect, useMemo, useState } from 'react';
import { Tabs } from '../fabric/kit';
import { api } from '../../lib/api';
import { type CapacityData, type Cell, cells, loadText, loadTone, nearSlots, onFloor, slotTitle } from '../../lib/planning';
import { floorText } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { slotName } from '../../lib/ta';
import './approval.css';

/** The load of all sections, read once: the T&A on the screen is laid over it without asking again. */
export function useSections(from: string | undefined, months = 6) {
  const [data, setData] = useState<CapacityData | null>(null);
  useEffect(() => { if (!from) return; let live = true; api(`/planning/capacity/load?from=${from}&months=${months}`).then((d) => live && Array.isArray(d?.sections) && setData(d)).catch(() => {}); return () => { live = false; }; }, [from, months]);
  return { data, map: useMemo(() => (data ? cells(data, null) : null), [data]) };
}
/** Buttons for the sewing floors over the T&A: the sewing row then shows the load of one floor. */
export function useFloor(data: CapacityData | null, map: Map<string, Cell> | null, id: string) {
  const [floor, setFloor] = useState(''), view = useMemo(() => { if (!floor || !data) return { data, map }; const d = onFloor(data, floor, id); return { data: d, map: cells(d, null) }; }, [data, map, floor, id]);
  const buttons = data?.floors?.length ? <div className="ap-view sl-floor"><b>Sewing load</b><Tabs items={[['', 'All'], ...data.floors.map(({ floor: f }): [string, string] => { const [factory, ...rest] = f.split('|'); return [f, floorText(factory, rest.join('|')).replace(' Sewing', '')]; }).sort((a, b) => Number(b[1].startsWith('NFL')) - Number(a[1].startsWith('NFL')) || a[1].localeCompare(b[1], undefined, { numeric: true }))]} value={floor} onChange={setFloor} /></div> : null;
  return { ...view, buttons };
}
export type Loaded = { data: CapacityData; map: Map<string, Cell>; today: string };

/** Slots shown before and after the slot of the step. */
const REACH = 3;
export const SLOTS = 2 * REACH + 1;
export const SlotHead = () => <th colSpan={SLOTS}>Load / capacity, ton or pcs</th>;
/** The heat map of a step: the slots before it, its own slot and the slots after it, in-house. The hover text of a slot that this job changes tells the load without it. */
export function SlotCells({ data, map, today, section, id, start, end, qty, outside }: Loaded & { section?: string; id: string; start: string; end: string; qty: number; outside?: boolean }) {
  const unit = data.sections.find((s) => s.section === section)?.unit || 'PCS', name = unit.toUpperCase() === 'KG' ? 'kg' : 'pcs', list = section ? nearSlots(data, map, section, id, { start, end, qty, outside }, today, REACH) : [];
  if (!list.length) return <td colSpan={SLOTS} />;
  return <>{list.map((c, i) => { const own = i === REACH ? ' is-own' : ''; if (!c.slot || c.after === null) return <td key={i} className={`sl-none${own}`} title={c.slot ? slotTitle(c.slot) : undefined}>{c.slot && <small>{slotName(c.slot)}</small>}</td>; const was = Math.round(c.before || 0), now = Math.round(c.after); return <td key={i} title={`${slotTitle(c.slot)}, ${fmtNum(Math.round(c.load))} of ${fmtNum(Math.round(c.capacity))} ${name}${was !== now ? `, ${was}% without this job` : ''}`} className={`sl-cell is-${loadTone(c.after, data.thresholds) || 'none'}${own}`}><small>{slotName(c.slot)}</small><b>{now}%</b><small>{loadText(c.load, c.capacity, unit)}</small></td>; })}</>;
}
