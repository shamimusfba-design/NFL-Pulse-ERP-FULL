import { jobStage } from '../management/management.rules';
import type { Process } from '../production/production.rules';

/** The steps a buyer sees. Fabric, sub-contract and planning stay inside the factory. */
export const BUYER_STEPS = ['CUT', 'SEW', 'FINISH', 'PACK', 'SHIP'] as const satisfies readonly Process[];

type Source = {
  id: string; styleNo: string; itemDescription: string | null; quantity: number; order: { jobNo: string; buyer: { name: string } };
  breakdowns: { color: string; size: string; qty: number }[];
  purchaseOrders: { poNumber: string; totalQty: number; ccd: Date | null; destination: string | null }[];
};
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Every field is named here one by one: a new column of the database never reaches a buyer by itself. */
export function buyerOrder(s: Source, done: Partial<Record<Process, number>>) {
  const pos = s.purchaseOrders.map((p) => ({ poNumber: p.poNumber.startsWith('REF-') ? null : p.poNumber /* the import's own number, unknown to the buyer */, qty: p.totalQty, shipDate: ymd(p.ccd), destination: p.destination }));
  const colors = new Map<string, { color: string; qty: number; sizes: { size: string; qty: number }[] }>();
  for (const b of s.breakdowns) {
    const c = colors.get(b.color) || { color: b.color, qty: 0, sizes: [] }; colors.set(b.color, c);
    c.qty += b.qty; c.sizes.push({ size: b.size, qty: b.qty });
  }
  const dates = pos.map((p) => p.shipDate).filter((d): d is string => !!d).sort();
  return {
    id: s.id, buyer: s.order.buyer.name, jobNo: s.order.jobNo, styleNo: s.styleNo, item: s.itemDescription, orderQty: s.quantity, shipDate: dates[0] || null,
    stage: jobStage({ orderQty: s.quantity, fabricRequired: 0, fabricDelivered: 0, fabricDyed: 0, CUT: done.CUT, SEW: done.SEW, FINISH: done.FINISH, PACK: done.PACK, SHIP: done.SHIP }),
    done: Object.fromEntries(BUYER_STEPS.map((p) => [p, done[p] || 0])) as Record<(typeof BUYER_STEPS)[number], number>,
    pos, colors: [...colors.values()],
  };
}
