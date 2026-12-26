/** Two summaries of the factory's dyeing files: buyer by slot, and the sizes of the batches. */
import type { Line } from './dyeing';
import { group } from './ie';
import { sum } from './yarn';
import { batchNo, partTotal } from './dye-lots';

export type SlotRow = { id: string; buyer: string; slots: Record<string, SlotKg>; all: SlotKg };
type SlotKg = { required: number; delivered: number; /** minus is short, as in the report */ balance: number };
const kgOf = (l: Line[]): SlotKg => ({ required: sum(l, (x) => partTotal(x.p.need)), delivered: sum(l, (x) => partTotal(x.p.gone)), balance: sum(l, (x) => x.p.short) });
export const slotsIn = (lines: Line[]) => [...new Set(lines.map((l) => String(l.sl || '1')))].sort();
/** "2026-12" of the program sheets, newest first. */
export const monthsIn = (lines: Line[]) => [...new Set(lines.map((l) => String(l.m || '')).filter(Boolean))].sort().reverse();
export function slotSummary(lines: Line[], month: string): SlotRow[] {
  return [...group(lines.filter((l) => l.m === month && !l.it), (l) => l.buyer)].map(([buyer, l]) => ({ id: buyer, buyer, slots: Object.fromEntries([...group(l, (x) => String(x.sl || '1'))].map(([k, x]) => [k, kgOf(x)])), all: kgOf(l) })).sort((a, b) => b.all.required - a.all.required);
}

export const SIZES = ['Small', 'Medium', 'Large'] as const;
/** As in the Batch Size Evaluation file: up to 300 kg small, up to 650 kg medium, above it large. */
export const sizeOf = (kg: number): (typeof SIZES)[number] => (kg <= 300 ? 'Small' : kg <= 650 ? 'Medium' : 'Large');
export type Dyed = { b: string; kg: number; jobs: string[]; buyer: string; merch: string };
/** The batches dyed in a period. A cell with several numbers holds several batches; their kg are shared equally. One number on several jobs is a combined batch. */
export function dyedBatches(lines: Line[], from: string, to: string): Dyed[] {
  const parts = lines.flatMap((l) => {
    if (l.it || !l.p.dyedOn || l.p.dyedOn < from || l.p.dyedOn > to) return [];
    return l.lots.filter((x) => x.b && x.dyed > 0.5).flatMap((x) => { const no = x.b.split(/[\s,+/&]+/).map(batchNo).filter(Boolean); return no.map((b) => ({ b, kg: x.dyed / no.length, l })); });
  });
  return [...group(parts, (x) => x.b)].map(([b, l]) => ({ b, kg: sum(l, (x) => x.kg), jobs: [...new Set(l.map((x) => x.l.job as string))], buyer: l[0].l.buyer, merch: l[0].l.merch }));
}
export type SizeRow = { id: string; name: string; batches: number; combined: number; kg: number; size: Record<string, number> };
export function batchSizes(list: Dyed[], by: 'buyer' | 'merch'): SizeRow[] {
  return [...group(list, (x) => x[by] || '—')].map(([name, l]) => ({ id: name, name, batches: l.length, combined: l.filter((x) => x.jobs.length > 1).length, kg: sum(l, (x) => x.kg), size: Object.fromEntries(SIZES.map((s) => [s, l.filter((x) => sizeOf(x.kg) === s).length])) })).sort((a, b) => b.batches - a.batches);
}
