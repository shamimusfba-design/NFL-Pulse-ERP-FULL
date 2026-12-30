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

/** `n` whole pieces in the proportion of the weights; the parts add up to n and none is over its weight as long as n is not over their sum. */
export function portion(n: number, weights: Map<string, number>): Map<string, number> {
  const l = [...weights].filter(([, w]) => w > 0), all = l.reduce((a, [, w]) => a + w, 0), out = new Map<string, number>(); if (!all || n <= 0) return out;
  let left = n; for (const [k, w] of l) { const v = Math.floor((n * w) / all); out.set(k, v); left -= v; }
  for (const [k] of l.sort((a, b) => ((n * b[1]) % all) - ((n * a[1]) % all)).slice(0, left)) out.set(k, out.get(k)! + 1);
  return out;
}
/** Packing is entered by purchase order, the ledger is kept by colour: first what the order still needs of each colour, then the other colours, each only as far as its pieces are there. */
export function byColour(n: number, room: Map<string, number>, need: Map<string, number>): Map<string, number> {
  const wants = new Map([...room].map(([c, r]) => [c, Math.min(Math.max(0, r), Math.max(0, need.get(c) || 0))])), sum = [...wants.values()].reduce((a, v) => a + v, 0);
  if (n <= sum) return portion(n, wants);
  const rest = portion(n - sum, new Map([...room].map(([c, r]) => [c, Math.max(0, r) - wants.get(c)!])));
  return new Map([...room.keys()].map((c) => [c, wants.get(c)! + (rest.get(c) || 0)]));
}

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
