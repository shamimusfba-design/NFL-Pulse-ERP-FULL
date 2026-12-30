// Finished Goods Warehouse: PO numbers in the buyer's own form, jobs with several purchase orders, and their packed cartons in the blocks.
import { buyerName } from '../../apps/web/lib/buyer';
import { allocate, MADE_UP } from '../../apps/api/src/production/packing.rules';
import { replay, share, windows } from '../../apps/api/src/production/cartons.rules';
import { listValues } from '../../apps/api/src/settings/lists';
import { addDays, between, type Fill, part } from './base';
import { split } from './sizes';

const BESTSELLER = ['ONLY', 'Only & Sons', 'Name It'], NOF = /^NOF\d{6}$/, PER = 24;
/** A PO number as the buyer writes it. Bestseller: NOF and six digits, for every order (the factory, 30 December 2026). */
export function poNo(buyer: string, id: string, taken: Set<string>) {
  const front = BESTSELLER.includes(buyerName(buyer)) ? 'NOF' : 'PO-';
  for (let i = 0; ; i++) { const no = `${front}${100000 + Math.floor(part(id, 'po', i || '') * 899999)}`; if (!taken.has(no)) { taken.add(no); return no; } }
}

/** Once: every made-up Bestseller number gets the form of the buyer. */
export async function numbers(f: Fill) {
  const all = await f.rows(`select p.id, p."styleId", p."poNumber" no, coalesce(p."sourceMetadata"->>'demoData', '') = 'true' sample, y.name buyer from "PurchaseOrder" p join "Style" s on s.id = p."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId" order by p.id`), taken = new Set<string>(all.map((p) => p.no)), to: unknown[][] = [], sent: unknown[][] = [];
  for (const p of all) {
    if (!BESTSELLER.includes(buyerName(p.buyer)) || NOF.test(p.no)) continue;
    const bare = p.no.replace(/\s+/g, '').toUpperCase(), no = NOF.test(bare) ? bare : MADE_UP.test(p.no) || /^PO-\d+$/.test(p.no) || p.sample ? poNo(p.buyer, p.id, taken) : null; if (!no) continue;
    to.push([p.id, no]); sent.push([p.styleId, p.no, no]);
  }
  await f.set('PurchaseOrder', { poNumber: 'text' }, to);
  await f.db.query(`update "ProductionEntry" e set "poNo" = v->>2 from jsonb_array_elements($1::jsonb) v where e."styleId" = v->>0 and e."poNo" = v->>1`, [JSON.stringify(sent)]);
}
/** A made-up order of a job that ships this week or the next becomes the several orders such a job really has, before anything of it is in a carton. */
export async function orders(f: Fill) {
  const { week } = windows(f.today), taken = new Set<string>((await f.rows(`select "poNumber" no from "PurchaseOrder"`)).map((p) => p.no)), jobs = await f.rows(`select p.*, y.name buyer from "PurchaseOrder" p join "Style" s on s.id = p."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId"
    where coalesce(p.ccd, p."shipmentDate")::date between $1::date and $2::date and p."totalQty" >= 1500 and (select count(*) from "PurchaseOrder" q where q."styleId" = p."styleId") = 1 and (p."poNumber" ~ '^(NOF|PO-)[0-9]{6}$' or p."sourceMetadata"->>'demoData' = 'true')
      and not exists (select 1 from "ProductionEntry" e where e."styleId" = p."styleId" and e.process = 'SHIP') and not exists (select 1 from "PurchaseOrderDelivery" d where d."purchaseOrderId" = p.id) and not exists (select 1 from "ProductionLotAllocation" a where a."purchaseOrderId" = p.id) and not exists (select 1 from "CartonMove" c where c."purchaseOrderId" = p.id)`, [week[0], week[1]]);
  const cells = new Map<string, any[]>(); for (const b of await f.rows(`select b.* from "PurchaseOrderBreakdown" b where b."purchaseOrderId" = any($1::text[]) order by b.id`, [jobs.map((p) => p.id)])) cells.set(b.purchaseOrderId, [...(cells.get(b.purchaseOrderId) || []), b]);
  const pos: any[] = [], sizes: any[] = [], own: unknown[][] = [], ownSizes: unknown[][] = [];
  for (const { buyer, ...p } of jobs) {
    const most = Math.min(p.totalQty >= 12_000 ? 10 : 6, Math.floor(p.totalQty / 700)), n = 1 + Math.floor(part(p.id, 'orders') * most); if (n < 2) continue;
    const parts = Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, between(1, 3, p.id, i)])), mine = cells.get(p.id) || [], got = split(p.totalQty, parts), qty = Object.values(got);
    // Every size goes over the orders by the same shares, and an order is the sum of its sizes, so nothing is lost or added.
    const list = mine.map((b) => Object.values(split(b.qty, parts))), whole = mine.reduce((a, b) => a + b.qty, 0) === p.totalQty; if (whole) qty.forEach((_, i) => { qty[i] = list.reduce((a, l) => a + l[i], 0); });
    if (qty.some((q) => q <= 0)) continue;
    qty.forEach((totalQty, i) => {
      const id = i ? `dm_po${i}_${p.id}` : p.id; if (i) pos.push({ ...p, id, poNumber: poNo(buyer, id, taken), totalQty }); else own.push([id, totalQty]);
      mine.forEach((b, k) => { const q = list[k][i]; if (i) { if (q) sizes.push({ ...b, id: `dm_${i}_${b.id}`, purchaseOrderId: id, qty: q }); } else ownSizes.push([b.id, q]); });
    });
  }
  await f.set('PurchaseOrder', { totalQty: 'int' }, own); await f.set('PurchaseOrderBreakdown', { qty: 'int' }, ownSizes); await f.add('PurchaseOrder', pos); await f.add('PurchaseOrderBreakdown', sizes);
}

/** Every day: what is packed of the jobs that ship this week and the next stands in one to three blocks, and most finished ones have passed their inspection. */
export async function goods(f: Fill) {
  const { week } = windows(f.today), blocks = listValues('CARTON_BLOCK', await f.rows(`select value, active from "ReferenceValue" where category = 'CARTON_BLOCK'`)); if (!blocks.length) return;
  const pos = await f.rows(`select p.id, p."styleId", p."poNumber" no, p."totalQty" qty, coalesce(p.ccd, p."shipmentDate")::date::text ccd from "PurchaseOrder" p where p."styleId" in (select "styleId" from "PurchaseOrder" where coalesce(ccd, "shipmentDate")::date between $1::date and $2::date) order by 5, 3`, [week[0], week[1]]), ids = [...new Set(pos.map((p) => p.styleId))];
  const made = new Map((await f.rows(`select "styleId", sum(qty) filter (where process = 'PACK')::int packed, max("entryDate") filter (where process = 'PACK' and qty > 0)::text "day" from "ProductionEntry" where "styleId" = any($1::text[]) group by 1`, [ids])).map((r) => [r.styleId, r]));
  const ships = await f.rows(`select "styleId", "entryDate"::text date, "poNo" po, sum(qty)::int qty from "ProductionEntry" where process = 'SHIP' and "styleId" = any($1::text[]) group by 1, 2, 3`, [ids]);
  const had = new Map<string, any[]>(); for (const m of await f.rows(`select * from "CartonMove" where "voidedAt" is null and "styleId" = any($1::text[]) order by "createdAt", id`, [ids])) had.set(m.purchaseOrderId, [...(had.get(m.purchaseOrderId) || []), m]);
  // Audits of one colour do not pass a job: this one covers all its colours
  const seen = new Set((await f.rows(`select distinct "styleId" from "QualityCheck" where "checkType" = 'AUDIT' and "voidedAt" is null and color is null and "styleId" = any($1::text[])`, [ids])).map((r) => r.styleId)), moves: any[] = [], audits: any[] = [], at = Date.parse(`${f.today}T10:00:00Z`);
  for (const id of ids) {
    const m = made.get(id), orders = pos.filter((p) => p.styleId === id); if (!m?.packed || !orders.some((p) => p.ccd >= week[0] && p.ccd <= week[1])) continue;
    const put = new Map(orders.map((p) => { const r = replay(had.get(p.id) || []); return [p.id, { pcs: [...r.store.values(), ...[...r.out.values()].map((pcs) => ({ pcs }))].reduce((n, c) => n + c.pcs, 0), next: Math.max(0, ...r.store.keys(), ...r.out.keys()) + 1 }]; })), order = orders.reduce((n, p) => n + p.qty, 0), whole = m.packed >= order * 0.97;
    const out = allocate(orders, ships.filter((x) => x.styleId === id)).pos, base = (p: any) => Math.max(put.get(p.id)!.pcs, out.get(p.id)!.shipped), packed = share(m.packed, orders.map((p) => ({ id: p.id, qty: p.qty, base: base(p) })));
    for (const p of orders) {
      if (out.get(p.id)!.doneOn) continue; const { next } = put.get(p.id)!, left = packed.get(p.id)! - base(p), all = whole || packed.get(p.id)! >= p.qty, cartons = all ? Math.ceil(left / PER) : Math.floor(left / PER); if (cartons < 1) continue;
      const spots = cartons >= 12 && !had.has(p.id) ? 1 + Math.floor(part(p.id, 'spots') * 3) : 1, first = Math.floor(part(p.id, had.has(p.id) ? f.today : 'block') * blocks.length); let from = next, rest = all ? left : cartons * PER;
      Object.values(split(cartons, Object.fromEntries(Array.from({ length: spots }, (_, i) => [i, between(1, 2.5, p.id, 'share', i)])))).forEach((n, i) => {
        if (!n) return; const qty = Math.min(rest, n * PER); rest -= qty;
        moves.push({ id: f.id('cm'), entryDate: m.day, kind: 'IN', styleId: id, purchaseOrderId: p.id, fromNo: from, toNo: from + n - 1, perCarton: PER, qty, block: blocks[(first + i * 2) % blocks.length], createdById: f.admin.id, createdByName: 'Warehouse', createdAt: new Date(at + moves.length).toISOString() }); from += n;
      });
    }
    if (whole && !seen.has(id) && (orders[0].ccd <= addDays(f.today, 1) || part(id, 'inspection') < 0.45)) audits.push({ id: f.id('qi'), checkDate: m.day, checkType: 'AUDIT', styleId: id, checkedQty: Math.min(125, m.packed), defectiveQty: 2, totalDefects: 2, defects: [{ name: 'Uncut thread', qty: 2 }], result: 'PASS', lotQty: m.packed, createdById: f.admin.id, createdByName: 'Quality' });
  }
  await f.add('CartonMove', moves); await f.add('QualityCheck', audits);
}
