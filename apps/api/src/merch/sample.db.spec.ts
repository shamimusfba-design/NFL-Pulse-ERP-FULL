// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Tech pack → proto → salesman → decision → PO → PP sample → file handover → bulk cutting, against a real PostgreSQL database.
 * Run: MERCH_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:merch:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { OrdersController } from '../orders';
import { CadController } from '../cad';
import { PlanningController } from '../planning';
import { persistImportedOrder } from '../order-import/order-import.persist';
import { ProductionController } from '../production/production.controller';
import { PlanningApprovalsController } from '../planning-approvals/planning-approvals.controller';
import { BulkMerchController } from './bulk-merch.controller';
import { SampleMerchController } from './sample-merch.controller';
import { SampleStyleController } from './sample-style.controller';

const RUN = !!process.env.MERCH_DB_TEST;
let db: any, c: any;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase();
const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10), later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const open = (id: string) => db.task.findMany({ where: { entityId: id, status: 'PENDING' }, select: { title: true, ownerRoleCode: true, ownerUserId: true, module: true } });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BOTH'], ['other', 'MERCH_BULK'], ['splan', 'SAMPLE'], ['plan', 'PLANNING'], ['cad', 'CAD'], ['ie', 'IE'], ['cut', 'CUTTING']]) {
    const u = await db.user.create({ data: { email: `${k}.${tag}@merch.test`, name: k, passwordHash: 'x' } }); U[k] = { id: u.id, name: k, roles: [role] };
  }
  c = { dev: new SampleStyleController(db), sheet: new SampleMerchController(db), bulk: new BulkMerchController(db), pa: new PlanningApprovalsController(db), orders: new OrdersController(db), cad: new CadController(db), prod: new ProductionController(db), ta: new PlanningController(db) };
});
after(async () => { if (db) await db.$disconnect(); });

const colors = [{ color: 'Black', qty: 2 }], fabric = [['Body', 'S/J', '2', '2']];
async function makeAndSend(id: string, kind: string) {
  const d = await c.dev.order(id, { kind, colors, fabric, requiredDate: later(10) }, as('merch'));
  await rejects(c.dev.send(id, { date: today, qty: 2 }, as('splan')), /Sample Planning/);
  await rejects(c.dev.order(id, { kind, colors, fabric, requiredDate: later(10) }, as('merch')), /already ordered/);
  await c.sheet.approveTna(d.sheets.at(-1).id, { activities: { Sewing: { s: today, e: later(2) } }, plannedDelivery: later(3) }, as('splan'));
  assert.ok((await open(id)).some((t) => t.title.startsWith('Make and send') && t.ownerRoleCode === 'SAMPLE'));
  return c.dev.send(id, { date: today, qty: 2, reference: 'DHL 1' }, as('splan'));
}

test('a style from tech pack to bulk cutting', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.create({ data: { code: `ONL${tag}`, name: 'ONLY' } }), bs = await db.buyer.create({ data: { code: `BSONL${tag}`, name: 'BS-ONL' } });
  const styleNo = `15${tag}`;
  let d = await c.dev.create({ buyerId: buyer.id, styleNo, techPackDate: today, requiredDate: later(20) }, as('merch'));
  assert.equal(d.stage, 'DESIGN');
  await rejects(c.dev.create({ buyerId: buyer.id, styleNo: styleNo.toLowerCase() }, as('merch')), /already in the sample list/);
  await rejects(c.dev.order(d.id, { kind: 'Proto', colors, requiredDate: later(5) }, as('merch')), /design first/);
  await c.dev.design(d.id, { date: today, designer: 'Rima' }, as('splan'));
  await rejects(c.dev.order(d.id, { kind: 'Proto', colors, requiredDate: later(5) }, as('other')), /Only the merchandiser/);
  d = await makeAndSend(d.id, 'Proto'); assert.equal(d.state, 'WITH_BUYER');
  await rejects(c.dev.result(d.id, { result: 'REVISE', date: today }, as('merch')), /comments/);
  d = await c.dev.result(d.id, { result: 'REVISE', date: today, comments: 'Neck 1 cm up' }, as('merch')); assert.equal(d.stage, 'PROTO'); assert.equal(d.state, 'REVISE');
  await makeAndSend(d.id, 'Proto');
  d = await c.dev.result(d.id, { result: 'APPROVED', date: today }, as('merch')); assert.equal(d.stage, 'SALESMAN'); assert.equal(d.sheets.at(-1).round, 2);
  await rejects(c.dev.decide(d.id, { decision: 'ORDER', date: today, qty: 1200 }, as('merch')), /after the samples/);
  d = await makeAndSend(d.id, 'SMS'); assert.equal(d.stage, 'DECISION');
  d = await c.dev.decide(d.id, { decision: 'ORDER', date: today, qty: 1200 }, as('merch')); assert.equal(d.stage, 'WAITING_PO'); assert.equal(d.sheets.at(-1).result, 'APPROVED');
  assert.deepEqual((await open(d.id)).map((t) => t.title), [`Enter the PO: ONLY / ${styleNo}`]);

  // PO entry under the buyer's other name joins the sampled style, and starts CAD, IE and the PP sample at once
  await db.factory.upsert({ where: { code: 'NFL' }, update: {}, create: { code: 'NFL', name: 'NFL' } });
  const { order } = await c.orders.create({ buyerId: bs.id, jobType: 'NEW', styles: [{ styleNo, itemDescription: 'Top', quantity: 1200, breakdowns: [{ color: 'Black', size: 'M', qty: 1200 }], pos: [{ poNumber: `P${tag}`, totalQty: 1200, ccd: later(80) }] }] }, as('merch'));
  const s = order.styles[0];
  d = await c.dev.detail(d.id, as('merch')); assert.equal(d.styleId, s.id); assert.equal(d.stage, 'PP_SAMPLE'); assert.equal((await open(d.id)).length, 0);
  const tasks = await db.task.findMany({ where: { orderId: order.id, status: 'PENDING' }, select: { title: true, module: true, ownerRoleCode: true } });
  assert.deepEqual(tasks.map((t) => t.ownerRoleCode).sort(), ['CAD', 'IE', 'MERCH_BULK']);
  const steps = async () => Object.fromEntries((await db.merchStep.findMany({ where: { styleId: s.id } })).map((x) => [x.step, x.status]));

  // CAD finishes in its own screen: the fabric order sheet opens without waiting for IE
  await c.cad.saveConsumption(order.id, { rows: [{ styleId: s.id, color: 'Black', orderQty: 1200, fabricDescription: 'S/J 160', gsm: 160, consumptionBasis: 'KG_DOZ', requiredKg: 240 }] }, as('cad'));
  let w = await steps(); assert.equal(w.CAD, 'DONE'); assert.equal(w.FABRIC_SHEET, 'READY'); assert.equal(w.TNA, 'WAIT');
  assert.equal(await db.task.count({ where: { orderId: order.id, module: 'CAD', status: 'PENDING' } }), 0);
  await c.bulk.fabricSheet(s.id, { colorCodes: { Black: 'C1' }, lossPct: 8, finishing: ['Peach Finish'] }, as('merch'));
  await c.bulk.ie(s.id, { smv: 5.2, operations: 12, machines: 20, sampleCollected: true }, as('ie'));
  assert.equal((await steps()).TNA, 'SENT'); assert.equal(await db.task.count({ where: { orderId: order.id, module: 'IE', status: 'PENDING' } }), 0);
  const g = await c.bulk.tnaGenerate(s.id, as('plan')); assert.ok(g.rows.aop, 'peach finish has its own dates'); assert.ok(g.rows.size.s <= g.rows.pp.s && g.rows.pp.s < g.rows.cut.s);
  for (const doc of ['FABRIC_SHEET', 'TNA']) await c.pa.signed(s.id, { doc }, as('plan'));
  await rejects(c.bulk.tnaApprove(s.id, as('plan')), /fabric order sheet first/);
  await c.bulk.approveFabric(s.id, as('plan')); await c.bulk.tnaApprove(s.id, as('plan'));
  const meta = (await db.style.findUnique({ where: { id: s.id } })).sourceMetadata; assert.equal(meta.planning.taStatus, 'APPROVED'); assert.equal(meta.planning.cuttingStart.slice(0, 10), g.rows.cut.s);
  assert.equal((await steps()).FILE_HANDOVER, 'WAIT');

  // PP sample: approved with comments, which must be corrected before the file is handed over
  await makeAndSend(d.id, 'PP'); assert.equal((await steps()).PP_SAMPLE, 'SENT');
  d = await c.dev.result(d.id, { result: 'APPROVED', date: today, comments: 'Change care label' }, as('merch')); assert.equal(d.stage, 'APPROVED');
  assert.equal((await steps()).FILE_HANDOVER, 'READY');
  const departments = ['Cutting'];
  await rejects(c.bulk.handover(s.id, { departments, documents: ['MEASUREMENT'] }, as('merch')), /buyer comments/);
  await c.bulk.handover(s.id, { departments, documents: ['MEASUREMENT'], commentsDone: true }, as('merch'));

  const cut = { process: 'CUT', date: today, styleId: s.id, color: 'Black', qty: 100 };
  await rejects(c.prod.create({ entries: [cut] }, as('cut')), /PP meeting before bulk cutting/);
  await c.bulk.preProduction(s.id, { done: { Cutting: true } }, as('plan'));
  await c.bulk.sizeSet(s.id, { checks: Object.fromEntries(['Test cutting', 'Test sewing', 'Finishing', 'Measurement check'].map((k) => [k, true])), note: 'OK' }, as('splan'));
  await c.bulk.thread(s.id, { lines: [{ name: '40/2', metersPerPc: 100 }] }, as('ie'));
  await c.bulk.ppMeeting(s.id, { date: today }, as('merch'));
  assert.equal((await c.prod.create({ entries: [cut] }, as('cut'))).saved, 1);
});

test('a PO without samples gets its own row; it can be joined to the sampled style by hand', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.findFirst({ where: { code: `ONL${tag}` } });
  const d = await c.dev.create({ buyerId: buyer.id, styleNo: `A${tag}`, rounds: [] }, as('merch'));
  await c.dev.design(d.id, { date: today }, as('merch'));
  assert.equal((await c.dev.detail(d.id, as('merch'))).stage, 'DECISION');
  const { order } = await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', styles: [{ styleNo: `B${tag}`, quantity: 10, breakdowns: [{ color: 'Red', size: 'M', qty: 10 }], pos: [{ poNumber: `Q${tag}`, totalQty: 10, ccd: later(60) }] }] }, as('merch'));
  const own = await db.sampleStyle.findUnique({ where: { styleId: order.styles[0].id } }); assert.equal(own.styleNo, `B${tag}`);
  const x = await c.dev.link(d.id, { styleId: order.styles[0].id }, as('merch'));
  assert.equal(x.stage, 'PP_SAMPLE'); assert.equal(await db.sampleStyle.findUnique({ where: { id: own.id } }), null);
  const z = await c.dev.create({ buyerId: buyer.id, styleNo: `Z${tag}` }, as('merch'));
  await rejects(c.dev.decide(z.id, { decision: 'DROP', date: today }, as('merch')), /why/);
  assert.equal((await c.dev.decide(z.id, { decision: 'DROP', date: today, note: 'Price' }, as('merch'))).stage, 'DROPPED'); assert.equal((await open(z.id)).length, 0);
});

test('an imported PO opens the same work; the T&A saved in its own screen is the T&A of the workflow; a returned sample order is sent again', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.findFirst({ where: { code: `ONL${tag}` } }), styleNo = `I${tag}`;
  const colors2 = [{ color: 'Blue', totalQty: 100, sizes: [{ size: 'M', qty: 100 }] }];
  await persistImportedOrder({ prisma: db, buyerId: buyer.id, userId: U.merch.id, merchandiserId: U.merch.id, approveNeedReview: true, preview: {
    parserFamily: 'BESTSELLER', parserVersion: '1', sourceFileName: 'po.pdf', warnings: [], validation: { status: 'VALIDATED', checks: [] },
    styles: [{ styleNo, totalQty: 100, colors: colors2, orderReferences: [{ reference: `R${tag}`, referenceType: 'PO', totalQty: 100, ccd: later(80), colors: colors2 }] }] } });
  const s = await db.style.findFirst({ where: { styleNo }, include: { order: true } });
  assert.deepEqual((await db.task.findMany({ where: { orderId: s.orderId, status: 'PENDING' } })).map((t) => t.ownerRoleCode).sort(), ['CAD', 'IE', 'MERCH_BULK']);

  const dev = await db.sampleStyle.findUnique({ where: { styleId: s.id } });
  let d = await c.dev.order(dev.id, { kind: 'PP', colors: [{ color: 'Blue', qty: 2 }], fabric, requiredDate: later(10) }, as('merch'));
  await c.sheet.returnSheet(d.sheets.at(-1).id, { reason: 'Fabric missing' }, as('splan'));
  d = await c.dev.detail(dev.id, as('merch')); assert.equal(d.state, 'RETURNED');
  await rejects(c.sheet.resubmit(d.sheets.at(-1).id, { buyerName: 'ONLY', styleNo, sampleTypes: ['PP'], colors: [], fabric }, as('merch')), /at least one colour/);
  await c.sheet.resubmit(d.sheets.at(-1).id, { buyerName: 'ONLY', styleNo, sampleTypes: ['PP'], colors: [{ color: 'Blue', qty: 3 }], fabric, requiredDate: later(12) }, as('merch'));
  d = await c.dev.detail(dev.id, as('merch')); assert.equal(d.state, 'PLANNING'); assert.equal(d.sheets.length, 1); assert.equal(d.sheets[0].qty, 3);
  assert.equal(d.can.merch, true); assert.equal((await c.dev.detail(dev.id, as('other'))).can.merch, false); assert.equal((await c.dev.detail(dev.id, as('splan'))).can.plan, true);
  assert.deepEqual((await open(d.sheets[0].id)).map((t) => t.title.split(':')[0]).sort(), ['Lab dip', 'Sample TNA', 'Trims ordering'], 'the returned task is closed');

  await c.cad.saveConsumption(s.orderId, { rows: [{ styleId: s.id, color: 'Blue', orderQty: 100, fabricDescription: 'S/J 160', gsm: 160, consumptionBasis: 'KG_DOZ', requiredKg: 20 }] }, as('cad'));
  await c.bulk.fabricSheet(s.id, { colorCodes: { Blue: 'C1' }, lossPct: 8 }, as('merch'));
  await c.bulk.ie(s.id, { smv: 5, operations: 12, machines: 20, sampleCollected: true }, as('ie'));
  await c.bulk.tnaGenerate(s.id, as('plan'));
  for (const doc of ['FABRIC_SHEET', 'TNA']) await c.pa.signed(s.id, { doc }, as('plan'));
  await c.bulk.approveFabric(s.id, as('plan'));
  const rows = (await db.merchStep.findUnique({ where: { styleId_step: { styleId: s.id, step: 'TNA' } } })).data.rows;
  await rejects(c.bulk.tnaEdit(s.id, { rows: { ...rows, pp: { s: rows.pp.s, e: later(70) } } }, as('plan')), /one date/);
  const plan = (await db.style.findUnique({ where: { id: s.id } })).sourceMetadata.planning;
  const dates = Object.fromEntries(Object.entries(plan).filter(([k, v]) => typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) && /(Start|End|Date|Inspection)$/.test(k) && !/^ta/.test(k)));
  await c.ta.saveTa(s.orderId, { styles: [{ styleId: s.id, ...dates, cuttingStart: later(45) }], approve: true, capacityOverride: true }, as('plan'));
  const step = await db.merchStep.findUnique({ where: { styleId_step: { styleId: s.id, step: 'TNA' } } });
  assert.equal(step.status, 'DONE'); assert.equal(step.data.rows.cut.s, later(45));
});
