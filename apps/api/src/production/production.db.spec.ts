// @ts-nocheck -- DB integration test
/** Floor ledger on PostgreSQL. Run: PRODUCTION_DB_TEST=1 DATABASE_URL=... npx tsx --test src/production/production.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ProductionController } from './production.controller';

const RUN = !!process.env.PRODUCTION_DB_TEST;
const skip = !RUN;
const tag = Date.now().toString(36).toUpperCase();
const date = '2026-01-05';
let db, api, style, line, order, user, buyer, factory;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const save = (roles, ...entries) => api.create({ entries: entries.map((e) => ({ date, color: 'Black', styleId: style.id, ...e })) }, as(...roles));
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const row = async () => (await api.summary(style.id)).find((r) => r.color === 'Black');

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); api = new ProductionController(db);
  user = await db.user.create({ data: { email: `prod.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test factory', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'F1', lines: { create: { code: `L${tag}`, name: `L${tag}` } } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  line = factory.sections[0].floors[0].lines[0];
  order = await db.order.create({ data: { jobNo: `P${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `S${tag}`, quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 400 }, { color: 'Black', size: 'M', qty: 600 }] } } } }, include: { styles: true } });
  style = order.styles[0];
});
after(async () => {
  if (!RUN) return;
  await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.qualityCheck.deleteMany({ where: { styleId: style.id } });
  await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } });
  await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('cut → input → sew → finish → pack → ship, with every balance from the ledger', { skip }, async () => {
  const cut = await save(['CUTTING'], { process: 'CUT', color: 'black', qty: 1010, sizes: { S: 410, M: 600 } });
  assert.match(cut.warnings.join(), /10 pcs over the order/);
  await save(['SEWING'], { process: 'INPUT', qty: 500, lineId: line.id });
  await save(['SEWING'], { process: 'SEW', qty: 300, rejectQty: 5, lineId: line.id, hour: 1 });
  await save(['FINISHING'], { process: 'FINISH', qty: 200 }, { process: 'PACK', qty: 150 });
  await save(['SHIPMENT'], { process: 'SHIP', qty: 100, challanNo: 'INV-1' });
  const r = await row();
  assert.deepEqual([r.readyForInput, r.sewingWip, r.finishingWip, r.packingWip, r.packedStock, r.SHIP, r.orderQty], [510, 195, 100, 50, 50, 100, 1000]);
});

test('impossible entries are refused and nothing is saved', { skip }, async () => {
  const count = await db.productionEntry.count({ where: { styleId: style.id } });
  await refused(save(['SHIPMENT'], { process: 'SHIP', qty: 51, challanNo: 'X' }), /only 50 pcs packed/);
  await refused(save(['CUTTING'], { process: 'SHIP', qty: 1, challanNo: 'X' }), /not allowed/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, color: 'Pink' }), /Colour Pink/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, sizes: { S: 9 } }), /Sizes add up to 9/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, date: '2099-01-01' }), /future/);
  await refused(save(['ADMIN'], { process: 'CUT', qty: 10 }, { process: 'SHIP', qty: 999, challanNo: 'X' }), /Row 2/); // one bad row stops the whole file
  assert.equal(await db.productionEntry.count({ where: { styleId: style.id } }), count);
});

test('two people cannot use the same pieces', { skip }, async () => {
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => save(['SHIPMENT'], { process: 'SHIP', qty: 40, challanNo: 'INV-2' })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1); // 50 packed: only one 40 fits
  assert.equal((await row()).packedStock, 10);
});

test('a reversal keeps the history, and is refused when later steps used the pieces', { skip }, async () => {
  const entries = await api.entries(undefined, undefined, undefined, style.id);
  const find = (p) => entries.find((e) => e.process === p);
  await refused(api.reverse(find('CUT').id, { reason: 'wrong' }, as('CUTTING')), /Later steps/);
  const ship = entries.find((e) => e.process === 'SHIP' && e.qty === 40);
  await api.reverse(ship.id, { reason: 'wrong invoice' }, as('SHIPMENT'));
  await refused(api.reverse(ship.id, { reason: 'again' }, as('SHIPMENT')), /already reversed/);
  assert.equal((await row()).packedStock, 50);
  assert.equal((await api.entries('SHIP', undefined, undefined, style.id)).length, 3);
});

test('import rows find the style by job no., and dry run saves nothing', { skip }, async () => {
  const count = await db.productionEntry.count({ where: { styleId: style.id } });
  const r = await api.create({ dryRun: true, entries: [{ date, process: 'CUT', jobNo: order.jobNo, color: 'Black', qty: 5 }, { date, process: 'CUT', jobNo: 'NOPE', color: 'Black', qty: 5 }] }, as('CUTTING'));
  assert.equal(r.valid, 1); assert.match(r.errors[0], /Row 2: Job NOPE not found/);
  assert.equal(await db.productionEntry.count({ where: { styleId: style.id } }), count);
});

test('DHU and OQL come from their own checks; a voided check leaves both', { skip }, async () => {
  const check = (x) => api.addCheck({ date, styleId: style.id, lineId: line.id, checkType: 'END_LINE', ...x }, as('QUALITY'));
  await check({ checkedQty: 200, defectiveQty: 8, defects: [{ name: 'Broken stitch', qty: 7 }, { name: 'Oil spot', qty: 3 }] });
  await check({ checkType: 'AUDIT', result: 'PASS', checkedQty: 80, defectiveQty: 2, defects: [{ name: 'Oil spot', qty: 2 }] });
  const wrong = await check({ checkedQty: 10, defectiveQty: 10, defects: [{ name: 'Skip stitch', qty: 10 }] });
  await api.voidCheck(wrong.id, { reason: 'typed twice' }, as('QUALITY'));
  const q = await api.quality(date, date);
  assert.deepEqual([q.dhu, q.oql], [5, 2.5]);
  await refused(check({ checkedQty: 5, defectiveQty: 6, defects: [{ name: 'x', qty: 6 }] }), /more than checked/);
  const o = await api.overview(date);
  assert.equal(o.lines.find((l) => l.lineId === line.id).hours[1], 300);
});
