// Finished Goods Warehouse: PO numbers in the buyer's own form, jobs with several purchase orders, and their packed cartons in the blocks.
import { buyerName } from '../../apps/web/lib/buyer';
import { allocate, MADE_UP } from '../../apps/api/src/production/packing.rules';
import { replay, share, windows } from '../../apps/api/src/production/cartons.rules';
import { needsOf } from '../../apps/api/src/production/production.rules';
import { auditStates, stateFor } from '../../apps/api/src/production/quality.rules';
import { listValues } from '../../apps/api/src/settings/lists';
import { scheduleOf } from '../../apps/api/src/factory-files/ship-plan';
import { addDays, between, EMBROIDERERS, type Fill, isSunday, part, pick, PRINTERS } from './base';
import { split } from './sizes';

const BESTSELLER = ['ONLY', 'Only & Sons', 'Name It'], NOF = /^NOF\d{6}$/, PER = 24;
/** A PO number as the buyer writes it. Bestseller: NOF and six digits, for every order (the factory, 30 December 2026). */
export function poNo(buyer: string, id: string, taken: Set<string>) {
  const front = BESTSELLER.includes(buyerName(buyer)) ? 'NOF' : 'PO-';
  for (let i = 0; ; i++) { const no = `${front}${100000 + Math.floor(part(id, 'po', i || '') * 899999)}`; if (!taken.has(no)) { taken.add(no); return no; } }
}

/** Jobs with a real shipment schedule keep the orders of the factory. */
const REAL = (style: string) => `exists (select 1 from "PurchaseOrder" r where r."styleId" = ${style} and r."sourceMetadata" ? 'schedule')`;
const scheduled = async (f: Fill) => (await f.rows(`select 1 from "FactoryFile" where kind = 'SHIP_PLAN' limit 1`)).length > 0;

/** Once: every made-up Bestseller number gets the form of the buyer. */
export async function numbers(f: Fill) {
  const all = await f.rows(`select p.id, p."styleId", p."poNumber" no, coalesce(p."sourceMetadata"->>'demoData', '') = 'true' sample, y.name buyer from "PurchaseOrder" p join "Style" s on s.id = p."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId" where not ${REAL('s.id')} order by p.id`), taken = new Set<string>(all.map((p) => p.no)), to: unknown[][] = [], sent: unknown[][] = [];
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
      and not ${REAL('p."styleId"')} and not exists (select 1 from "ProductionEntry" e where e."styleId" = p."styleId" and e.process = 'SHIP') and not exists (select 1 from "PurchaseOrderDelivery" d where d."purchaseOrderId" = p.id) and not exists (select 1 from "ProductionLotAllocation" a where a."purchaseOrderId" = p.id) and not exists (select 1 from "CartonMove" c where c."purchaseOrderId" = p.id)`, [week[0], week[1]]);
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

/** Pieces that stand on a sewing floor, as the factory gave them for the demo (30 December 2026): Sewing 2, and one and a half times that on Sewing 1 and 3. */
export const LEVEL = { ready: 30_000, pass: 25_000, wip: 20_000 }, SCALE: Record<string, number> = { 1: 1.5, 2: 1, 3: 1.5 };
const CHAIN = ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT', 'SEW', 'PACK', 'SHIP'];
/**
 * Every day: the jobs that ship this week and the next are brought to LEVEL on the three sewing floors of NFL, only by further entries, never by changing
 * one. Returns the jobs that have passed their inspection (true) or wait for it (false).
 */
export async function levels(f: Fill): Promise<Map<string, boolean>> {
  if (await scheduled(f)) return new Map(); // the sheets of the floors say how far the orders are
  const { week } = windows(f.today), said = new Map<string, boolean>(), entries: any[] = [], days: string[] = []; for (let d = addDays(f.today, -1); days.length < 9; d = addDays(d, -1)) if (!isSunday(d)) days.push(d);
  const jobs = (await f.rows(`with w as (select "styleId" id, sum("totalQty")::int qty, min(coalesce(ccd, "shipmentDate"))::date::text ccd, case when count(*) = 1 then min("poNumber") end po from "PurchaseOrder" group by 1 having min(coalesce(ccd, "shipmentDate"))::date >= $1::date and max(coalesce(ccd, "shipmentDate"))::date <= $2::date),
      at as (select distinct on ("styleId") "styleId", "lineId" from (select "styleId", "lineId", sum(qty) q from "ProductionEntry" where process = 'SEW' and "lineId" is not null group by 1, 2) x order by "styleId", q desc)
    select w.*, l.id "lineId", l.name "lineName", substring(o.code from '[0-9]+')::int floor, s."printEmbType", s."sourceMetadata"->'sectionData' sd from w join "Style" s on s.id = w.id left join at on at."styleId" = w.id
      join "Line" l on l.id = coalesce(at."lineId", s."sourceMetadata"->'ganttPlan'->>'lineId') join "Floor" o on o.id = l."floorId" join "Section" c on c.id = o."sectionId" join "Factory" x on x.id = c."factoryId"
    where x.code = 'NFL' and coalesce(upper(s."sourceMetadata"->'ganttPlan'->>'status'), '') not in ('CANCELLED', 'REJECTED') order by w.ccd, w.id`, [week[0], week[1]])) as any[], ids = jobs.map((j) => j.id);
  const orders = await f.rows(`select id, "styleId", "poNumber" no, "totalQty" qty, coalesce(ccd, "shipmentDate")::date::text ccd from "PurchaseOrder" where "styleId" = any($1::text[]) order by 5, 3`, [ids]);
  const units = new Map<string, any[]>(), states = auditStates(await f.rows(`select * from "QualityCheck" where "checkType" = 'AUDIT' and "voidedAt" is null and "styleId" = any($1::text[])`, [ids]) as any[]);
  for (const b of await f.rows(`select "styleId" id, color, sum(qty)::int qty from "StyleBreakdown" where "styleId" = any($1::text[]) group by 1, 2 order by 2`, [ids])) units.set(b.id, [...(units.get(b.id) || []), { ...b, good: {}, bad: {} }]);
  for (const e of await f.rows(`select "styleId" id, lower(color) color, process, sum(qty)::int q, sum("rejectQty")::int b from "ProductionEntry" where "styleId" = any($1::text[]) group by 1, 2, 3`, [ids])) { const u = units.get(e.id)?.find((x) => x.color.toLowerCase() === e.color); if (u) { u.good[e.process] = e.q; u.bad[e.process] = e.b; } }
  const good = (u: any, p: string) => u.good[p] || 0, bad = (u: any, p: string) => u.bad[p] || 0, all = (j: any, fn: (u: any) => number) => (units.get(j.id) || []).reduce((n, u) => n + fn(u), 0), packed = (j: any) => all(j, (u) => good(u, 'PACK')), wip = (j: any) => Math.max(0, all(j, (u) => good(u, 'SEW') - bad(u, 'FINISH') - bad(u, 'PACK') - good(u, 'PACK'))), whole = (j: any) => packed(j) >= j.qty * 0.97;
  /** Pieces of the orders that are packed in full and not shipped, as the page shares them out. */
  const stands = (j: any) => { const l = orders.filter((o) => o.styleId === j.id), out = allocate(l, all(j, (u) => good(u, 'SHIP')) ? [{ date: f.today, po: j.po, qty: all(j, (u) => good(u, 'SHIP')) }] : []).pos, has = share(packed(j), l.map((o) => ({ id: o.id, qty: o.qty, base: out.get(o.id)!.shipped }))); return l.reduce((n, o) => n + (!out.get(o.id)!.doneOn && has.get(o.id)! >= o.qty * 0.97 ? has.get(o.id)! - out.get(o.id)!.shipped : 0), 0); };
  /** Brings one colour to `pcs` good pieces at a step, and every step before it to what that needs. */
  const bring = (j: any, u: any, last: string, pcs: number) => {
    const needs = needsOf({ printEmbType: j.printEmbType, sourceMetadata: { sectionData: j.sd } }); let need = pcs;
    for (let i = CHAIN.indexOf(last); i >= 0; i--) {
      const process = CHAIN[i]; if ((process.startsWith('PRINT') && !needs.print) || (process.startsWith('EMB') && !needs.emb)) continue; const more = need - good(u, process), print = process.startsWith('PRINT');
      if (more > 0) {
        // Four working days for a step, the steps one after the other
        const first = process === 'SHIP' ? 0 : Math.min(5, Math.max(0, CHAIN.indexOf('PACK') - i)); let left = more;
        for (let k = 3; k >= 0; k--) { const qty = k ? Math.min(left, Math.round((more / 4) * between(0.8, 1.2, u.id, u.color, process, k))) : left; left -= qty; if (qty > 0) entries.push({ id: f.id('lv'), entryDate: days[first + k], process, styleId: u.id, color: u.color, qty, rejectQty: 0, createdAt: `${days[first + k]}T10:00:00Z`, createdById: f.admin.id, createdByName: 'Factory',
          ...(['INPUT', 'SEW'].includes(process) && { lineId: j.lineId, lineName: j.lineName }), ...(/^(PRINT|EMB)_/.test(process) && { party: pick(print ? PRINTERS : EMBROIDERERS, u.id, print ? 'PRINT' : 'EMB'), challanNo: `${process[0]}${process.endsWith('SEND') ? 'S' : 'R'}-${1000 + Math.floor(part(u.id, u.color, process, k) * 8999)}` }), ...(['PACK', 'SHIP'].includes(process) && { cartons: Math.ceil(qty / PER) }), ...(process === 'PACK' && { poNo: j.po }), ...(process === 'SHIP' && { poNo: j.po, shipMode: 'SEA', challanNo: `EX-${days[k].slice(2).replaceAll('-', '')}-${10 + Math.floor(part(u.id, k) * 90)}` }) }); }
        u.good[process] = need;
      }
      need = Math.max(need, good(u, process)) + bad(u, process) + (process === 'PACK' ? bad(u, 'FINISH') : 0);
    }
  };
  for (const [no, scale] of Object.entries(SCALE)) {
    const here = jobs.filter((j) => j.floor === Number(no) && units.has(j.id) && !units.get(j.id)!.some((u) => good(u, 'PACK') > 0 && stateFor(states, j.id, u.color) === 'FAILED')), own = here.filter((j) => !all(j, (u) => good(u, 'SHIP'))), pass = LEVEL.pass * scale, want = pass + LEVEL.ready * scale; let sum = here.reduce((n, j) => n + stands(j), 0);
    // More than the level: the first ones have left. Less: the jobs that lack the least are finished and packed.
    for (const j of own.filter(whole)) { if (sum - stands(j) < want * 0.96) continue; sum -= stands(j); for (const u of units.get(j.id)!) bring(j, u, 'SHIP', good(u, 'PACK')); said.set(j.id, true); }
    for (const j of own.filter((x) => !whole(x) && all(x, (u) => u.qty) >= x.qty * 0.97).sort((a, b) => all(a, (u) => u.qty - good(u, 'SEW')) - all(b, (u) => u.qty - good(u, 'SEW')))) { const more = j.qty - stands(j); if (sum + more > want * 1.04) continue; for (const u of units.get(j.id)!) bring(j, u, 'PACK', Math.max(u.qty, good(u, 'PACK'))); sum += more; }
    // One that has passed stays so, then the first to ship pass next
    const passed = (j: any) => units.get(j.id)!.every((u) => !good(u, 'PACK') || ['PASSED', 'RELEASED'].includes(stateFor(states, j.id, u.color))); let done = 0;
    for (const j of here.filter((x) => stands(x) > 0).sort((a, b) => Number(passed(b)) - Number(passed(a)) || a.ccd.localeCompare(b.ccd))) { const n = stands(j), ok = passed(j) || done + n <= pass * 1.04; if (ok) done += n; said.set(j.id, ok); }
    // Sewn and not packed
    const rest = own.filter((j) => !whole(j)); let lack = Math.round(LEVEL.wip * scale - here.reduce((n, j) => n + wip(j), 0));
    for (const j of rest) for (const u of units.get(j.id)!) {
      if (lack > 0) { const n = Math.min(lack, Math.floor(u.qty * 0.92) - good(u, 'SEW')); if (n > 0) { bring(j, u, 'SEW', good(u, 'SEW') + n); lack -= n; } }
      else if (lack < 0) { const n = Math.min(-lack, good(u, 'SEW') - bad(u, 'FINISH') - bad(u, 'PACK') - good(u, 'PACK'), Math.floor(u.qty * 0.92) - good(u, 'PACK')); if (n > 0) { bring(j, u, 'PACK', good(u, 'PACK') + n); lack += n; } }
    }
  }
  await f.add('ProductionEntry', entries); return said;
}

/** Every day: what is packed of the jobs that ship this week and the next stands in one to three blocks, and most finished ones have passed their inspection. */
export async function goods(f: Fill, said = new Map<string, boolean>()) {
  const { week } = windows(f.today), blocks = listValues('CARTON_BLOCK', await f.rows(`select value, active from "ReferenceValue" where category = 'CARTON_BLOCK'`)); if (!blocks.length) return;
  const real = await scheduled(f); if (real) await listed(f, blocks, week[1]);
  const pos = await f.rows(`select p.id, p."styleId", p."poNumber" no, p."totalQty" qty, coalesce(p.ccd, p."shipmentDate")::date::text ccd from "PurchaseOrder" p where p."styleId" in (select "styleId" from "PurchaseOrder" where coalesce(ccd, "shipmentDate")::date between $1::date and $2::date) and ($3 = false or (not ${REAL('p."styleId"')} and (select x.code from "Style" s join "Order" o on o.id = s."orderId" join "Factory" x on x.id = o."factoryId" where s.id = p."styleId") <> 'NFL')) order by 5, 3`, [week[0], week[1], real]), ids = [...new Set(pos.map((p) => p.styleId))];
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
    if (!seen.has(id) && (said.get(id) ?? (whole && (orders[0].ccd <= addDays(f.today, 1) || part(id, 'inspection') < 0.45)))) audits.push({ id: f.id('qi'), checkDate: m.day, checkType: 'AUDIT', styleId: id, checkedQty: Math.min(125, m.packed), defectiveQty: 2, totalDefects: 2, defects: [{ name: 'Uncut thread', qty: 2 }], result: 'PASS', lotQty: m.packed, createdById: f.admin.id, createdByName: 'Quality' });
  }
  await f.add('CartonMove', moves); await f.add('QualityCheck', audits);
}

/** Orders of a real shipment schedule: the packed ones get made-up carton numbers and blocks. Where the sheet does not say who is ready, an order that is sewn in full counts as packed, and some have passed. */
async function listed(f: Fill, blocks: string[], until: string) {
  await f.db.query(`delete from "CartonMove" m using "Style" s, "Order" o, "Factory" x where m.id like 'dm\\_%' and s.id = m."styleId" and o.id = s."orderId" and x.id = o."factoryId" and x.code = 'NFL' and not exists (select 1 from "CartonMove" t where t."purchaseOrderId" = m."purchaseOrderId" and t.id not like 'dm\\_%')`);
  const pos = await f.rows(`select p.id, p."styleId", p."totalQty" qty, p."sourceMetadata" meta, exists (select 1 from "CartonMove" c where c."purchaseOrderId" = p.id and c."voidedAt" is null) placed from "PurchaseOrder" p where p."sourceMetadata" ? 'schedule' and p.ccd::date <= $1::date order by p.ccd, p."poNumber"`, [until]), moves: any[] = [], audits: any[] = [], at = Date.parse(`${f.today}T09:00:00Z`);
  const seen = new Set((await f.rows(`select distinct q."styleId" id from "QualityCheck" q join "PurchaseOrder" p on p."styleId" = q."styleId" where q."checkType" = 'AUDIT' and q."voidedAt" is null and q."createdAt" > (p."sourceMetadata"->'schedule'->>'at')::timestamp`)).map((r) => r.id));
  // A sheet without a sewing column: the pieces that the ERP has sewn, less what the job has beyond the sheet, the first ship date first
  const room = new Map<string, number>((await f.rows(`select s.id, (coalesce((select sum(qty) from "ProductionEntry" e where e."styleId" = s.id and e.process = 'SEW'), 0) - coalesce((select sum(p."totalQty") from "PurchaseOrder" p where p."styleId" = s.id and not coalesce(p."sourceMetadata" ? 'schedule', false)), 0))::int n from "Style" s where s.id = any($1::text[])`, [[...new Set(pos.map((p) => p.styleId))]])).map((r) => [r.id, r.n]));
  for (const p of pos) {
    const s = scheduleOf(p.meta)!, sewn = s.sewn ?? room.get(p.styleId)!, left = p.qty - s.shipped; room.set(p.styleId, room.get(p.styleId)! - p.qty);
    const ready = s.ready === 'SHIP' || s.ready === 'INSPECTION', packed = ready || (s.ready === null && sewn >= p.qty); if (!packed || left <= 0) continue;
    if (!ready && !seen.has(p.styleId) && part(p.styleId, 'inspection') < 0.45) { seen.add(p.styleId); audits.push({ id: f.id('qs'), checkDate: f.today, checkType: 'AUDIT', styleId: p.styleId, checkedQty: Math.min(125, left), defectiveQty: 2, totalDefects: 2, defects: [{ name: 'Uncut thread', qty: 2 }], result: 'PASS', lotQty: left, createdById: f.admin.id, createdByName: 'Quality' }); }
    if (p.placed) continue;
    const cartons = Math.ceil(left / PER), spots = cartons >= 12 ? 1 + Math.floor(part(p.id, 'spots') * 3) : 1, first = Math.floor(part(p.id, 'block') * blocks.length); let from = 1, rest = left;
    Object.values(split(cartons, Object.fromEntries(Array.from({ length: spots }, (_, i) => [i, between(1, 2.5, p.id, 'share', i)])))).forEach((n, i) => {
      if (!n) return; const qty = Math.min(rest, n * PER); rest -= qty;
      moves.push({ id: f.id('cs'), entryDate: f.today, kind: 'IN', styleId: p.styleId, purchaseOrderId: p.id, fromNo: from, toNo: from + n - 1, perCarton: PER, qty, block: blocks[(first + i * 2) % blocks.length], createdById: f.admin.id, createdByName: 'Warehouse', createdAt: new Date(at + moves.length).toISOString() }); from += n;
    });
  }
  await f.add('CartonMove', moves); await f.add('QualityCheck', audits);
}
