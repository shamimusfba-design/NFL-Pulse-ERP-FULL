// @ts-nocheck -- DB integration test
/** Planning on PostgreSQL. Run: PLANNING_DB_TEST=1 DATABASE_URL=... npx tsx --test src/planning-records/planning.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PlanningController } from '../planning';
import { PlanningBoardController } from './board.controller';

const RUN = !!process.env.PLANNING_DB_TEST, skip = !RUN, tag = Date.now().toString(36).toUpperCase(), ahead = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let db, plan, board, user, buyer, factory, small, big;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const job = async (jobNo, qty) => (await db.order.create({ data: { jobNo, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: qty, styles: { create: { styleNo: `S${jobNo}`, quantity: qty, purchaseOrders: { create: { poNumber: jobNo, totalQty: qty, ccd: new Date(ahead(400)) } } } } }, include: { styles: true } })).styles[0];
const row = async (s) => (await board.board(as('SEWING'))).jobs.find((j) => j.id === s.id);
const dates = (s, more = {}) => ({ styleId: s.id, cuttingStart: ahead(330), cuttingEnd: ahead(333), fileHandoverDate: ahead(320), trimsInhouseDate: ahead(325), sewingStartDate: ahead(335), sewingEnd: ahead(340), ...more });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); plan = new PlanningController(db); board = new PlanningBoardController(db);
  user = await db.user.create({ data: { email: `pl.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `P${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test factory' } });
  small = await job(`P${tag}`, 100); big = await job(`Q${tag}`, 90_000_000);
});
after(async () => {
  if (!RUN) return;
  await db.productionEntry.deleteMany({ where: { styleId: { in: [small.id, big.id] } } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.task.deleteMany({ where: { orderId: { in: [small.orderId, big.orderId] } } });
  await db.order.deleteMany({ where: { buyerId: buyer.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('all staff read the board, only Planning saves a T&A', { skip }, async () => {
  const b = await board.board(as('SEWING')); assert.equal(b.can, false); assert.equal(b.jobs.find((j) => j.id === small.id).ta, 'NONE');
  await refused(plan.saveTa(small.orderId, { approve: false, styles: [dates(small)] }, as('SEWING')), /Planning access/);
  await refused(plan.saveTa(small.orderId, { approve: false, styles: [dates(small, { cuttingEnd: ahead(320) })] }, as('PLANNING')), /finish/i);
});
test('approval needs the signed copy, a changed date needs a reason', { skip }, async () => {
  await refused(plan.saveTa(small.orderId, { approve: true, styles: [dates(small)] }, as('PLANNING')), /signed paper/);
  await plan.saveTa(small.orderId, { approve: true, signedCopy: true, styles: [dates(small)] }, as('PLANNING'));
  assert.equal((await row(small)).ta, 'APPROVED');
  await refused(plan.saveTa(small.orderId, { approve: true, styles: [dates(small, { sewingEnd: ahead(342) })] }, as('PLANNING')), /reason/);
  await plan.saveTa(small.orderId, { approve: true, replanReason: 'Line full', styles: [dates(small, { sewingEnd: ahead(342) })] }, as('PLANNING'));
  const r = await row(small); assert.equal(r.version, 2); assert.equal(r.steps.find((s) => s.key === 'sewing').end, ahead(342));
});
test('a job over capacity is refused with the slots, and approved only with a reason', { skip }, async () => {
  const body = { approve: true, signedCopy: true, styles: [dates(big)] };
  await refused(plan.saveTa(big.orderId, body, as('PLANNING')), /"code":"CAPACITY".*cutting/i);
  await refused(plan.saveTa(big.orderId, { ...body, capacityOverride: true }, as('PLANNING')), /Write why/);
  await plan.saveTa(big.orderId, { ...body, capacityOverride: true, remarks: 'Subcontract' }, as('PLANNING'));
  const load = await board.load(as('SEWING'), ahead(330).slice(0, 7), '2'), mine = load.rows.filter((r) => r.styleId === big.id && r.section === 'cutting');
  assert.equal(Math.round(mine.reduce((a, r) => a + r.part, 0)), 90_000_000); await refused(board.load(as('SEWING'), 'x'), /one to six/);
});
test('cutting entries close the cutting step on the board', { skip }, async () => {
  assert.equal((await row(small)).steps.find((s) => s.key === 'cutting').done, false);
  await db.productionEntry.create({ data: { entryDate: new Date(ahead(0)), process: 'CUT', styleId: small.id, color: 'Black', qty: 98, createdById: user.id } });
  const s = (await row(small)).steps.find((x) => x.key === 'cutting'); assert.equal(s.done, true); assert.equal(s.on, ahead(0));
});
