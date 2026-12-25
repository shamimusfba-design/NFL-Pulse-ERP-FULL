/** Shipments against purchase orders, pure rules. A challan can name the purchase order; other pieces fill the purchase orders of the job by ship date. */
import { doneShare } from '../planning-records/actuals.rules';

export type Po = { id: string; qty: number; ccd: string | null; no?: string | null };
export type PoState = { id: string; shipped: number; doneOn: string | null };
export type Ship = { date: string; qty: number; po?: string | null };
/** A number that the order import made up is not one that a challan could name. */
export const MADE_UP = /^(REF-|IMPORT-MASTER$)/;
/** How the goods leave. */
export const SHIP_MODES = ['SEA', 'AIR', 'SEA_AIR', 'ROAD'] as const;
export const poKey = (v: string | null | undefined) => String(v || '').trim().toUpperCase();
export function allocate<T extends Po>(pos: T[], ships: Ship[]) {
  const list = [...pos].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9')), got = new Map(list.map((p) => [p.id, { id: p.id, shipped: 0, doneOn: null } as PoState])), parts: { date: string; qty: number; late: boolean | null; po: string }[] = [];
  const known = new Map(list.filter((p) => p.no).map((p) => [poKey(p.no), p])), by = new Map<string, { date: string; named: T | null; qty: number }>();
  for (const s of ships) { const named = known.get(poKey(s.po)) || null, k = `${s.date}|${named?.id || ''}`, x = by.get(k) || { date: s.date, named, qty: 0 }; x.qty += s.qty; by.set(k, x); }
  const give = (p: T, date: string, take: number) => { const s = got.get(p.id)!; s.shipped += take; parts.push({ date, qty: take, late: p.ccd ? date > p.ccd : null, po: p.id }); if (!s.doneOn && s.shipped >= p.qty * doneShare()) s.doneOn = date; };
  // The named orders first: what is left of an order is then open for the pieces without a name.
  const days = [...by.values()].filter((x) => x.qty > 0).sort((a, b) => Number(!a.named) - Number(!b.named) || a.date.localeCompare(b.date));
  for (const { date, named, qty } of days) {
    if (named) { give(named, date, qty); continue; }
    let left = qty;
    list.forEach((p, i) => { const take = i === list.length - 1 ? left : Math.min(left, Math.max(0, p.qty - got.get(p.id)!.shipped)); if (left <= 0 || take <= 0) return; left -= take; give(p, date, take); }); // more than ordered stays with the last order
  }
  return { pos: got, parts: parts.sort((a, b) => a.date.localeCompare(b.date)) };
}
