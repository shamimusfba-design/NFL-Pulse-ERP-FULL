// @ts-nocheck -- DB integration test
/** Finishing, packing and shipment on PostgreSQL. Run: PACKING_DB_TEST=1 DATABASE_URL=... npx tsx --test src/production/packing.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PackingController } from './packing.controller';
import { ProductionController } from './production.controller';

const RUN = !!process.env.PACKING_DB_TEST, skip = !RUN, tag = Date.now().toString(36).toUpperCase();
let db, api, floor, user, buyer, factory, order, style;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), save = (...entries) => floor.create({ entries: entries.map((e) => ({ color: 'Black', styleId: style.id, ...e })) }, as('ADMIN'));
const get = async (from = '2026-01-01', to = '2026-01-31', ...roles) => { const d = await api.packing(as(...roles), from, to); return { d, j: d.jobs.find((x) => x.styleId === style.id), flow: d.flow.filter((f) => f.styleId === style.id), parts: d.parts.filter((p) => p.styleId === style.id) }; };

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); api = new PackingController(db); floor = new ProductionController(db);
  user = await db.user.create({ data: { email: `pack.${tag}@test`, name: 'Tester', passwordHash: 'x' } }); buyer = await db.buyer.create({ data: { code: `K${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `K${tag}`, name: 'Test', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'F1', lines: { create: { code: `K${tag}`, name: `K${tag}` } } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  order = await db.order.create({ data: { jobNo: `K${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `S${tag}`, quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'M', qty: 1000 }] } } } }, include: { styles: true } }); style = order.styles[0];
  for (const [poNumber, totalQty, ccd] of [['B', 700, '2026-01-20'], ['A', 300, '2026-01-10']]) await db.purchaseOrder.create({ data: { poNumber: poNumber + tag, totalQty, ccd: new Date(ccd), styleId: style.id } });
  const lineId = factory.sections[0].floors[0].lines[0].id;
  await save({ date: '2026-01-02', process: 'CUT', qty: 1000 }, { date: '2026-01-03', process: 'INPUT', qty: 1000, lineId }, { date: '2026-01-04', process: 'SEW', qty: 800, lineId });
  await save({ date: '2026-01-05', process: 'FINISH', qty: 500, rejectQty: 10 }, { date: '2026-01-06', process: 'PACK', qty: 400, cartons: 20 });
});
after(async () => {
  if (!RUN) return;
  await db.cartonMove.deleteMany({ where: { styleId: style.id } }); await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.purchaseOrder.deleteMany({ where: { poNumber: { endsWith: tag } } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('what waits at every step, since when, with cartons and rights', { skip }, async () => {
  const { d, j } = await get('2026-01-01', '2026-01-31', 'FINISHING'), c = j.colors[0];
  assert.deepEqual([c.toPack, j.toPack, c.reject, c.stock, c.cartons, c.packSince, c.audit], [390, 390, 10, 400, 20, '2026-01-04', 'NONE']);
  assert.deepEqual([d.canFinish, d.canShip, j.lineName], [true, false, `K${tag}`]);
});
test('a shipment fills the earliest purchase order; a corrected one takes pieces and cartons back', { skip }, async () => {
  await save({ date: '2026-01-12', process: 'SHIP', qty: 350, cartons: 17, challanNo: 'C1' });
  let r = await get(); assert.deepEqual(r.j.pos.map((p) => [p.no, p.shipped, p.doneOn]), [[`A${tag}`, 300, '2026-01-12'], [`B${tag}`, 50, null]]);
  assert.deepEqual(r.parts.map((p) => [p.qty, p.late]), [[300, true], [50, false]]); assert.equal(r.j.colors[0].cartons, 3);
  assert.equal((await get('2026-01-13')).parts.length, 0);
  const e = await db.productionEntry.findFirst({ where: { styleId: style.id, process: 'SHIP' } }); await floor.reverse(e.id, { reason: 'wrong job' }, as('SHIPMENT'));
  r = await get(); assert.deepEqual([r.j.colors[0].stock, r.j.colors[0].cartons, r.parts.length, r.j.pos[0].shipped], [400, 20, 0, 0]);
});
test('a challan that names its PO and mode', { skip }, async () => {
  const bad = (more, re) => assert.rejects(save({ date: '2026-01-14', process: 'SHIP', qty: 10, challanNo: 'C2', ...more }), (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
  await bad({ poNo: 'ZZ' }, /not in job/); await bad({ shipMode: 'boat' }, /not known/);
  await save({ date: '2026-01-14', process: 'SHIP', qty: 200, challanNo: 'C2', poNo: `b${tag}`, shipMode: 'Sea-Air' });
  const e = await db.productionEntry.findFirst({ where: { styleId: style.id, challanNo: 'C2' } }); assert.deepEqual([e.poNo, e.shipMode], [`B${tag}`, 'SEA_AIR']);
  const list = await floor.entries('SHIP', undefined, undefined, style.id); assert.ok(list.some((x) => x.shipMode === 'SEA_AIR'));
  let r = await get(); assert.deepEqual(r.j.pos.map((p) => p.shipped), [0, 200]);
  await floor.reverse(e.id, { reason: 'wrong PO' }, as('SHIPMENT')); r = await get(); assert.deepEqual(r.j.pos.map((p) => p.shipped), [0, 0]);
});
test('packing by purchase order without a colour, with its cartons, and taken back as one', { skip }, async () => {
  const two = (await db.order.create({ data: { jobNo: `M${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `M${tag}`, quantity: 1000, breakdowns: { create: [{ color: 'Red', size: 'M', qty: 600 }, { color: 'Blue', size: 'M', qty: 400 }] } } } }, include: { styles: true } })), styleId = two.styles[0].id, lineId = factory.sections[0].floors[0].lines[0].id;
  const [A, B] = await Promise.all([['A', 500, 100, 400, '2026-01-20'], ['B', 500, 500, 0, '2026-01-10']].map(([n, totalQty, red, blue, ccd]) => db.purchaseOrder.create({ data: { poNumber: `${n}2${tag}`, totalQty, ccd: new Date(ccd), styleId, breakdowns: { create: [['Red', red], ['Blue', blue]].filter(([, q]) => q).map(([color, qty]) => ({ color, size: 'M', qty })) } } })));
  const pack = (...l) => floor.create({ entries: l.map((e) => ({ date: '2026-01-06', process: 'PACK', styleId, ...e })) }, as('FINISHING')), bad = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
  const job = async () => (await api.packing(as('FINISHING'), '2026-01-01', '2026-01-31')).jobs.find((j) => j.styleId === styleId), colours = (j) => Object.fromEntries(j.colors.map((c) => [c.color, [c.packed, c.reject]])), pos = (j) => j.pos.map((p) => [p.no, p.packed, p.nextNo]);
  try {
    for (const [color, qty] of [['Red', 600], ['Blue', 300]]) await floor.create({ entries: ['CUT', 'INPUT', 'SEW'].map((process) => ({ date: '2026-01-04', process, styleId, color, qty, ...(process !== 'CUT' && { lineId }) })) }, as('ADMIN'));
    await pack({ color: 'Red', qty: 100 }); // the way before: a colour and no order; goes to the first ship date
    assert.deepEqual(pos(await job()), [[`B2${tag}`, 100, 1], [`A2${tag}`, 0, 1]]);
    await bad(pack({ qty: 10 }), /has 2 POs/); await bad(pack({ poNo: 'ZZ', qty: 10 }), /not in job/); await bad(pack({ purchaseOrderId: A.id, qty: 795, rejectQty: 6 }), /only 800 pcs sewn/); await bad(pack({ purchaseOrderId: A.id, qty: 500 }, { purchaseOrderId: B.id, qty: 301 }), /only 300 pcs sewn/); await bad(pack({ purchaseOrderId: A.id, qty: 100, put: { fromNo: 1, toNo: 3, perCarton: 20, block: 'A' } }), /cartons of 20/); await bad(pack({ purchaseOrderId: A.id, qty: 100, put: { fromNo: 1, toNo: 5, perCarton: 20, block: 'Q' } }), /Block Q/);
    assert.equal((await job()).toPack, 800, 'nothing is saved of a wrong sheet');
    // A needs 100 red and 400 blue, of which 300 are sewn: the rest is red
    const r = await pack({ purchaseOrderId: A.id, qty: 450, rejectQty: 5, put: { fromNo: 1, toNo: 23, perCarton: 20, block: 'c' } }); assert.equal(r.saved, 2);
    let j = await job(); assert.deepEqual(colours(j), { Red: [250, 5], Blue: [300, 0] }); assert.deepEqual([pos(j), j.toPack], [[[`B2${tag}`, 100, 1], [`A2${tag}`, 450, 24]], 345]);
    assert.deepEqual((await db.cartonMove.findMany({ where: { styleId } })).map((m) => [m.purchaseOrderId, m.fromNo, m.toNo, m.qty, m.block]), [[A.id, 1, 23, 450, 'C']]);
    assert.match((await pack({ poNo: `a2${tag}`, qty: 60 })).warnings.join(), /10 pcs over the PO/);
    const list = await floor.entries('PACK', undefined, undefined, styleId), mine = list.filter((e) => e.batch && [250 - 100, 300].includes(e.qty)); assert.equal(new Set(mine.map((e) => e.batch)).size, 1); assert.equal(mine.reduce((n, e) => n + e.cartons, 0), 23);
    await db.cartonMove.create({ data: { entryDate: new Date('2026-01-07'), kind: 'MOVE', styleId, purchaseOrderId: A.id, fromNo: 1, toNo: 2, qty: 40, block: 'D', createdById: user.id } }); await bad(floor.reverse(mine[0].id, { reason: 'x' }, as('FINISHING')), /moved or loaded/); await db.cartonMove.deleteMany({ where: { styleId, kind: 'MOVE' } });
    await floor.reverse(mine[0].id, { reason: 'wrong PO' }, as('FINISHING')); await bad(floor.reverse(mine[1].id, { reason: 'again' }, as('FINISHING')), /already reversed/);
    j = await job(); assert.deepEqual([colours(j), pos(j), j.toPack], [{ Red: [160, 0], Blue: [0, 0] }, [[`B2${tag}`, 100, 1], [`A2${tag}`, 60, 1]], 740]);
  } finally { await db.cartonMove.deleteMany({ where: { styleId } }); await db.productionEntry.deleteMany({ where: { styleId } }); await db.purchaseOrder.deleteMany({ where: { styleId } }); await db.order.delete({ where: { id: two.id } }); }
});
