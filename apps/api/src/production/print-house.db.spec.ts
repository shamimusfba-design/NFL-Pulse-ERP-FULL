// @ts-nocheck -- DB integration test
/** The own print house on PostgreSQL. Run: PRINT_DB_TEST=1 DATABASE_URL=... npm run test:print:db */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { OutsideController } from './outside.controller';
import { PrintHouseController } from './print-house.controller';
import { statusFacts } from '../management/present-status';
import { printSteps } from './print.steps';
import { ProductionController } from './production.controller';

const skip = !process.env.PRINT_DB_TEST, tag = Date.now().toString(36).toUpperCase(), today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
let db, api, floor, user, buyer, factory, order, style;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), me = () => as('PRINTING');
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const setup = (more = {}) => ({ part: 'Chest', perGarment: 1, places: ['M/C-1'], screens: 4, strokes: 2, cycles: 1, bodySize: 1, workers: 6, ...more });
const mine = async () => (await api.list(me(), today, today)).programs.filter((p) => p.styleId === style.id);
const entry = (process, qty, more = {}) => floor.create({ entries: [{ date: today, process, styleId: style.id, color: 'Navy', qty, ...(process === 'CUT' ? {} : { party: 'In-house', challanNo: `C${qty}` }), ...more }] }, as('ADMIN'));

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new PrintHouseController(db); floor = new ProductionController(db);
  user = await db.user.create({ data: { email: `print.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test' } });
  order = await db.order.create({ data: { jobNo: `P${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1500, styles: { create: { styleNo: 'S1', quantity: 1500, printEmbType: 'Print', breakdowns: { create: [{ color: 'Navy', size: 'M', qty: 1000 }, { color: 'Red', size: 'M', qty: 500 }] } } } }, include: { styles: true } });
  style = order.styles[0];
});
after(async () => {
  if (skip) return;
  await db.printProgram.deleteMany({ where: { styleId: style.id } }); await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('parts of every colour, their setup and approvals', { skip }, async () => {
  const add = (more = {}, who = me()) => api.add({ styleId: style.id, colors: ['navy', 'Red'], ...setup(), ...more }, who);
  await refused(add({}, as('SEWING')), /not allowed/); await refused(add({ colors: ['Pink'] }), /Colour Pink/); await refused(add({ places: ['M/C-9'] }), /M\/C-9/); await refused(add({ places: [] }), /table or machine/);
  assert.deepEqual(await add(), { saved: 2 }); await refused(add({ part: 'chest' }), /already in the program of Navy, Red/); await add({ part: 'Sleeve', perGarment: 2, colors: ['Navy'], places: ['Table', 'Manual'] });
  const l = await mine(); assert.deepEqual(l.map((p) => [p.color, p.part, p.panels, p.target]), [['Navy', 'Chest', 1000, 200], ['Navy', 'Sleeve', 2000, 200], ['Red', 'Chest', 500, 200]]);
  assert.deepEqual(await api.edit(l[0].id, { ...setup({ workers: 3 }), all: true }, me()), { saved: 2 }); await refused(api.edit(l[0].id, setup({ part: 'SLEEVE' }), me()), /already/);
  await refused(api.approve(l[0].id, { kind: 'BULK', date: '2999-01-01' }, me()), /future/); assert.deepEqual(await api.approve(l[0].id, { kind: 'BULK', date: today, all: true }, as('PRINT_QC')), { saved: 2 });
  assert.deepEqual((await mine()).map((p) => [p.target, p.bulkOk, p.buyerOk]), [[100, today, null], [200, null, null], [100, today, null]]);
});

test('panels come from cutting, and garments leave when every part is printed', { skip }, async () => {
  const [chest, sleeve, red] = await mine(), print = (p, qty, more = {}) => api.print({ programId: p.id, date: today, place: p.places[0], qty, ...more }, me());
  await refused(print(chest, 10), /only 0 panels/); await entry('CUT', 900); await entry('PRINT_SEND', 600);
  const first = await print(chest, 500, { hours: 2, workers: 6, rejectQty: 10 }); assert.deepEqual(first.warnings, ['The buyer approval is not recorded']); await refused(print(chest, 91), /only 90 panels/);
  await refused(entry('PRINT_RECEIVE', 100), /0 garments are printed in every part/);
  assert.equal((await print(sleeve, 700)).warnings.length, 2); await refused(entry('PRINT_RECEIVE', 351), /350 garments/); await entry('PRINT_RECEIVE', 300);
  const { runs } = await api.list(me(), today, today); assert.deepEqual(runs.filter((r) => r.programId === chest.id).map((r) => [r.qty, r.rejectQty, r.hours, r.target]), [[500, 10, 2, 400]]);
  await refused(api.reverse(first.id, { reason: 'wrong' }, me()), /handed over already/); const more = await print(chest, 50); await api.reverse(more.id, { reason: 'wrong' }, me()); await refused(api.reverse(more.id, { reason: 'again' }, me()), /already reversed/);
  assert.deepEqual((await mine()).map((p) => [p.printed, p.reject, p.came, p.back]), [[500, 10, 600, 300], [700, 0, 1200, 300], [0, 0, 0, 0]]);
  assert.equal((await api.runs(chest.id)).length, 3); await refused(api.edit(chest.id, setup({ perGarment: 2 }), me()), /printed already/); await refused(api.remove(chest.id, me()), /stays/); await api.remove(red.id, me());
  const out = await new OutsideController(db).outside(me(), 'PRINT', today, today); assert.deepEqual(out.holding.filter((h) => h.styleId === style.id).map((h) => [h.party, h.out]), [['In-house', 300]]);
});

test('only the Print section writes the approvals, the wash test and the panels, and it writes no other section', { skip }, async () => {
  const [chest] = await mine(), others = ['CUTTING', 'SEWING', 'EMBROIDERY', 'FINISHING', 'SHIPMENT', 'QUALITY', 'CUTTING_QC', 'PLANNING', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD', 'MANAGEMENT'], run = await db.printRun.findFirst({ where: { programId: chest.id } }), before = await mine();
  for (const role of others) {
    const who = as(role); for (const kind of ['BUYER', 'BULK', 'WASH']) for (const date of [today, undefined]) await refused(api.approve(chest.id, { kind, date, passed: true }, who), /not allowed/);
    await refused(api.print({ programId: chest.id, date: today, place: 'M/C-1', qty: 1 }, who), /not allowed/); await refused(api.reverse(run.id, { reason: 'x' }, who), /not allowed/);
    await refused(api.edit(chest.id, setup(), who), /not allowed/); await refused(api.remove(chest.id, who), /not allowed/);
  }
  assert.deepEqual(await mine(), before); const count = () => db.productionEntry.count({ where: { styleId: style.id } }), was = await count(); const own = await api.print({ programId: chest.id, date: today, place: 'M/C-1', qty: 1 }, me()); await api.reverse(own.id, { reason: 'x' }, me()); assert.equal(await count(), was);
  for (const process of ['CUT', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP', 'EMB_SEND', 'EMB_RECEIVE']) await refused(floor.create({ entries: [{ date: today, process, styleId: style.id, color: 'Navy', qty: 1 }] }, me()), /not allowed/);
});

test('a part that a supplier prints: approval, wash test, then its challans', { skip }, async () => {
  await refused(api.add({ styleId: style.id, colors: ['Red'], ...setup({ part: 'Neck', places: ['Outside', 'Table'] }) }, me()), /not both/); await db.printProgram.deleteMany({ where: { styleId: style.id, color: 'Navy' } });
  await api.add({ styleId: style.id, colors: ['Red'], ...setup({ part: 'Neck', places: ['Outside'] }) }, me()); const [neck] = await mine(), step = async () => (await printSteps(db, [style.id])).get(style.id), say = (kind, more = {}) => api.approve(neck.id, { kind, date: today, ...more }, me());
  assert.deepEqual([neck.target, await step()], [null, 'APPROVAL']); await say('BUYER'); assert.equal(await step(), 'WASH'); await refused(say('WASH'), /pass or fail/); await say('WASH', { passed: false }); assert.equal(await step(), 'WASH_FAILED');
  await say('WASH', { passed: true }); await say('BULK'); assert.equal(await step(), 'READY'); const [now] = await mine(); assert.deepEqual([now.washPassed, now.washes, now.washOn], [true, 5, today]);
  await refused(api.print({ programId: neck.id, date: today, place: 'Table', qty: 5 }, me()), /supplier prints/); await entry('CUT', 500, { color: 'Red' });
  await entry('PRINT_SEND', 500, { party: 'Sky Print', color: 'Red' }); assert.equal(await step(), 'RUN'); await entry('PRINT_RECEIVE', 495, { party: 'Sky Print', color: 'Red', rejectQty: 5 }); assert.equal(await step(), 'OK'); assert.equal((await statusFacts(db, [style]))(style.id).print, 'OK');
});
