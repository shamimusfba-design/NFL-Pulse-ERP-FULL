// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Merchandiser's desk, sub-contract, sample schedule, HR and reports against a real PostgreSQL database.
 * Run: DESK_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:desk:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { OrdersController } from '../orders';
import { PlanningRecordsController } from '../planning-records/planning-records.controller';
import { ProductionController } from '../production/production.controller';
import { ManagementController } from '../management/management.controller';
import { ReportsController } from '../management/reports.controller';
import { SampleScheduleController } from '../samples/schedule.controller';
import { HrController } from '../hr/hr.controller';
import { BulkMerchController } from './bulk-merch.controller';

const RUN = !!process.env.DESK_DB_TEST, opt = { skip: !RUN, timeout: 60000 };
let db: any, c: any, job: any, jobNo: string;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase();
const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10), later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BULK'], ['other', 'MERCH_BULK'], ['head', 'MERCH_HEAD'], ['print', 'PRINTING'], ['cut', 'CUTTING'], ['sample', 'SAMPLE'], ['hr', 'HR'], ['cad', 'CAD']]) {
    const r = await db.role.findUnique({ where: { code: role } }), u = await db.user.create({ data: { email: `${k}.${tag}@desk.test`, name: k, passwordHash: 'x', roles: { create: { roleId: r.id } } } }); U[k] = { id: u.id, name: k, roles: [role] };
  }
  c = { bulk: new BulkMerchController(db), orders: new OrdersController(db), rec: new PlanningRecordsController(db), prod: new ProductionController(db), man: new ManagementController(db), rep: new ReportsController(db), plan: new SampleScheduleController(db), hr: new HrController(db) };
  const buyer = await db.buyer.create({ data: { code: `D${tag}`, name: `Desk ${tag}` } });
  const { order } = await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', styles: [{ styleNo: `D${tag}`, itemDescription: 'Top', quantity: 1000, breakdowns: [{ color: 'Black', size: 'M', qty: 1000 }], pos: [{ poNumber: `P${tag}`, totalQty: 1000, ccd: later(60) }] }] }, as('merch'));
  job = order.styles[0]; jobNo = order.jobNo; await db.style.update({ where: { id: job.id }, data: { printEmbType: 'Print' } });
});
after(async () => { if (db) await db.$disconnect(); });

test('a merchandiser sees only own jobs, the head sees all; only the head gives a job to another', opt, async () => {
  const find = async (k: string) => (await c.bulk.list(as(k), undefined, undefined, undefined, undefined, '1', '1')).rows.find((r: any) => r.styleId === job.id);
  assert.equal((await find('merch')).mine, true); assert.equal(await find('other'), undefined); assert.equal((await find('head')).mine, false);
  await rejects(c.bulk.assign({ styleIds: [job.id], merchandiserId: U.other.id }, as('merch')), /not allowed/i);
  await rejects(c.bulk.assign({ styleIds: [job.id], merchandiserId: U.cad.id }, as('head')), /merchandiser/);
  assert.equal((await c.bulk.assign({ styleIds: [job.id], merchandiserId: U.other.id }, as('head'))).orders, 1);
  assert.equal((await find('other')).mine, true); assert.equal(await find('merch'), undefined);
  await rejects(c.bulk.fields(job.id, { fob: 3 }, as('merch')), /Only the job merchandiser/);
  await c.bulk.assign({ styleIds: [job.id], merchandiserId: U.merch.id }, as('head'));
});
test('colour and size: total must fit, and a colour with production stays', opt, async () => {
  const rows = (a: number, b: number) => [{ color: 'Black', size: 'M', qty: a }, { color: 'White', size: 'M', qty: b }];
  await rejects(c.bulk.breakdown(job.id, { rows: rows(600, 300) }, as('merch')), /total is 900/);
  await c.bulk.breakdown(job.id, { rows: rows(600, 400) }, as('merch'));
  await db.merchStep.updateMany({ where: { styleId: job.id, step: 'PP_MEETING' }, data: { status: 'DONE', doneAt: new Date() } });
  await c.prod.create({ entries: [{ date: today, process: 'CUT', styleId: job.id, color: 'Black', qty: 500 }] }, as('cut'));
  await rejects(c.bulk.breakdown(job.id, { rows: [{ color: 'White', size: 'M', qty: 1000 }] }, as('merch')), /Black already has production/);
});
test('a print work order counts the challans of the floor', opt, async () => {
  const wo = { styleId: job.id, workOrderNo: `WO-${tag}`, vendorName: `Print House ${tag}`, processType: 'PRINTING', orderQty: 400, expectedReturnDate: later(5) };
  await rejects(c.rec.subcontract({ ...wo, isNew: true }, as('cad')), /cannot change/);
  await c.rec.subcontract({ ...wo, isNew: true }, as('merch'));
  const row = async () => (await c.rec.subcontracts(as('merch'))).rows.filter((r: any) => r.styleId === job.id);
  assert.deepEqual((await row()).map((r: any) => [r.status, r.sentQty]), [['NOT_SENT', 0]]);
  const move = (process: string, qty: number, more = {}) => c.prod.create({ entries: [{ date: today, process, styleId: job.id, color: 'Black', qty, party: `print house-${tag}`, challanNo: `C${process}${qty}`, ...more }] }, as('print'));
  await move('PRINT_SEND', 300); await move('PRINT_RECEIVE', 200, { rejectQty: 10 });
  const [r] = await row(); assert.deepEqual([r.workOrderNo, r.sentQty, r.receivedQty, r.rejectQty, r.balanceQty, r.toSendQty, r.status], [wo.workOrderNo, 300, 200, 10, 90, 100, 'IN_PROGRESS']);
  assert.ok((await c.prod.parties('PRINT_SEND')).includes(wo.vendorName), 'the work order spelling is offered');
  assert.equal((await c.prod.parties('PRINT_SEND')).filter((x: string) => x.toUpperCase().includes(tag)).length, 1, 'one name per supplier');
});
test('line plan and reports read the same entries', opt, async () => {
  const p = (await c.man.sewingPlan()).find((r: any) => r.id === job.id); assert.equal(p.CUT, 500); assert.equal(p.sewingStatus, 'NO_LINE');
  const r = (await c.rep.production(today, today)).rows.find((x: any) => x.buyer === `Desk ${tag}`); assert.deepEqual([r.CUT, r.PRINT_SEND, r.reject], [500, 300, 10]);
  assert.equal((await c.rep.leadTime()).find((x: any) => x.id === job.id).CUT, today);
  assert.ok((await c.rep.quality(today, today)).rows.find((x: any) => x.id === job.id).reject === 10);
  await rejects(c.rep.production('2026-02-31', today), /not valid/);
  const f = await c.rep.fabric(); assert.ok(Array.isArray(f.dyeing) && Array.isArray(f.finished));
  assert.ok((await c.rep.entryStatus()).desks.find((d: any) => d.name === 'Cutting').today > 0);
});
test('sample schedule: a second import keeps what was changed in the ERP', opt, async () => {
  const month = `20${10 + Math.floor(Math.random() * 15)}-0${1 + Math.floor(Math.random() * 9)}`, row = { category: 'SMS', buyer: `B${tag}`, styleNo: `S${tag}`, types: ['SMS'], color: 'Red', qty: 20, stage: 'Fabric due', sewClose: '2026-10-10' }, two = { ...row, color: 'Blue' };
  await rejects(c.plan.load(as('hr'), { month, rows: [row] }), /not allowed/i);
  assert.equal((await c.plan.load(as('sample'), { month, rows: [row, two] })).added, 2);
  const line = (await c.plan.list(as('sample'), month)).rows.find((r: any) => r.styleNo === `S${tag}` && r.color === 'Red');
  await rejects(c.plan.save(as('sample'), line.id, { deliveredQty: 21 }), /more than 20/);
  const saved = await c.plan.save(as('sample'), line.id, { deliveredQty: 20, stage: 'Sewing ok' }); assert.deepEqual([saved.sewnQty, saved.delivery, saved.deliveredOn], [20, 'DELIVERED', today]);
  const again = await c.plan.load(as('sample'), { month, rows: [{ ...row, stage: 'Need cut' }, { ...two, stage: 'Need cut' }] }); assert.deepEqual([again.added, again.updated, again.kept], [0, 1, 1]);
  assert.deepEqual((await c.plan.list(as('sample'), month)).rows.filter((r: any) => r.styleNo === `S${tag}`).map((r: any) => [r.color, r.stage]).sort(), [['Blue', 'Need cut'], ['Red', 'Sewing ok']]);
});
test('attendance and licences', opt, async () => {
  const dept = `Dept ${tag}`, day = later(-3);
  await rejects(c.hr.saveDay(as('cad'), day, { rows: [{ factoryCode: 'NFL', department: dept, onRoll: 10, present: 9 }] }), /not allowed/i);
  await rejects(c.hr.saveDay(as('hr'), day, { rows: [{ factoryCode: 'NFL', department: dept, onRoll: 10, present: 9, leave: 2 }] }), /more than the roll/);
  await c.hr.saveDay(as('hr'), day, { rows: [{ factoryCode: 'NFL', department: dept, onRoll: 10, present: 8, leave: 1 }] });
  const next = (await c.hr.attendance(as('hr'), later(-2))).rows.find((r: any) => r.department === dept); assert.deepEqual([next.onRoll, next.present, next.saved], [10, null, false]);
  await rejects(c.hr.saveDay(as('hr'), later(2), { rows: [{ factoryCode: 'NFL', department: dept, onRoll: 1, present: 1 }] }), /today or an earlier/);
  const { id } = await c.hr.create(as('hr'), { factoryCode: 'NFL', name: `Licence ${tag}`, expiresOn: later(20) }); const mine = async () => (await c.hr.records(as('cad'))).rows.find((r: any) => r.id === id);
  assert.equal((await mine()).state, 'SOON'); await c.hr.update(as('hr'), id, { factoryCode: 'NFL', name: `Licence ${tag}`, active: false }); assert.equal(await mine(), undefined);
});
