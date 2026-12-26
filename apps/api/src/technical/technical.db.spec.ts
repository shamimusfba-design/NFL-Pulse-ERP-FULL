// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Size set, PP meeting and its points against a real PostgreSQL database.
 * Run: TECHNICAL_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:technical:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { BulkMerchController } from '../merch/bulk-merch.controller';
import { OrdersController } from '../orders';
import { TasksController } from '../tasks/tasks.controller';
import { TechnicalController } from './technical.controller';

const RUN = !!process.env.TECHNICAL_DB_TEST, opt = { skip: !RUN, timeout: 60000 };
let db: any, c: any, bulk: any, s: any;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase(), day = (n = 0) => new Date(Date.now() + 6 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const ok = { result: 'OK' }, all = Object.fromEntries(['Test cutting', 'Test sewing', 'Finishing', 'Measurement check'].map((k) => [k, ok]));
const step = async (k: string) => (await db.merchStep.findUnique({ where: { styleId_step: { styleId: s.id, step: k } } })).status, set = (k: string, status: string, data?: any) => db.merchStep.update({ where: { styleId_step: { styleId: s.id, step: k } }, data: { status, ...(data ? { data } : {}) } }), row = async () => (await c.jobs()).rows.find((r: any) => r.styleId === s.id);
const open = (title: string) => db.task.count({ where: { entityId: s.id, status: 'PENDING', title: { startsWith: title } } });

const CHART = [{ garment: 'TOP', rows: [{ point: 'A1 CHEST', tol: 1, spec: { M: 49 } }] }];
before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BULK'], ['tech', 'TECHNICAL'], ['room', 'SAMPLE'], ['plan', 'PLANNING'], ['cut', 'CUTTING'], ['cad', 'CAD']]) { const r = await db.role.findUnique({ where: { code: role } }), u = await db.user.create({ data: { email: `${k}.${tag}@tech.test`, name: k, passwordHash: 'x', roles: { create: { roleId: r.id } } } }); U[k] = { id: u.id, name: k, roles: [role] }; }
  c = new TechnicalController(db); bulk = new BulkMerchController(db); const buyer = await db.buyer.create({ data: { code: `T${tag}`, name: `Tech ${tag}` } });
  const { order } = await new OrdersController(db).create({ buyerId: buyer.id, styles: [{ styleNo: `S${tag}`, quantity: 100, metadata: { sheet: { measures: CHART } }, breakdowns: [{ color: 'Black', size: 'M', qty: 100 }], pos: [{ poNumber: `P${tag}`, totalQty: 100, ccd: day(60) }] }] }, as('merch')); s = order.styles[0];
  for (const k of ['CAD', 'IE', 'PP_SAMPLE', 'THREAD', 'FABRIC_SHEET', 'TNA']) await set(k, 'DONE'); await set('FILE_HANDOVER', 'DONE', { departments: ['Cutting', 'CAD'] }); await set('PRE_PRODUCTION', 'READY');
});
after(async () => { if (db) await db.$disconnect(); });

test('a department ticks its own file, Planning any', opt, async () => {
  await rejects(bulk.preProduction(s.id, { done: { Cutting: true } }, as('merch')), /not allowed/);
  await bulk.preProduction(s.id, { done: { Cutting: true, CAD: true } }, as('cut')); assert.deepEqual((await row()).preWait, ['CAD']);
  await bulk.preProduction(s.id, { done: { CAD: true } }, as('cad')); assert.equal(await step('SIZE_SET'), 'READY');
});
test('the measurement chart of the PO sheet comes to the size set', opt, async () => {
  const j = await c.job(s.id, as('tech')); assert.deepEqual(j.sheetMeasures, CHART); assert.deepEqual(j.size.measure, [], 'nothing is saved for Technical');
});
test('the size set ends when every check is right', opt, async () => {
  await rejects(c.sizeSet(s.id, { checks: all }, as('merch')), /not allowed/);
  await rejects(c.sizeSet(s.id, { checks: { 'Test sewing': ok } }, as('room')), /not allowed/); // the sample room works before the order
  await c.sizeSet(s.id, { checks: { ...all, 'Test sewing': { result: 'PROBLEM', note: 'Neck waves' } }, note: 'Report' }, as('tech'));
  assert.deepEqual((await row()).problems.map((p: any) => p.note), ['Neck waves']); await rejects(c.sizeSet(s.id, { finish: true }, as('tech')), /Solve first/);
  await c.sizeSet(s.id, { checks: { 'Test sewing': ok }, finish: true }, as('tech')); assert.equal(await step('PP_MEETING'), 'READY'); assert.equal((await row()).found[0].fixedOn, day()); assert.equal(await open('Call PP meeting'), 1);
  await c.back(s.id, { step: 'SIZE_SET', reason: 'New pattern' }, as('tech')); assert.equal(await step('SIZE_SET'), 'READY'); assert.equal(await step('PP_MEETING'), 'WAIT'); assert.equal(await open('Call PP meeting'), 0); assert.equal(await open('Size set'), 1);
  await c.sizeSet(s.id, { finish: true }, as('tech')); assert.equal(await step('PP_MEETING'), 'READY'); assert.equal(await open('Call PP meeting'), 1);
});
test('the meeting gives its points to the departments', opt, async () => {
  await rejects(c.call(s.id, { date: day(-1) }, as('plan')), /from today/); await c.call(s.id, { date: day(), time: '10:00' }, as('plan')); assert.equal((await row()).call.time, '10:00');
  await rejects(c.meeting(s.id, { date: day(1) }, as('merch')), /was held/); await rejects(c.meeting(s.id, { date: day(), points: [{ text: 'x', owner: '' }] }, as('merch')), /Who does it/);
  await c.meeting(s.id, { date: day(), people: ['Cutting', 'IE', 'Someone'], points: [{ text: 'New marker: size L', owner: 'CAD', due: day(-1) }, { text: 'Lay 24 h', owner: 'Cutting' }] }, as('merch'));
  let r = await row(); assert.deepEqual(r.points.map((p: any) => [p.owner, p.text, p.done]), [['CAD', 'New marker: size L', false], ['Cutting', 'Lay 24 h', false]]); assert.equal(r.points[0].due, day(-1)); assert.deepEqual((await c.job(s.id, as('merch'))).meeting.people, ['Cutting', 'IE']);
  await rejects(c.point(r.points[0].id, { done: true }, as('cut')), /not allowed/); await c.point(r.points[1].id, { done: true }, as('cut'));
  await new TasksController(db).update(r.points[0].id, { status: 'COMPLETED' }, as('cad')); r = await row(); assert.equal(r.points.every((p: any) => p.done), true);
  await c.add(s.id, { points: [{ text: 'Check shade', owner: 'Quality' }] }, as('tech')); assert.equal((await row()).points.length, 3);
});
test('the meeting is taken back only before cutting', opt, async () => {
  await rejects(c.back(s.id, { step: 'SIZE_SET', reason: 'x' }, as('tech')), /meeting back first/); assert.equal((await c.job(s.id, as('merch'))).can.backMeet, true);
  await c.back(s.id, { step: 'PP_MEETING', reason: 'Wrong job' }, as('merch')); assert.equal(await step('PP_MEETING'), 'READY'); assert.equal((await row()).points.filter((p: any) => !p.done).length, 0);
  await c.meeting(s.id, { date: day() }, as('merch')); await db.productionEntry.create({ data: { entryDate: new Date(day()), process: 'CUT', styleId: s.id, color: 'Black', qty: 1, createdById: U.cut.id } });
  await rejects(c.back(s.id, { step: 'PP_MEETING', reason: 'x' }, as('merch')), /Cutting has started/);
});
test('a further lot needs no papers and no size set, unless Technical asks for one', opt, async () => {
  await db.order.update({ where: { id: s.orderId }, data: { jobNo: `50011 2nd ${tag}` } }); await db.productionEntry.deleteMany({ where: { styleId: s.id } });
  for (const k of ['PRE_PRODUCTION', 'SIZE_SET', 'PP_MEETING']) await set(k, 'WAIT', {}); await set('FILE_HANDOVER', 'READY', {});
  await bulk.handover(s.id, { departments: ['Cutting'], documents: [] }, as('merch')); await bulk.preProduction(s.id, { done: { Cutting: true } }, as('cut')); let r = await row(); assert.deepEqual([r.stage, r.checks, r.next], ['Report correction', 1, 'Report correction']);
  await c.sizeSet(s.id, { route: 'FULL' }, as('tech')); r = await row(); assert.deepEqual([r.stage, r.checks], ['Size set', 4]); await rejects(c.sizeSet(s.id, { finish: true }, as('tech')), /Not done yet/);
  await c.sizeSet(s.id, { checks: { 'Test sewing': { result: 'PROBLEM', note: 'Neck' } } }, as('tech')); await rejects(c.sizeSet(s.id, { route: 'BULK' }, as('tech')), /Solve the open problem/); await c.sizeSet(s.id, { checks: { 'Test sewing': ok } }, as('tech'));
  await c.sizeSet(s.id, { route: 'BULK', checks: { 'Report correction': ok }, finish: true }, as('tech')); assert.equal(await step('PP_MEETING'), 'READY'); assert.equal((await db.merchStep.findUnique({ where: { styleId_step: { styleId: s.id, step: 'SIZE_SET' } } })).data.checks['Test sewing'].result, 'OK', 'the checks made before stay');
});
