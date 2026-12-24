/** Shipments against purchase orders, pure rules. Entries name the job and colour; pieces fill the purchase orders of the job by ship date. */
import { doneShare } from '../planning-records/actuals.rules';

export type Po = { id: string; qty: number; ccd: string | null };
export type PoState = { id: string; shipped: number; doneOn: string | null };
export function allocate<T extends Po>(pos: T[], ships: { date: string; qty: number }[]) {
  const list = [...pos].sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9')), got = new Map(list.map((p) => [p.id, { id: p.id, shipped: 0, doneOn: null } as PoState])), parts: { date: string; qty: number; late: boolean | null }[] = [];
  const byDate = new Map<string, number>(); for (const s of ships) byDate.set(s.date, (byDate.get(s.date) || 0) + s.qty);
  for (const [date, qty] of [...byDate].sort((a, b) => a[0].localeCompare(b[0]))) {
    let left = qty;
    list.forEach((p, i) => {
      const s = got.get(p.id)!, take = i === list.length - 1 ? left : Math.min(left, Math.max(0, p.qty - s.shipped)); if (left <= 0 || take <= 0) return; // more than ordered stays with the last order
      s.shipped += take; left -= take; parts.push({ date, qty: take, late: p.ccd ? date > p.ccd : null });
      if (!s.doneOn && s.shipped >= p.qty * doneShare()) s.doneOn = date;
    });
  }
  return { pos: got, parts };
}
