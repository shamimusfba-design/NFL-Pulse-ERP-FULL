/** Racks and shelves of the two fabric stores. The server checks every save with the same formulas (stores.rules.ts). */
import { fmtDate } from '../../lib/format';
import { FINISHED_LOCATIONS, GREIGE_LOCATIONS, tri } from './desk';

type Row = Record<string, any>;
const n = (v: unknown) => Number(v) || 0;
export type StoreKind = 'greige' | 'finished';
export type Rack = { id: string; place: string; shelves: number; buyer?: string };
export type Take = { k: string; kg: number };

export const defaultRacks = (kind: StoreKind): Rack[] => Array.from({ length: kind === 'finished' ? 20 : 12 }, (_, k) => ({ id: `R${String(k + 1).padStart(2, '0')}`, place: kind === 'finished' ? FINISHED_LOCATIONS[0] : GREIGE_LOCATIONS[Math.floor(k / 4)], shelves: kind === 'finished' ? 20 : 10 }));
export const racksOf = (kind: StoreKind, s: Row): Rack[] => (s.racks?.length ? s.racks : defaultRacks(kind));
export const shelfKey = (rack: string, shelf: number) => `${rack}-S${String(shelf).padStart(2, '0')}`;
/** "R01-S05" as staff say it: R01-05 */
export const shelfName = (key: string) => key.replace(/-S(\d+)$/, '-$1');
export const shelfKeys = (r: Rack) => Array.from({ length: r.shelves }, (_, k) => shelfKey(r.id, k + 1));

/** line → shelf → kg */
export function onShelves(kind: StoreKind, s: Row) {
  const out = new Map<number, Map<string, number>>();
  const add = (i: number, key: string | undefined, kg: number) => { if (!key || !kg) return; const m = out.get(i) || new Map<string, number>(); m.set(key, Math.round(((m.get(key) || 0) + kg) * 100) / 100); out.set(i, m); };
  const take = (x: Row, sign = -1) => { for (const f of x.from || []) add(x.i, f.k, sign * n(f.kg)); };
  if (kind === 'greige') { for (const d of s.kdel || []) if (d.st === 'Accepted' || d.st === 'QC pending') add(d.i, d.acc?.shelf, n(d.acc?.kg)); for (const x of s.giss || []) take(x); }
  else { for (const d of s.ddel || []) if (d.st === 'Accepted') add(d.i, d.acc?.shelf, tri(d.acc)); for (const x of s.cut || []) take(x); for (const x of s.ret || []) add(x.i, x.to, n(x.kg)); }
  for (const x of s.mv || []) { add(x.i, x.from, -n(x.kg)); add(x.i, x.to, n(x.kg)); }
  for (const x of s.adj || []) take(x, 1);
  return out;
}

/** Adds to every line what the filters and the layout need: shelves, kg without a shelf, shipment date and merchandiser. */
export function withShelves(kind: StoreKind, rows: Row[], s: Row, jobs: Record<string, { ship?: string; mr?: string }>): Row[] {
  const shelves = onShelves(kind, s);
  return rows.map((r) => {
    const at: Take[] = [...(shelves.get(r.i) || [])].filter(([, v]) => v > 0.5).map(([k, kg]) => ({ k, kg })).sort((a, b) => a.k.localeCompare(b.k));
    const placed = at.reduce((a, x) => a + x.kg, 0), kept = kind === 'finished' ? n(s.fre?.[r.i]?.kg) : 0, physical = Math.max(0, r.stock + kept), noShelf = Math.max(0, physical - placed);
    const no = String(r.j || '').trim().toUpperCase(), job = jobs[no] || jobs[`${no} ${String(r.sl || '').toUpperCase()}`] || {};
    return { ...r, fabric: kind === 'greige' ? r.ft : r.f, at, placed, physical, noShelf: noShelf > 0.5 ? noShelf : 0, ship: job.ship || r.ship || '', mr: r.mr || job.mr || '', shelf: at.map((x) => shelfName(x.k)).join(', ') };
  });
}


// ---------- filters ----------
export type FabricFilter = { week: string; mr: string; fabric: string; buyer: string; q: string };
export const NO_FABRIC_FILTER: FabricFilter = { week: '', mr: '', fabric: '', buyer: '', q: '' };
export const isFiltered = (f: FabricFilter) => Object.values(f).some((v) => v.trim());
const DAY = 864e5, NO_DATE = 'none';
/** Monday of the shipment week. */
export const weekOf = (d: string) => { if (!d) return NO_DATE; const t = Date.parse(d.slice(0, 10)); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
export const weekName = (w: string) => (w === NO_DATE ? 'No shipment date' : `${fmtDate(w)} to ${fmtDate(new Date(Date.parse(w) + 6 * DAY).toISOString().slice(0, 10))}`);
const KEY: Record<Exclude<keyof FabricFilter, 'q'>, (r: Row) => string> = { week: (r) => weekOf(r.ship), mr: (r) => r.mr || '', fabric: (r) => r.fabric || '', buyer: (r) => r.b || '' };
export function filterRows(rows: Row[], f: FabricFilter, skip?: keyof FabricFilter) {
  const words = skip === 'q' ? [] : f.q.toLowerCase().split(/\s+/).filter(Boolean), keys = (Object.keys(KEY) as (keyof typeof KEY)[]).filter((k) => k !== skip && f[k]);
  return rows.filter((r) => keys.every((k) => KEY[k](r) === f[k]) && (!words.length || words.every((w) => `${r.j} ${r.b} ${r.c} ${r.fabric} ${r.st || ''} ${r.shelf}`.toLowerCase().includes(w))));
}
/** Each list offers only what the other filters leave. */
export function filterOptions(rows: Row[], f: FabricFilter) {
  const of = (k: keyof typeof KEY) => [...new Set(filterRows(rows, f, k).map(KEY[k]))].filter(Boolean).sort();
  return { week: of('week'), mr: of('mr'), fabric: of('fabric'), buyer: of('buyer') };
}

/** Which shelves to empty for this quantity, in shelf order. What is left over comes from the goods without a shelf. */
export function suggestTake(at: Take[], kg: number): Take[] {
  let left = kg; const out: Take[] = [];
  for (const x of at) { const t = Math.round(Math.min(x.kg, left) * 100) / 100; if (t > 0) out.push({ k: x.k, kg: t }); left -= t; if (left <= 0.001) break; }
  return out;
}
