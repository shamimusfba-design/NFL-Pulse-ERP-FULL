/** Racks and shelves of the two fabric stores. The server checks every save with the same formulas (stores.rules.ts). */
import { monthOf, monthText, weekOf, weekText } from '../../lib/week';
import { HasTa, isTa, TaPick } from '../../lib/ta';
import { buyerName } from '../../lib/buyer';
import { fmtDate } from '../../lib/format';
import { FINISHED_LOCATIONS, GREIGE_LOCATIONS, tri } from './desk';

type Row = Record<string, any>;
const n = (v: unknown) => Number(v) || 0;
export type StoreKind = 'greige' | 'finished';
export type Rack = { id: string; place: string; shelves: number; buyer?: string };
export type Take = { k: string; kg: number };

/** The factory's own racks, until the store changes them; the same list is in stores.rules.ts. A place without racks is one spot. */
const F_ST = [...Array.from({ length: 12 }, (_, k) => String(k + 1)), ...'ABCDEFGHI'.split('').map((b) => `13${b}`), '14'];
export const defaultRacks = (kind: StoreKind): Rack[] => (kind === 'finished'
  ? [...F_ST.map((id) => ({ id, place: 'F.ST', shelves: 3 })), ...['NCL ST', 'CB', 'Tin Shed'].map((id) => ({ id, place: id, shelves: 1 }))]
  : [['NCL Main', GREIGE_LOCATIONS[0]], ['Tin Shed', GREIGE_LOCATIONS[1]], ['Store Bldg', GREIGE_LOCATIONS[2]]].map(([id, place]) => ({ id, place, shelves: 1 })));
export const racksOf = (kind: StoreKind, s: Row): Rack[] => (s.racks?.length ? s.racks : defaultRacks(kind));
export const shelfKey = (rack: string, shelf: number) => `${rack}-S${String(shelf).padStart(2, '0')}`;
/** As the store writes it: rack 10 shelf 3 is 10.3, bay 13C shelf 3 is 13C3, and a place without racks is just its name. */
export const shelfName = (key: string) => { const m = /^(.+)-S(\d+)$/.exec(key); if (!m) return key; const [, id, no] = m; return /^\d+$/.test(id) ? `${id}.${+no}` : /^\d+[A-Z]$/.test(id) ? `${id}${+no}` : /\d/.test(id) || +no > 1 ? `${id}-${no}` : id; };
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
    const placed = at.reduce((a, x) => a + x.kg, 0), kept = kind === 'finished' ? n(s.fre?.[r.i]?.kg) : 0, booked = r.stock + kept, physical = Math.max(0, booked), noShelf = Math.max(0, physical - placed);
    const no = String(r.j || '').trim().toUpperCase(), job = jobs[no] || jobs[`${no} ${String(r.sl || '').toUpperCase()}`] || {};
    return { ...r, fabric: kind === 'greige' ? r.ft : r.f, at, placed, booked, physical, noShelf: noShelf > 0.5 ? noShelf : 0, ship: job.ship || r.ship || '', mr: r.mr || job.mr || '', shelf: at.map((x) => shelfName(x.k)).join(', ') };
  });
}

/** "11.2/13B3", "2.1+2", "13/E3/A2": the store's own way of writing shelves. A part that is not clear is left out, so nothing is put on a wrong shelf. */
export function readShelves(rack: string, loc: string, racks: Rack[]): string[] {
  const out = new Set<string>(), put = (id: string, no: number) => { const r = racks.find((x) => x.id === id); if (r && no >= 1 && no <= r.shelves) out.add(shelfKey(id, no)); };
  const at = `${loc || ''}`.toUpperCase(), inFst = /F\.?ST/.test(at) || /^\d/.test(at);
  if (/NCL/.test(at)) put('NCL ST', 1);
  if (/\bCB\b/.test(at)) put('CB', 1);
  if (/\bT\.?S\b/.test(at)) put('Tin Shed', 1);
  if (!inFst) return [...out];
  for (const part of `${rack || (/^\d/.test(at) ? at : '')}`.toUpperCase().replace(/^13 ?\/ ?/, '13').replace(/([A-I]) ?\/ ?(\d)(?=\/|$)/, '$1$2').split('/')) {
    const m = /^\s*(?:(\d{1,2})\.(\d)|(?:13)?[ .]?([A-I]) ?(\d))((?:\+\d)*)\s*$/.exec(part); if (!m) continue;
    const id = m[1] || `13${m[3]}`; for (const no of [m[2] || m[4], ...m[5].split('+').filter(Boolean)]) put(id, +no);
  }
  return [...out];
}
/** Left-over fabric of the store's inventory with the shelves written there. The kg is of the whole row: the inventory does not say how much lies on which shelf. */
export type LeftOver = Row & { id: string; b: string; j: string; c: string; fabric: string; kg: number; keys: string[]; shelf: string };
export const leftOvers = (lines: Row[], racks: Rack[]): LeftOver[] => lines.map((r, i) => {
  const name = String(r.b || ''), code = /name it/i.test(name) ? 'BS-NMT' : /only & sons/i.test(name) ? 'BS-ONS' : /only/i.test(name) ? 'BS-ONL' : /^OVS/i.test(name) ? 'OVS' : /UTG/.test(name) ? 'UTG' : name, keys = readShelves(r.rack, r.loc, racks);
  return { id: `R${i}`, b: code, j: String(r.j || '').replace(/^BS ?-?(ONL|ONS|NMT)\s*/i, ''), c: r.c || '', fabric: r.f || '', st: r.st || '', kg: n(r.ex), src: r.src || '', keys, shelf: keys.map(shelfName).join(', ') || [r.loc, r.rack].filter(Boolean).join(' ') };
}).filter((r) => r.kg > 0);

// ---------- filters ----------
export type FabricFilter = { month: string; week: string; mr: string; fabric: string; buyer: string; q: string; ta: TaPick | null };
export const NO_FABRIC_FILTER: FabricFilter = { month: '', week: '', mr: '', fabric: '', buyer: '', q: '', ta: null };
export const isFiltered = (f: FabricFilter) => Object.values(f).some((v) => (typeof v === 'string' ? v.trim() : v));
export { monthText as monthName, weekOf, weekText as weekName };
const KEY: Record<Exclude<keyof FabricFilter, 'q' | 'ta'>, (r: Row) => string> = { month: (r) => monthOf(r.ship), week: (r) => weekOf(r.ship), mr: (r) => r.mr || '', fabric: (r) => r.fabric || '', buyer: (r) => buyerName(r.b) };
export function filterRows<T extends Row>(rows: T[], f: FabricFilter, skip?: keyof FabricFilter): T[] {
  const words = skip === 'q' ? [] : f.q.toLowerCase().split(/\s+/).filter(Boolean), keys = (Object.keys(KEY) as (keyof typeof KEY)[]).filter((k) => k !== skip && f[k]);
  const ta = skip === 'ta' ? null : f.ta;
  return rows.filter((r) => keys.every((k) => KEY[k](r) === f[k]) && (!ta || isTa(taRow(r), ta)) && (!words.length || words.every((w) => `${r.j} ${r.b} ${buyerName(r.b)} ${r.c} ${r.fabric} ${r.st || ''} ${r.shelf}`.toLowerCase().includes(w))));
}
/** A line of a store for the T&A filter: the fabric is finished when it has come, less the 2% that never does. */
export const taRow = (r: Row): HasTa => ({ jobNo: String(r.j || ''), taEnd: { end: r.tpe || r.ke || null, done: n(r.received) > 0 && n(r.received) >= n(r.required) * 0.98 } });
/** Each list offers only what the other filters leave. */
export function filterOptions(rows: Row[], f: FabricFilter) {
  const of = (k: keyof typeof KEY) => [...new Set(filterRows(rows, f, k).map(KEY[k]))].filter(Boolean).sort();
  return { month: of('month'), week: of('week'), mr: of('mr'), fabric: of('fabric'), buyer: of('buyer') };
}

/** Which shelves to empty for this quantity, in shelf order. What is left over comes from the goods without a shelf. */
export function suggestTake(at: Take[], kg: number): Take[] {
  let left = kg; const out: Take[] = [];
  for (const x of at) { const t = Math.round(Math.min(x.kg, left) * 100) / 100; if (t > 0) out.push({ k: x.k, kg: t }); left -= t; if (left <= 0.001) break; }
  return out;
}
