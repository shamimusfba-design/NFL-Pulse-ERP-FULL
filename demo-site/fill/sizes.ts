// Size-wise breakdown of orders, purchase orders and production.
import { type Fill, part, pick } from './base';

const ADULT: Record<string, number> = { XS: 12, S: 24, M: 28, L: 22, XL: 14 }, MEN: Record<string, number> = { S: 16, M: 28, L: 28, XL: 18, XXL: 10 };
const KIDS: Record<string, number> = { '116': 14, '122/128': 24, '134/140': 26, '146/152': 22, '158/164': 14 }, MINI: Record<string, number> = { '80': 12, '86': 17, '92': 20, '98': 20, '104': 17, '110': 14 };

/** The sizes of a style and their shares. */
export function sizesOf(s: { buyer: string; brand?: string | null; item?: string | null; styleNo?: string }): Record<string, number> {
  const what = `${s.buyer} ${s.brand || ''}`, item = s.item || '';
  if (/\bhat\b|cap\b|bib\b|scarf/i.test(item)) return { 'One size': 1 };
  if (/name it|nmt/i.test(what)) return part(s.styleNo, 'mini') < 0.45 || /body ?suit|romper/i.test(item) ? MINI : KIDS;
  if (/kids|girls|boys|junn?ior|junnier/i.test(what)) return KIDS;
  return /ons\b|only & sons|lewin|\bmen/i.test(what) ? MEN : ADULT;
}

/** Splits a quantity over the sizes so that the sum is exactly the quantity (largest remainder). */
export function split(qty: number, share: Record<string, number>): Record<string, number> {
  const keys = Object.keys(share), all = keys.reduce((n, k) => n + share[k], 0), exact = keys.map((k) => (qty * share[k]) / all), out = exact.map(Math.floor);
  let left = qty - out.reduce((a, b) => a + b, 0);
  for (const [i] of exact.map((v, i) => [i, v - out[i]]).sort((a, b) => b[1] - a[1] || a[0] - b[0])) if (left-- > 0) out[i]++;
  return Object.fromEntries(keys.map((k, i) => [k, out[i]]));
}

/** The next entry of a process: `done` holds the pieces of the sizes so far and moves on, so that the sum of all entries keeps to the shares and no size goes back. */
export function next(done: Record<string, number>, qty: number, share: Record<string, number>): Record<string, number> {
  const before = Object.keys(share).reduce((n, k) => n + (done[k] || 0), 0), aim = split(before + qty, share), out: Record<string, number> = {};
  let over = 0;
  for (const k in aim) { const v = aim[k] - (done[k] || 0); out[k] = Math.max(0, v); over += out[k] - v; }
  while (over > 0) { const k = Object.keys(out).reduce((a, b) => (out[b] > out[a] ? b : a)), take = Math.min(over, Math.ceil(over / 2), out[k]); if (!take) break; out[k] -= take; over -= take; }
  for (const k in out) { done[k] = (done[k] || 0) + out[k]; if (!out[k]) delete out[k]; }
  return out;
}

export async function sizes(f: Fill) {
  // 1. The order itself. The first row of a colour keeps its id, so that a new import of the reports still replaces it.
  const open = await f.rows(`select b.id, b."styleId", b.color, b.qty, s."styleNo", s."itemDescription" item, s."sourceMetadata"->'factoryFiles'->>'brand' brand, y.name buyer
    from "StyleBreakdown" b join "Style" s on s.id = b."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId"
    where b.size = 'ALL' and not exists (select 1 from "StyleBreakdown" x where x."styleId" = b."styleId" and x.color = b.color and x.size <> 'ALL')`);
  const first: unknown[][] = [], more: Record<string, unknown>[] = [];
  for (const b of open) {
    const list = Object.entries(split(b.qty, sizesOf(b))).filter(([, q]) => q > 0); if (!list.length) continue;
    list.forEach(([size, qty], i) => (i ? more.push({ id: `${b.id}_z${i}`, styleId: b.styleId, color: b.color, size, qty }) : first.push([b.id, size, qty])));
  }
  await f.set('StyleBreakdown', { size: 'text', qty: 'int' }, first); await f.add('StyleBreakdown', more);

  // 2. Purchase orders: a number in the place of the mark of the import, the country, and the same sizes.
  const pos = await f.rows(`select p.id, p."poNumber", p."totalQty", y.name buyer, (select max(e."poNo") from "ProductionEntry" e where e."styleId" = p."styleId" and e.process = 'SHIP') sent, (select count(*)::int from "PurchaseOrder" q where q."styleId" = p."styleId") n
    from "PurchaseOrder" p join "Style" s on s.id = p."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId" where p."poNumber" = 'IMPORT-MASTER' or p.destination is null`);
  const PORTS: [RegExp, string[]][] = [[/ovs/i, ['Italy']], [/utg/i, ['Germany', 'Poland']], [/new look|sainsbury|selfridge|lewin/i, ['United Kingdom']], [/maurices|anthony|guess/i, ['United States']], [/./, ['Denmark', 'Netherlands', 'Germany']]];
  await f.set('PurchaseOrder', { poNumber: 'text', destination: 'text', market: 'text' }, pos.map((p) => { const to = pick(PORTS.find(([re]) => re.test(p.buyer))![1], p.id); return [p.id, p.poNumber === 'IMPORT-MASTER' ? (p.n === 1 && p.sent) || `PO-${100000 + Math.floor(part(p.id, 'po') * 899999)}` : p.poNumber, to, /United States/.test(to) ? 'USA' : 'Europe']; }));
  await f.db.query(`insert into "PurchaseOrderBreakdown" (id, "purchaseOrderId", color, "colorCode", size, qty)
    select 'dm_' || p.id || substr(b.id, 5), p.id, b.color, b."colorCode", b.size, b.qty from "PurchaseOrder" p join "StyleBreakdown" b on b."styleId" = p."styleId"
    where not exists (select 1 from "PurchaseOrderBreakdown" x where x."purchaseOrderId" = p.id) and (select count(*) from "PurchaseOrder" q where q."styleId" = p."styleId") = 1 on conflict do nothing`);

  // 3. Cutting, input, packing and shipment by size.
  const share = new Map<string, Record<string, number>>();
  for (const b of await f.rows(`select "styleId", color, size, qty from "StyleBreakdown" where size <> 'ALL' and qty > 0`)) { const k = `${b.styleId}|${b.color.toLowerCase()}`; share.set(k, { ...share.get(k), [b.size]: b.qty }); }
  const entries = await f.rows(`select id, "styleId", color, process, qty, sizes from "ProductionEntry" where process in ('CUT', 'INPUT', 'PACK', 'SHIP') order by "entryDate", "createdAt", id`), done = new Map<string, Record<string, number>>(), set: unknown[][] = [];
  for (const e of entries) {
    const k = `${e.styleId}|${e.color.toLowerCase()}`, own = share.get(k); if (!own) continue;
    const d = done.get(`${k}|${e.process}`) || {}; done.set(`${k}|${e.process}`, d);
    if (e.sizes || e.qty <= 0) { for (const [z, q] of Object.entries(e.sizes || {})) d[z] = (d[z] || 0) + Number(q); continue; }
    set.push([e.id, next(d, e.qty, own)]);
  }
  await f.set('ProductionEntry', { sizes: 'jsonb' }, set);
}
