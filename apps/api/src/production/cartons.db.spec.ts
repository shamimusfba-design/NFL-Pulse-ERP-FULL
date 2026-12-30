// @ts-nocheck -- DB integration test
/** Finished Goods Warehouse on PostgreSQL. Run: CARTONS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/production/cartons.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { CartonsController } from './cartons.controller';

const RUN = !!process.env.CARTONS_DB_TEST, skip = !RUN, tag = Date.now().toString(36).toUpperCase(), today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
let db, api, user, buyer, factory, order, style, A, B;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), save = (...moves) => api.save({ moves: moves.map((m) => ({ date: today, purchaseOrderId: A.id, ...m })) }, as('FINISHING'));
const put = (fromNo, toNo, block, more = {}) => ({ kind: 'IN', fromNo, toNo, perCarton: 20, block, ...more }), made = (process, qty, more = {}) => db.productionEntry.create({ data: { entryDate: new Date(today), process, styleId: style.id, color: 'Black', qty, createdById: user.id, ...more } });
const get = async (...roles) => { const d = await api.goods(as(...roles)); return { d, a: d.pos.find((p) => p.id === A.id), b: d.pos.find((p) => p.id === B.id) }; }, bad = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); api = new CartonsController(db);
  user = await db.user.create({ data: { email: `goods.${tag}@test`, name: 'Tester', passwordHash: 'x' } }); buyer = await db.buyer.create({ data: { code: `G${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `G${tag}`, name: 'Test' } });
  order = await db.order.create({ data: { jobNo: `G${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `S${tag}`, quantity: 1000 } } }, include: { styles: true } }); style = order.styles[0];
  [A, B] = await Promise.all([['A', 400], ['B', 600]].map(([n, totalQty]) => db.purchaseOrder.create({ data: { poNumber: n + tag, totalQty, ccd: new Date(today), styleId: style.id } })));
  await made('SEW', 950); await made('FINISH', 900, { rejectQty: 10 }); await made('PACK', 700);
});
after(async () => {
  if (!RUN) return;
  await db.cartonMove.deleteMany({ where: { styleId: style.id } }); await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.qualityCheck.deleteMany({ where: { styleId: style.id } }); await db.purchaseOrder.deleteMany({ where: { styleId: style.id } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('every order with its pieces before a carton is entered', { skip }, async () => {
  const { d, a, b } = await get('SEWING'); assert.deepEqual([d.canEdit, d.blocks.slice(0, 5)], [false, ['A', 'B', 'C', 'D', 'E']]);
  assert.deepEqual([a.sewn, a.packed, a.state, a.toPut, a.nextNo], [400, 400, 'READY', 400, 1]); assert.deepEqual([b.sewn, b.packed, b.state], [540, 300, 'SEWING']);
});
test('cartons go into blocks, move, and wrong numbers are refused as a whole', { skip }, async () => {
  assert.deepEqual(await save(put(1, 10, 'a'), put(11, 20, 'C'), put(1, 15, 'B', { purchaseOrderId: B.id, qty: 290 })), { saved: 3, cartons: 35, pcs: 690 });
  await bad(save(put(21, 21, 'A', { qty: 10 }), put(20, 22, 'A')), /already entered/); await bad(save(put(21, 21, 'A')), /Only 10 packed pcs/); await bad(save(put(21, 21, 'Z', { qty: 5 })), /Block Z/); await bad(save({ kind: 'MOVE', fromNo: 19, toNo: 22, block: 'D' }), /not in the warehouse/); await bad(save({ kind: 'OUT', fromNo: 1, toNo: 1 }), /Challan/); await bad(api.save({ moves: [{ date: today, purchaseOrderId: A.id, ...put(30, 30, 'A') }] }, as('SEWING')), /not allowed/);
  await save({ kind: 'MOVE', fromNo: 6, toNo: 12, block: 'D' });
  const { a, b } = await get('SHIPMENT'); assert.deepEqual(a.places.map((p) => [p.block, p.from, p.to, p.pcs]), [['A', 1, 5, 100], ['C', 13, 20, 160], ['D', 6, 12, 140]]); assert.deepEqual([a.cartons, a.pcs, a.nextNo, a.toPut, b.pcs, b.toPut], [20, 400, 21, 0, 290, 10]);
});
test('a row with a later entry cannot be cancelled first', { skip }, async () => {
  const rows = (await api.moves(today, today)).filter((r) => r.jobNo === `G${tag}`), first = rows.find((r) => r.kind === 'IN' && r.fromNo === 1 && r.purchaseOrderId === A.id), move = rows.find((r) => r.kind === 'MOVE');
  await bad(api.cancel(first.id, { reason: 'wrong' }, as('FINISHING')), /Cancel that one first/); await api.cancel(move.id, { reason: 'wrong block' }, as('FINISHING')); await bad(api.cancel(move.id, { reason: 'again' }, as('FINISHING')), /already cancelled/);
  assert.deepEqual((await get()).a.places.map((p) => [p.block, p.from, p.to]), [['A', 1, 10], ['C', 11, 20]]);
});
test('a failed audit stops the loading, a shipment of all pieces empties the place', { skip }, async () => {
  const audit = (result, createdAt) => db.qualityCheck.create({ data: { checkDate: new Date(today), checkType: 'AUDIT', styleId: style.id, checkedQty: 80, defectiveQty: 1, totalDefects: 1, defects: [], result, createdById: user.id, createdAt } }), out = (n) => ({ kind: 'OUT', fromNo: 1, toNo: n, challanNo: 'EX-1' });
  await audit('FAIL', new Date(Date.now() - 5000)); assert.equal((await get()).a.state, 'FAILED'); await bad(save(out(5)), /audit failed/);
  await audit('PASS'); assert.equal((await get()).a.state, 'PASS'); await save(out(5)); assert.equal((await get()).a.cartons, 15);
  await made('SHIP', 200, { poNo: `A${tag}` }); let { a } = await get(); assert.deepEqual([a.shipped, a.takeOut, a.cartons], [200, 100, 15]);
  await made('SHIP', 200, { poNo: `A${tag}` }); ({ a } = await get()); assert.deepEqual([a.shipped, a.takeOut, a.cartons, a.state], [400, 0, 0, 'SHIPPED']);
});
test('pieces that left before the warehouse was used do not take the cartons away', { skip }, async () => {
  await made('SHIP', 100, { poNo: `B${tag}` }); await made('FINISH', 100); await made('PACK', 100);
  const { b } = await get(); assert.deepEqual([b.packed, b.shipped, b.pcs, b.toPut, b.takeOut], [400, 100, 290, 10, 0]);
});
