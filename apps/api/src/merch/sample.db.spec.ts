// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Tech pack → proto → salesman → decision → PO → PP sample → file handover → bulk cutting, against a real PostgreSQL database.
 * Run: MERCH_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:merch:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import { ProductionStatusController } from '../management/production-status.controller';
import { jobKeyOf } from '../quota/quota.data';
import { jobAlias } from '../quota/quota.rules';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { OrdersController } from '../orders';
import { TechnicalController } from '../technical/technical.controller';
import { CadController } from '../cad';
import { PlanningController } from '../planning';
import { ProductionController } from '../production/production.controller';
import { PlanningApprovalsController } from '../planning-approvals/planning-approvals.controller';
import { BulkMerchController } from './bulk-merch.controller';
import { SampleMerchController } from './sample-merch.controller';
import { SampleStyleController } from './sample-style.controller';
import { SampleFabricController } from '../samples/fabric.controller';
import { SampleScheduleController } from '../samples/schedule.controller';
import { SampleRoomController } from './sample-room.controller';
import { SampleTrackingController } from './sample-tracking.controller';
import { MerchDashboardController } from './dashboard.controller';
import { TrackingController } from './tracking.controller';
import { CostController } from './cost.controller';
import { YarnController } from '../yarn-knit/yarn.controller';

const RUN = !!process.env.MERCH_DB_TEST;
let db: any, c: any;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase();
const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10), later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const open = (id: string) => db.task.findMany({ where: { entityId: id, status: 'PENDING' }, select: { title: true, ownerRoleCode: true, ownerUserId: true, module: true } });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BOTH'], ['other', 'MERCH_BULK'], ['splan', 'SAMPLE'], ['tech', 'TECHNICAL'], ['plan', 'PLANNING'], ['cad', 'CAD'], ['ie', 'IE'], ['cut', 'CUTTING'], ['head', 'MERCH_HEAD'], ['room', 'SAMPLE'], ['print', 'PRINTING'], ['knit', 'KNITTING'], ['trims', 'TRIMS_STORE']]) {
    const u = await db.user.create({ data: { email: `${k}.${tag}@merch.test`, name: k, passwordHash: 'x' } }); U[k] = { id: u.id, name: k, roles: k === 'splan' ? ['SAMPLE', 'PLANNING'] : [role] }; // splan: one person for the steps of both
  }
  c = { room: new SampleRoomController(db), dash: new MerchDashboardController(db), track: new SampleTrackingController(db), jobs: new TrackingController(db), cost: new CostController(db), dev: new SampleStyleController(db), sheet: new SampleMerchController(db), sched: new SampleScheduleController(db), bulk: new BulkMerchController(db), tech: new TechnicalController(db), pa: new PlanningApprovalsController(db), orders: new OrdersController(db), cad: new CadController(db), prod: new ProductionController(db), ta: new PlanningController(db) };
});
after(async () => { if (db) await db.$disconnect(); });

const colors = [{ color: 'Black', qty: 2 }], fabric = [['Body', 'S/J', '2', '2']];
async function makeAndSend(id: string, kind: string) {
  const d = await c.dev.order(id, { kind, colors, fabric, requiredDate: later(10) }, as('merch'));
  await rejects(c.dev.send(id, { date: today, qty: 2 }, as('splan')), /Planning/);
  await rejects(c.dev.order(id, { kind, colors, fabric, requiredDate: later(10) }, as('merch')), /already ordered/);
  await rejects(c.sheet.approveTna(d.sheets.at(-1).id, { activities: { Sewing: { s: today, e: later(2) } }, plannedDelivery: later(3) }, as('room')), /not allowed/); // only Planning approves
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
  await c.cad.save(s.id, { parts: [{ part: 'Body', fabric: 'S/J 160', gsm: 160, consKgDz: 2.4 }] }, as('cad'));
  let w = await steps(); assert.equal(w.CAD, 'DONE'); assert.equal(w.FABRIC_SHEET, 'READY'); assert.equal(w.TNA, 'WAIT');
  assert.equal(await db.task.count({ where: { orderId: order.id, module: 'CAD', status: 'PENDING' } }), 0);
  await c.bulk.fabricSheet(s.id, { colorCodes: { Black: 'C1' }, lossPct: 8, finishing: ['Peach Finish'] }, as('merch'));
  await c.bulk.ie(s.id, { smv: 5.2, operations: 12, machines: 20, sampleCollected: true }, as('ie'));
  assert.equal((await steps()).TNA, 'WAIT'); await c.bulk.thread(s.id, { lines: [{ name: '40/2', metersPerPc: 100 }] }, as('ie')); // every consumption first
  assert.equal((await steps()).TNA, 'READY'); assert.equal(await db.task.count({ where: { orderId: order.id, module: 'IE', status: 'PENDING' } }), 0);
  const g = await c.bulk.tnaGenerate(s.id, as('merch')); assert.ok(g.rows.aop, 'peach finish has its own dates'); assert.ok(g.rows.size.s <= g.rows.pp.s && g.rows.pp.s < g.rows.cut.s);
  const waiting = async (role: string) => (await db.task.findMany({ where: { orderId: order.id, status: 'PENDING', ownerRoleCode: role, flowKey: null } })).map((t) => t.title.split(':')[0]).sort();
  assert.deepEqual(await waiting('MERCH_BULK'), ['PP sample', 'T&A plan']); await c.bulk.tnaSend(s.id, as('merch'));
  assert.deepEqual([await waiting('MERCH_BULK'), await waiting('PLANNING')], [['PP sample'], ['Approve T&A plan', 'Approve fabric order sheet']]); assert.equal((await steps()).TNA, 'SENT');
  for (const doc of ['FABRIC_SHEET', 'TNA']) await c.pa.signed(s.id, { doc }, as('plan'));
  await rejects(c.bulk.tnaApprove(s.id, as('plan')), /fabric order sheet first/);
  await c.bulk.approveFabric(s.id, as('plan')); await c.bulk.tnaApprove(s.id, as('plan')); assert.deepEqual(await waiting('PLANNING'), ['Release fabric to knitting']);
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
  await c.tech.sizeSet(s.id, { checks: Object.fromEntries(['Test cutting', 'Test sewing', 'Finishing', 'Measurement check'].map((k) => [k, { result: 'OK' }])), note: 'OK', finish: true }, as('tech'));
  await c.tech.meeting(s.id, { date: today }, as('merch'));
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
  const blue = [{ color: 'Blue', size: 'M', qty: 100 }];
  await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', source: { fileName: 'po.pdf', parserFamily: 'BESTSELLER' }, styles: [{ styleNo, quantity: 100, breakdowns: [], pos: [{ poNumber: `R${tag}`, totalQty: 100, ccd: later(80), breakdowns: blue }] }] }, as('merch'));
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

  await c.cad.save(s.id, { parts: [{ part: 'Body', fabric: 'S/J 160', gsm: 160, consKgDz: 2.4 }] }, as('cad'));
  await c.bulk.fabricSheet(s.id, { colorCodes: { Blue: 'C1' }, lossPct: 8 }, as('merch'));
  await c.bulk.ie(s.id, { smv: 5, operations: 12, machines: 20, sampleCollected: true }, as('ie')); await c.bulk.thread(s.id, { lines: [{ name: '40/2', metersPerPc: 100 }] }, as('ie'));
  await c.bulk.tnaGenerate(s.id, as('merch')); await c.bulk.tnaSend(s.id, as('merch'));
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

test('the sample room writes progress, a wrong step is taken back, and the schedule shows the sample once', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.create({ data: { code: `NMT${tag}`, name: `NAME IT ${tag}` } }), styleNo = `R${tag}`, back = (who = 'merch', reason = 'Mistake') => c.dev.takeBack(id, { reason }, as(who));
  let d = await c.dev.create({ buyerId: buyer.id, styleNo, rounds: ['Proto', 'SMS'] }, as('merch')); const id = d.id; assert.equal(d.merchandiser, 'merch'); assert.equal(d.back, null);
  await rejects(back(), /nothing to take back/);
  await c.dev.design(id, { date: today }, as('splan')); d = await back('splan'); assert.equal(d.stage, 'DESIGN'); await c.dev.design(id, { date: today }, as('splan'));
  const order = () => c.dev.order(id, { kind: 'Proto', colors: [{ color: 'Red', qty: 2 }, { color: 'Blue', qty: 3 }], requiredDate: later(10) }, as('merch')), dates = (x: any) => c.sheet.approveTna(x.sheets.at(-1).id, { activities: { Sewing: { s: today, e: later(2) } }, plannedDelivery: later(3) }, as('splan'));
  d = await order(); const no = d.sheets[0].sheetNo; await rejects(back('splan'), /department that saved/); d = await back(); assert.equal(d.sheets.length, 0); assert.equal(d.state, 'TO_ORDER');
  d = await order(); await rejects(c.dev.progress(id, { stage: 'Need cut' }, as('splan')), /in the sample room/); await dates(d);
  assert.equal(d.sheets[0].sheetNo, no, 'the number of an order taken back is used again');
  await rejects(c.dev.progress(id, { stage: 'Need cut' }, as('merch')), /./); await rejects(c.dev.progress(id, { stage: 'Sewing running', sewnQty: 6 }, as('splan')), /more than 5/);
  await rejects(c.dev.progress(id, { stage: 'Need cut', track: { cut: later(1) } }, as('splan')), /future/); d = await c.dev.progress(id, { stage: 'Print / Emb out', track: { cut: today, printOut: today, printTo: 'NCL' } }, as('splan')); assert.deepEqual(d.sheets[0].track, { cut: today, printOut: today, printTo: 'NCL' });
  { // the same through Daily Work; an order sheet that is not approved is refused, and what is sent is taken back in its panel
    const sid = d.sheets[0].id, keys = async () => (await c.room.list(as('splan'))).rows.filter((r: any) => r.sheetId === sid).map((r: any) => r.key).sort(), step = async (step: string, day: string | undefined = today) => c.room.steps({ keys: await keys(), step, day } as any, as('splan')), now = async () => { const s = await db.sampleOrderSheet.findUnique({ where: { id: sid } }); return [s.makeStage, s.sewnQty, !!s.sentAt]; };
    const made = async (what: string, n: number[]) => c.room.made({ what, day: today, rows: (await keys()).map((key: string, i: number) => ({ key, qty: n[i] })) } as any, as('splan')), full = (await c.room.list(as('splan'))).rows.filter((r: any) => r.sheetId === sid).sort((x: any, y: any) => (x.key < y.key ? -1 : 1)).map((r: any) => r.qty); // the rows come in any order
    await step('printIn'); await db.sampleOrderSheet.update({ where: { id: sid }, data: { trimsStatus: 'IN_HOUSE' } }); await made('SEW', full); assert.deepEqual(await now(), ['Sewing ok', 5, false]); await made('SEW', [0, 0]); assert.deepEqual(await now(), ['Ready for sewing', 0, false]);
    await made('DELIVER', full); assert.deepEqual(await now(), ['Sewing ok', 5, true]); assert.equal((await made('DELIVER', [0, 0])).done, 0); await back('splan'); assert.equal(await db.sampleOrderColor.count({ where: { sheetId: sid, deliveredQty: { gt: 0 } } }), 0);
    await db.sampleOrderSheet.update({ where: { id: sid }, data: { status: 'TNA_PENDING' } }); assert.equal((await step('finish')).done, 0); await db.sampleOrderSheet.update({ where: { id: sid }, data: { status: 'APPROVED' } });
  }
  d = await c.dev.progress(id, { stage: 'Sewing ok', place: 'Sample room' }, as('splan')); assert.equal(d.sheets[0].sewnQty, 5); assert.equal(d.sheets[0].makeStage, 'Sewing ok');

  // the Excel of the same month has this style too: the ERP's own line is shown
  const month = later(3).slice(0, 7), line = { category: 'OTHERS', buyer: 'NMT', styleNo, types: ['Proto'], color: 'Red', qty: 2, stage: 'Need cut', dueOn: later(3) };
  await c.sched.load(as('splan'), { month, rows: [line, { ...line, styleNo: `X${tag}` }, { ...line, styleNo: `X${tag}`, color: 'Blue', qty: 7 }] });
  let rows = (await c.sched.list(as('splan'), month)).rows; assert.deepEqual(rows.filter((r) => r.styleNo === styleNo).map((r) => [r.qty, r.stage, r.sewnQty, r.merchandiser]), [[5, 'Sewing ok', 5, 'merch']]);
  await rejects(c.sched.save(as('splan'), rows.find((r) => r.styleNo === styleNo).id, { stage: 'Need cut' }), /Daily Work/);
  const [red, blue] = rows.filter((r) => r.styleNo === `X${tag}`).sort((a, b) => a.qty - b.qty);
  await c.sched.save(as('splan'), red.id, { stage: 'Sewing ok', sewnQty: 2, deliveredQty: 2, alsoIds: [blue.id] });
  rows = (await c.sched.list(as('splan'), 'open')).rows.filter((r) => r.styleNo === `X${tag}`); assert.deepEqual(rows.map((r) => [r.qty, r.sewnQty, r.deliveredQty, r.delivery, r.deliveredOn]).sort(), [[2, 2, 2, 'DELIVERED', today], [7, 7, 7, 'DELIVERED', today]]);
  await c.sched.save(as('splan'), red.id, { deliveredQty: 0 }); assert.equal((await db.sampleScheduleLine.findUnique({ where: { id: red.id } })).deliveredOn, null);
  await rejects(c.sched.save(as('splan'), red.id, { deliveredQty: 3 }), /more than 2/); await rejects(c.sched.save(as('splan'), red.id, { sewnOn: later(2) }), /future/);
  await c.sched.save(as('splan'), red.id, { track: { fabric: today }, alsoIds: [blue.id] }); assert.deepEqual((await db.sampleScheduleLine.findUnique({ where: { id: blue.id } })).track, { fabric: today }); await c.sched.save(as('splan'), red.id, { track: {} }); assert.equal((await db.sampleScheduleLine.findUnique({ where: { id: red.id } })).track, null);
  const hand = { ...line, styleNo: `H${tag}`, color: 'Green' }; await c.sched.add(as('splan'), { lines: [hand, { ...hand, color: 'Pink' }] }); await rejects(c.sched.add(as('splan'), { lines: [hand] }), /already in the schedule/); await rejects(c.sched.add(as('splan'), { lines: [{ ...hand, dueOn: '' }] }), /delivery date/);

  // follow-up of the merchandiser, another merchandiser, and the buyer's answers taken back
  const sheetId = d.sheets[0].id; await rejects(c.sheet.follow(sheetId, { fob: 2.1 }, as('other')), /sheet merchandiser/);
  await c.sheet.follow(sheetId, { labDipStatus: 'SUBMITTED', fob: 2.1 }, as('merch')); await c.sheet.yarn(sheetId, { lines: [{ countCode: '30/1 Combed', kg: 4 }] }, as('merch'));
  assert.equal((await db.yarnRequisition.findFirst({ where: { sampleSheetId: sheetId } })).status, 'PENDING_STORE');
  d = await c.dev.send(id, { date: today, qty: 5 }, as('splan')); assert.equal(d.back, 'SENT'); d = await back('splan'); assert.equal(d.state, 'MAKING'); await c.dev.send(id, { date: today, qty: 5 }, as('splan'));
  const bulk = await db.role.findFirst({ where: { code: 'MERCH_BULK' } }); await db.user.update({ where: { id: U.other.id }, data: { roles: { create: { roleId: bulk.id } } } });
  await rejects(c.dev.give(id, { merchandiserId: U.other.id }, as('merch')), /./); d = await c.dev.give(id, { merchandiserId: U.other.id }, as('head')); assert.equal(d.merchandiser, 'other');
  assert.ok((await open(id)).every((t) => t.ownerUserId === U.other.id));
  await c.dev.result(id, { result: 'APPROVED', date: today }, as('other')); d = await back('other'); assert.equal(d.state, 'WITH_BUYER'); await c.dev.result(id, { result: 'APPROVED', date: today }, as('other'));
  await makeAndSend2(id); d = await c.dev.decide(id, { decision: 'ORDER', date: today, qty: 900 }, as('other')); assert.equal(d.sheets.at(-1).result, 'APPROVED'); d = await back('other'); assert.equal(d.stage, 'DECISION'); assert.equal(d.sheets.at(-1).result, null);
  assert.equal(await db.auditLog.count({ where: { entityId: id, action: 'SAMPLE_TAKEN_BACK' } }), 6);

  // quota: a buyer without a sub-brand counts under its own name
  await db.quotaLine.create({ data: { name: buyer.name, buyers: [buyer.name], devQuota: 1, smsQuota: 5 } });
  const e = await c.dev.create({ buyerId: buyer.id, styleNo: `Q${tag}`, rounds: ['Proto'] }, as('merch')); await c.dev.design(e.id, { date: today }, as('merch')); d = await c.dev.order(e.id, { kind: 'Proto', colors, requiredDate: later(5) }, as('merch'));
  assert.equal((await db.auditLog.findFirst({ where: { entityId: d.sheets[0].id, action: 'SAMPLE_SHEET_CREATED' } })).after.quota.over, true, 'Sample Planning sees that the month is full');
});
async function makeAndSend2(id: string) { const d = await c.dev.order(id, { kind: 'SMS', colors, fabric, requiredDate: later(10) }, as('other')); await c.sheet.approveTna(d.sheets.at(-1).id, { activities: { Sewing: { s: today, e: today } }, plannedDelivery: later(3) }, as('splan')); return c.dev.send(id, { date: today, qty: 2 }, as('splan')); }

test('the approval of a PP sample is taken back until the file is handed over', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.findFirst({ where: { code: `ONL${tag}` } });
  const { order } = await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', styles: [{ styleNo: `K${tag}`, quantity: 10, breakdowns: [{ color: 'Red', size: 'M', qty: 10 }], pos: [{ poNumber: `K${tag}`, totalQty: 10, ccd: later(60) }] }] }, as('merch')), styleId = order.styles[0].id;
  const dev = await db.sampleStyle.findUnique({ where: { styleId } }), step = async (s: string) => (await db.merchStep.findUnique({ where: { styleId_step: { styleId, step: s } } })).status;
  await makeAndSend(dev.id, 'PP'); await c.dev.result(dev.id, { result: 'APPROVED', date: today }, as('merch')); assert.equal(await step('PP_SAMPLE'), 'DONE');
  let d = await c.dev.takeBack(dev.id, { reason: 'Wrong style' }, as('merch')); assert.equal(d.stage, 'PP_SAMPLE'); assert.equal(d.state, 'WITH_BUYER'); assert.equal(await step('PP_SAMPLE'), 'SENT'); assert.equal((await db.style.findUnique({ where: { id: styleId } })).sourceMetadata.planning.actualDates.ppSampleApprovalDate, null);
  await c.dev.result(dev.id, { result: 'APPROVED', date: today }, as('merch')); await db.merchStep.update({ where: { styleId_step: { styleId, step: 'FILE_HANDOVER' } }, data: { status: 'DONE' } });
  await rejects(c.dev.takeBack(dev.id, { reason: 'Wrong style' }, as('merch')), /already handed over/); d = await c.dev.detail(dev.id, as('merch')); assert.equal(d.stage, 'APPROVED');
});

test('a sample ordered as "Fit + PP" does both steps of the job at once', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Both ${tag}` } }), no = `B${tag}`;
  const { order } = await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', styles: [{ styleNo: no, quantity: 10, breakdowns: [{ color: 'Red', size: 'M', qty: 10 }], pos: [{ poNumber: no, totalQty: 10, ccd: later(60) }] }] }, as('merch')), styleId = order.styles[0].id;
  const id = (await db.sampleStyle.findUnique({ where: { styleId } })).id, pp = async () => (await db.merchStep.findUnique({ where: { styleId_step: { styleId, step: 'PP_SAMPLE' } } })).status;
  let d = await c.dev.order(id, { kind: 'Fit', withPp: true, colors, fabric, requiredDate: later(10) }, as('merch')); assert.equal(d.stage, 'FIT_SAMPLE'); assert.equal(d.sheets.at(-1).kind, 'Fit + PP');
  await c.sheet.approveTna(d.sheets.at(-1).id, { activities: { Sewing: { s: today, e: today } }, plannedDelivery: later(3) }, as('splan'));
  await c.dev.send(id, { date: today, qty: 2 }, as('splan')); assert.equal(await pp(), 'SENT');
  d = await c.dev.result(id, { result: 'APPROVED', date: today }, as('merch')); assert.equal(d.stage, 'APPROVED'); assert.equal(await pp(), 'DONE');
  d = await c.dev.takeBack(id, { reason: 'Wrong style' }, as('merch')); assert.equal(d.state, 'WITH_BUYER'); assert.equal(await pp(), 'SENT');
});

test('sample tracking, the cost sheet and the yarn estimate of a style that has no job yet', { skip: !RUN, timeout: 60000 }, async () => {
  const buyer = await db.buyer.create({ data: { code: `K${tag}`, name: `Track ${tag}` } }), no = `K-${tag}`;
  const row = async (who = 'merch') => { const t = await c.track.list(as(who)); return { t, rows: t.rows.filter((r: any) => r.styleNo === no), at: (k: string) => t.tasks.findIndex((x: any) => x.key === k) }; };
  let d = await c.dev.create({ buyerId: buyer.id, styleNo: no, rounds: ['SMS'], techPackDate: today }, as('merch'));
  assert.deepEqual((await c.dev.create({ buyerId: buyer.id, styleNo: `${no}-F` }, as('merch'))).rounds, ['Fit']); // a buyer who orders first
  assert.equal((await row()).rows.length, 0); // nothing is due before the design
  await c.dev.design(d.id, { date: today }, as('splan'));
  let x = await row(); assert.equal(x.rows.length, 1); assert.equal(x.rows[0].sheetId, null); assert.equal(x.rows[0].cells[x.at('order')][0], 'run'); assert.match(x.rows[0].next, /Order the SMS sample/);
  assert.equal((await row('other')).rows.length, 0); assert.equal((await row('head')).rows.length, 1); // another merchandiser does not see it, the head does
  d = await c.dev.order(d.id, { kind: 'SMS', colors, fabric, requiredDate: later(10) }, as('merch')); const sheet = d.sheets.at(-1);
  await c.sheet.approveTna(sheet.id, { activities: { Knitting: { s: later(-6), e: later(-5) }, Sewing: { s: later(1), e: later(2) } }, plannedDelivery: later(5) }, as('splan'));
  x = await row(); assert.equal(x.rows.length, 1); assert.equal(x.rows[0].sheetId, sheet.id); assert.equal(x.rows[0].cells[x.at('knit')][0], 'late'); assert.equal(x.t.tasks[x.rows[0].hold].key, 'knit'); assert.equal(x.rows[0].cells[x.at('dye')][0], 'na');
  await c.dev.progress(d.id, { stage: 'Sewing ok', sewnQty: 2, track: { knit: later(-5), fabric: later(-4), cut: later(-1), sewStart: today, finish: today } }, as('splan'));
  await c.dev.send(d.id, { date: today, qty: 2, reference: 'DHL 1' }, as('splan'));
  x = await row(); assert.deepEqual(['sew', 'finish', 'sent', 'comments'].map((k) => x.rows[0].cells[x.at(k)][0]), ['done', 'done', 'done', 'run']); assert.equal(x.rows[0].sentRef, 'DHL 1'); assert.match(x.rows[0].next, /order decision/);

  // The cost sheet of the style, before any job
  const data = { rate: '115', fabs: [{ d: 'Body', cons: '2.2', cw: '12', wp: '12', yarns: [{ c: '34/S Cotton', p: '3.6', pc: '100' }], knit: '60', dye: '90' }], cm: '8.5' };
  await rejects(c.cost.save('SAMPLE_STYLE', d.id, { data }, as('other')), /Only the merchandiser/);
  assert.equal((await c.cost.save('SAMPLE_STYLE', d.id, { data }, as('merch'))).status, 'DRAFT');
  assert.equal((await c.cost.save('SAMPLE_STYLE', d.id, { data, submit: true }, as('merch'))).status, 'DONE'); assert.equal((await c.cost.save('SAMPLE_STYLE', d.id, { data }, as('merch'))).status, 'DRAFT');
  await rejects(c.cost.get('SAMPLE_STYLE', d.id, as('splan')), /Only the merchandiser/);
  const mine = (await c.cost.list(as('merch'))).rows.find((r: any) => r.id === d.id), seen = (await c.cost.list(as('head'))).rows.find((r: any) => r.id === d.id);
  assert.equal(mine.status, 'DRAFT'); assert.ok(mine.fob > 0); assert.equal(mine.smsSent, true); assert.equal(seen.fob, null); assert.equal(seen.canSee, false); // the head sees the style, not the price

  // The estimated yarn requisition is known by buyer and style, so the job that comes later has it already
  const early = async () => (await c.jobs.list(as('merch'))).early.find((r: any) => r.styleNo === no);
  assert.equal((await early()).yarnDue, true); assert.equal((await early()).yarnAsked, false);
  await db.yarnRequisition.create({ data: { reqNo: `YR-${tag}`, type: 'BULK', styleNo: no, buyerName: buyer.name, basis: 'PROJECTED', lines: [], totalKg: 100, createdById: U.merch.id } });
  assert.equal((await early()).yarnAsked, true);
  await c.dev.decide(d.id, { decision: 'ORDER', date: today, qty: 500 }, as('merch'));
  const { order } = await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', styles: [{ styleNo: no, itemDescription: 'Top', quantity: 500, breakdowns: [{ color: 'Black', size: 'M', qty: 500 }], pos: [{ poNumber: `K${tag}`, totalQty: 500, ccd: later(60) }] }] }, as('merch'));
  const job = (await c.jobs.list(as('merch'))).rows.find((r: any) => r.styleId === order.styles[0].id), yarn = (await c.jobs.list(as('merch'))).tasks.findIndex((t: any) => t.key === 'yarnReq');
  assert.equal(job.cells[yarn][0], 'done');
  const start = await c.cost.get('STYLE', order.styles[0].id, as('merch')); assert.equal(start.fromSample, true); assert.equal(start.status, ''); assert.deepEqual(start.data, data); // the job's sheet starts from the style's
  assert.equal((await c.dev.detail(d.id, as('merch'))).stage, 'PP_SAMPLE'); // this style asked for no fit sample

  // Team view: the leader of the sub-brand's team sees this merchandiser's jobs, another merchandiser sees no team
  assert.equal((await c.jobs.list(as('other'))).team, false); assert.deepEqual((await c.jobs.team(as('other'))).teams, []);
  const bulkRole = await db.role.findFirst({ where: { code: 'MERCH_BULK' } }), names = { [U.other.id]: `Lead ${tag}`, [U.merch.id]: `Mita ${tag}` };
  for (const [id, name] of Object.entries(names)) await db.user.update({ where: { id }, data: { name, roles: { deleteMany: {}, create: { roleId: bulkRole.id } } } });
  const line = await db.quotaLine.create({ data: { name: `Line ${tag}`, team: `Team ${tag}`, leader: `lead ${tag}`, buyers: [buyer.name] } });
  try {
    assert.equal((await c.jobs.list(as('other'))).team, true); assert.equal((await c.jobs.list(as('merch'))).team, false);
    const t = await c.jobs.team(as('other')); assert.deepEqual(t.teams.map((x: any) => [x.team, x.lines, x.people.map((p: any) => p.name)]), [[`Team ${tag}`, [`Line ${tag}`], [`Lead ${tag}`, `Mita ${tag}`]]]);
    assert.ok(t.rows.some((r: any) => r.styleId === order.styles[0].id && r.merchandiserId === U.merch.id && !r.mine)); assert.ok(t.rows.every((r: any) => [U.merch.id, U.other.id].includes(r.merchandiserId)));
    assert.equal((await c.jobs.list(as('other'))).rows.some((r: any) => r.styleId === order.styles[0].id), false); // the leader's own list stays the own jobs
    assert.ok((await c.jobs.team(as('head'))).teams.some((x: any) => x.team === `Team ${tag}`));
    // An order that names only its sub-brand goes to the merchandiser of that sub-brand, whoever enters it; a leader is not offered as merchandiser
    await db.quotaAlias.create({ data: { key: jobAlias(jobKeyOf(order.jobNo)), lineId: line.id } });
    const next = (await c.orders.create({ buyerId: buyer.id, jobType: 'NEW', quotaLineId: line.id, styles: [{ styleNo: `${no}-2`, quantity: 40, metadata: { lace: true }, breakdowns: [{ color: 'Black', size: 'M', qty: 40 }], pos: [{ poNumber: `L${tag}`, totalQty: 40, ccd: later(60) }] }] }, as('other'))).order;
    assert.equal((await db.order.findUnique({ where: { id: next.id } })).merchandiserId, U.merch.id);
    const holders = (await c.bulk.merchandisers(as('head'))).users.map((u: any) => u.id); assert.ok(holders.includes(U.merch.id)); assert.ok(!holders.includes(U.other.id)); assert.ok(!holders.includes(U.head.id));
    await rejects(c.cad.save(next.styles[0].id, { parts: [{ part: 'Body', fabric: 'S/J 160', gsm: 160, consKgDz: 2.4 }] }, as('cad')), /has lace/);
    // Production status: the leader sees the job of the team, another buyer's merchandiser does not; PO and colour stand apart
    const ps = new ProductionStatusController(db), job1 = (await ps.list(as('other'))).jobs.find((j: any) => j.id === next.id)!; assert.deepEqual([job1.qty, job1.count, job1.pos.map((p: any) => [p.qty, p.shipBal]), job1.total.cutBal], [40, 1, [[40, 40]], 40]);
    // Dashboard figures: own jobs for a merchandiser, the team's for its leader on asking, all for the head
    const own = await c.dash.show(as('merch')), led = await c.dash.show(as('other'), 'team'), top = await c.dash.show(as('head'));
    assert.deepEqual([own.view, own.canTeam, led.view, led.canTeam, top.view], ['own', false, 'team', true, 'all']); assert.equal((await c.dash.show(as('merch'), 'team')).view, 'own'); // asking for a team one does not lead changes nothing
    // The filter line: the buyers of the list add up to the whole, a merchandiser cannot reach another's jobs with it, a wrong month is refused.
    let pcs = 0; for (const b of top.choices.buyers) pcs += (await c.dash.show(as('head'), undefined, undefined, undefined, b)).totals.inHand.pcs;
    assert.equal(pcs, top.totals.inHand.pcs); assert.deepEqual(own.choices.merchandisers.length <= 1, true);
    const far = top.choices.merchandisers.find((m: string) => !own.choices.merchandisers.includes(m)); if (far) assert.equal((await c.dash.show(as('merch'), undefined, undefined, undefined, undefined, undefined, far)).totals.inHand.jobs, 0);
    await assert.rejects(() => c.dash.show(as('head'), undefined, '2026-13'), /month of the filter/);
    const whole = (l: { jobs: number; pcs: number }[]) => [l.reduce((x, r) => x + r.jobs, 0), l.reduce((x, r) => x + r.pcs, 0)]; assert.deepEqual(whole(top.byBrand), whole(top.byBuyer)); // every job stands under one brand
    const one = top.byBrand[0], behind = (await c.dash.show(as('head'), undefined, undefined, undefined, undefined, undefined, undefined, 'byBrand', one.key) as any).jobs; assert.deepEqual([behind.length, behind.reduce((x: number, j: any) => x + j.qty, 0)], [one.jobs, one.pcs]); await assert.rejects(() => c.dash.show(as('head'), undefined, undefined, undefined, undefined, undefined, undefined, 'other', 'x'), /not known/); // a click on a slice opens exactly its jobs
    assert.equal(own.byMerchandiser.length, 1); assert.ok(own.totals.inHand.pcs >= 500); assert.ok(led.totals.inHand.pcs >= own.totals.inHand.pcs); assert.ok(top.totals.inHand.pcs >= led.totals.inHand.pcs);
    assert.deepEqual(led.quota.map((l: any) => l.name), [`Line ${tag}`]); assert.equal(Object.keys(led.quota[0].months).length, 8); assert.ok(led.months.some((m: any) => m.due.left >= 500)); assert.equal(led.samples.length, 1); assert.deepEqual(own.byTeam, []);
  } finally { await db.quotaLine.delete({ where: { id: line.id } }); await db.user.update({ where: { id: U.other.id }, data: { name: 'other' } }); await db.user.update({ where: { id: U.merch.id }, data: { name: 'merch' } }); }
});

test('a sample of the monthly report: picture, artwork, materials, T&A, and the answer of the sections', { skip: !RUN, timeout: 60000 }, async () => {
  const no = `R-${tag}`, day = (s: string) => new Date(`${s}T00:00:00Z`), base = { month: today.slice(0, 7), category: 'SMS', buyer: 'ONLY', merchandiser: 'Nobody', styleNo: no, types: ['SMS'], stage: 'Fabric due', receivedOn: day(today), dueOn: day(later(60)) };
  await db.sampleScheduleLine.createMany({ data: [{ ...base, rowKey: `${tag}1`, color: 'Black', qty: 4 }, { ...base, rowKey: `${tag}2`, color: 'White', qty: 6 }] });
  const list = async (who = 'head') => { const t = await c.track.list(as(who)); return { t, row: t.rows.find((r: any) => r.styleNo === no), style: t.styles.find((s: any) => s.styleNo === no) }; };
  let x = await list(); const { id, styleKey } = x.row;
  assert.equal(x.row.qty, 10); assert.equal(x.row.colours.length, 2); assert.equal(x.row.jobNo, null); assert.equal(x.row.status, 'Fabric due'); assert.equal(x.row.tnaState, 'TO_APPROVE'); assert.equal(x.row.hit, 'OPEN'); assert.equal(x.row.tna.Sewing.e, later(60));
  assert.equal((await list('merch')).row, undefined); // a merchandiser sees the own samples only
  // The leader of the sub-brand's team sees it, with the quota of the team only, and changes nothing there; under "My samples" it is gone
  const bulk = await db.role.findFirst({ where: { code: 'MERCH_BULK' } }), line = await db.quotaLine.create({ data: { name: `ONLY ${tag}`, team: `S ${tag}`, leader: `Chief ${tag}`, buyers: ['ONLY'], smsQuota: 1 } });
  await db.user.update({ where: { id: U.other.id }, data: { name: `Chief ${tag}`, roles: { deleteMany: {}, create: { roleId: bulk.id } } } });
  try {
    const led = await c.track.list(as('other')), own = await c.track.list(as('other'), 'own'), top = await c.track.list(as('head'));
    assert.deepEqual([led.view, led.canTeam, led.can.merch, own.view, own.canTeam, own.can.merch, top.view, x.t.view, (await c.track.list(as('merch'), 'team')).view], ['team', true, false, 'own', true, true, 'all', 'all', 'own']);
    assert.ok(led.rows.some((r: any) => r.styleNo === no && r.brand === `ONLY ${tag}`)); assert.equal(own.rows.some((r: any) => r.styleNo === no), false); assert.deepEqual(led.quota.lines.map((l: any) => l.name), [`ONLY ${tag}`]); assert.ok(led.rows.every((r: any) => r.brand === `ONLY ${tag}` || !top.quota.lines.some((l: any) => l.name === r.brand)));
    assert.equal((await c.track.files(styleKey, as('other'))).samples, 1); await rejects(c.track.style({ styleKey, start: 'OFFER' }, as('other')), /Only the merchandiser/);
  } finally { await db.quotaLine.delete({ where: { id: line.id } }); await db.user.update({ where: { id: U.other.id }, data: { name: 'other' } }); }

  await c.track.style({ styleKey, start: 'OFFER' }, as('head')); await rejects(c.track.style({ styleKey, decision: 'DROP' }, as('head')), /why|reason/i); await rejects(c.track.style({ styleKey, start: 'OFFER' }, as('cut')), /./); await rejects(c.track.style({ styleKey: 'ONLY|NOT THERE', start: 'OFFER' }, as('head')), /./);
  await c.track.style({ styleKey, decision: 'DROP', decisionNote: 'Price' }, as('head')); x = await list(); assert.equal(x.row.start, 'OFFER'); assert.equal(x.style.hit, 'DROPPED');
  await c.track.materials({ ids: [id], labDip: 'APPROVED', yarn: 'SENT_TO_PURCHASE' }, as('head')); x = await list(); assert.deepEqual([x.row.labDip, x.row.trims, x.row.yarn], ['APPROVED', null, 'SENT_TO_PURCHASE']);
  await db.jobFile.create({ data: { styleKey, kind: 'ARTWORK', name: 'a.pdf', storedAs: `${tag}.pdf`, mime: 'application/pdf', size: 1, uploadedById: U.head.id } }); assert.equal((await list()).style.artwork, 1); await assert.rejects(db.jobFile.create({ data: { kind: 'ARTWORK', name: 'a.pdf', storedAs: `${tag}x.pdf`, mime: 'application/pdf', size: 1, uploadedById: U.head.id } })); // a file has an owner

  await rejects(c.track.answer({ ids: [id], section: 'Cutting', ok: true }, as('cut')), /./); // Planning first
  await rejects(c.track.approve({ ids: [id] }, as('head')), /./);
  assert.equal((await c.track.approve({ ids: [id] }, as('plan'))).done, 1); x = await list(); assert.equal(x.row.tnaState, 'WITH_SECTIONS'); const follow = await db.sampleFollow.findFirst({ where: { styleKey, kind: 'SMS' } }), asked = await open(follow.id); assert.equal(asked.length, 5); assert.ok(asked.some((t: any) => t.title.startsWith('Accept sample work order, Cutting') && t.ownerRoleCode === 'SAMPLE'));
  await rejects(c.track.answer({ ids: [id], section: 'Sewing', ok: true }, as('cut')), /./); await rejects(c.track.answer({ ids: [id], section: 'Cutting', ok: false }, as('room')), /why/i);
  await c.track.answer({ ids: [id], section: 'Cutting', ok: false, note: 'Too early' }, as('room')); x = await list(); assert.equal(x.row.tnaState, 'RETURNED'); assert.equal(x.row.answers.Cutting.note, 'Too early'); assert.ok((await open(follow.id)).some((t: any) => t.title.startsWith('Sample T&A returned')));
  await c.track.approve({ ids: [id], activities: { ...x.row.tna, Sewing: { s: later(56), e: later(58) } }, plannedDelivery: later(60) }, as('plan')); x = await list(); assert.equal(x.row.tnaState, 'WITH_SECTIONS'); assert.equal(x.row.tna.Sewing.e, later(58)); assert.ok(!(await open(follow.id)).some((t: any) => t.title.startsWith('Sample T&A returned')));
  await rejects(c.track.approve({ ids: [id], activities: { ...x.row.tna, Knitting: { s: later(1), e: later(3) } }, plannedDelivery: later(60) }, as('room')), /Planning approves/); await c.track.approve({ ids: [id], activities: { ...x.row.tna, Sewing: { s: later(55), e: later(57) } }, plannedDelivery: later(60) }, as('room')); assert.equal((await list()).row.tna.Sewing.e, later(57));
  await c.track.answer({ ids: [id], ok: true }, { user: { ...U.head, roles: ['ADMIN'] } }); x = await list(); assert.equal(x.row.tnaState, 'ACCEPTED'); assert.equal((await open(follow.id)).length, 0);
  // The sample room ticks the steps of each colour; the status follows, a tick is taken back, the rest is refused by name
  const unit = async (color?: string) => (await c.room.list(as('room'))).rows.filter((r: any) => r.styleNo === no && (!color || r.color === color)), step = async (step: string, day: string | undefined = today, note?: string, color?: string, who = 'room') => c.room.steps({ keys: (await unit(color)).map((r: any) => r.key), step, day, note } as any, as(who)), saved = () => db.sampleScheduleLine.findMany({ where: { styleNo: no }, orderBy: { color: 'asc' } }), words = async () => (await unit()).sort((p: any, q: any) => p.color.localeCompare(q.color)).map((r: any) => r.now.join(' + '));
  await rejects(step('fabric', today, undefined, undefined, 'merch'), /not allowed/); await rejects(step('fabric', later(2)), /future/); await rejects(step('cut', today, undefined, 'Black'), /not ready for cutting: Fabric Due/); await rejects(step('embIn', today, undefined, undefined, 'print'), /not allowed/);
  await db.sampleScheduleLine.updateMany({ where: { styleNo: no, color: 'Black' }, data: { finish: 'Print' } }); await db.sampleScheduleLine.updateMany({ where: { styleNo: no, color: 'White' }, data: { finish: 'Solid' } });
  await step('pattern', ''); assert.deepEqual(await words(), ['Fabric Due + Pattern Due', 'Fabric Due + Pattern Due']); await step('fabric'); await step('pattern'); assert.deepEqual(await words(), ['Need Cut', 'Need Cut']); await rejects(step('fabric', today, undefined, 'Black'), /saved already/);
  await rejects(c.room.plan({ work: 'SEW', keys: [(await unit('White'))[0].key], on: true } as any, as('room')), /not ready for sewing/); await rejects(c.room.plan({ work: 'SEW', keys: [(await unit('White'))[0].key], on: true, day: later(3) } as any, as('room')), /not ready for sewing/); await c.room.plan({ work: 'CUT', keys: (await unit()).map((r: any) => r.key), on: true } as any, as('room')); assert.deepEqual(await words(), ['Cutting Plan', 'Cutting Plan']);
  await step('cut'); assert.deepEqual(await words(), ['Cut ok', 'Ready for Sewing']); await step('printOut', today, 'NCL', 'Black'); assert.deepEqual(await words(), ['Print Send', 'Ready for Sewing']); await step('printIn', today, undefined, 'Black', 'print'); assert.deepEqual(await words(), ['Ready for Sewing', 'Ready for Sewing']);
  await c.track.materials({ ids: [id], trims: 'PARTLY_IN_HOUSE' }, as('trims')); assert.deepEqual(await words(), ['Print / Emb. ok', 'Cut ok']); await rejects(c.track.materials({ ids: [id], labDip: 'APPROVED' }, as('trims')), /./); await c.track.materials({ ids: [id], trims: 'IN_HOUSE' }, as('trims'));
  // Sewing: into the plan, the pieces of the day, the rest stays; two deliveries with their days
  const white = (await unit('White'))[0], made = (what: string, qty: number, day = today) => c.room.made({ what, day, rows: [{ key: white.key, qty }] } as any, as('room')), w = async () => (await unit('White'))[0];
  await c.room.plan({ work: 'SEW', keys: [white.key], on: true, line: 'SMS_B' } as any, as('room')); assert.deepEqual((await w()).now, ['Sewing Plan']); await made('SEW', white.qty - 1); assert.deepEqual([(await w()).now, (await w()).plan.SEW.line, (await w()).sewn], [['Sewing Running'], 'SMS_B', white.qty - 1]);
  await rejects(made('SEW', white.qty + 1), /are left/); await made('DELIVER', 1, later(-2)); assert.deepEqual((await w()).now, ['Sewing Running', 'Partial Delivery']); await rejects(made('SEW', 0), /already delivered/); await made('SEW', white.qty); assert.deepEqual([(await w()).now, (await w()).plan.SEW], [['Partial Delivery'], undefined]);
  await made('DELIVER', white.qty - 1); let u = await w(); assert.deepEqual([u.now, u.deliveries, u.approval], [['Delivery Complete'], [[later(-2), 1], [today, white.qty - 1]], '']); assert.deepEqual((await c.room.list(as('room'))).made.filter((m: any) => m.key === white.key), [{ what: 'CUT', key: white.key, day: today, line: 'SMS', qty: white.qty }, { what: 'SEW', key: white.key, day: today, line: 'SMS_B', qty: white.qty }]);
  await c.room.note({ keys: [white.key], delayReason: 'Fabric delay' } as any, as('room')); await c.room.remark({ keys: [white.key], section: 'Print', text: 'Test' } as any, as('print')); u = await w(); assert.deepEqual([u.delayReason, u.remarks.find(([k]: any) => k === 'Print')], ['Fabric delay', ['Print', 'Test']]);
  assert.ok((await saved())[0].editedAt); assert.ok(await db.auditLog.count({ where: { action: 'SAMPLE_STEP' } }));
  await c.room.targets({ day: today, rows: [{ line: 'SMS_B', people: 10, overtime: 6 }] } as any, as('room')); await c.room.hours({ hours: 8 }, as('room')); await c.room.hours({ hours: 11, day: later(3) }, as('room')); const p = await c.room.list(as('room')); assert.deepEqual([p.crew, p.power.map((q: any) => [q.day, q.line, q.overtime])], [{ people: { [today]: { SMS_B: 10 } }, hours: { [today]: 8 }, days: { [later(3)]: 11 } }, [[today, 'SMS_B', 6]]]); await rejects(c.room.hours({ hours: 9, day: later(-1) }, as('room')), /today or later/); await rejects(c.room.hours({ hours: 9 }, as('merch')), /not allowed/); await db.factorySetting.deleteMany({ where: { key: 'SAMPLE_CREW' } }); await rejects(c.room.plans({ value: {} } as any, as('room')), /not allowed/); await db.sampleManpower.deleteMany({});
  await c.room.cutting({ value: { people: { BS: 6 }, rates: { BS: 45 } } }, as('room')); const cut = (await c.room.list(as('room'))).cutting; assert.deepEqual([cut.teams.map((t: any) => t.people), cut.rates.slice(0, 2).map((l: any) => l.rate)], [[6, 2, 4], [45, 10]]); await rejects(c.room.cutting({ value: {} }, as('merch')), /not allowed/); await db.factorySetting.deleteMany({ where: { key: 'SAMPLE_CUTTING' } }); await rejects(c.room.plan({ work: 'SEW', keys: [white.key], on: true, line: 'VISCOSE' } as any, as('room')), /does not do this work/);

  // Lead times: Planning changes them, a wrong number is refused
  await rejects(c.track.saveLead({ table: x.t.lead.table }, as('head')), /./); await c.track.saveLead({ table: { ...x.t.lead.table, SMS: { ...x.t.lead.table.SMS, Sewing: 9 } } }, as('plan')); assert.equal((await list()).t.lead.table.SMS.Sewing, 9); await db.factorySetting.deleteMany({ where: { key: 'SAMPLE_LEAD' } });
});

test('the sheet of sample knitting and dyeing: imported, written on, and followed by the sample room', { skip: !RUN, timeout: 60000 }, async () => {
  const no = `Q-${tag}`, month = today.slice(0, 7), day = (s: string) => new Date(`${s}T00:00:00Z`), line = { month, category: 'SMS', buyer: 'ONLY', merchandiser: 'Nobody', styleNo: no, types: ['SMS'], stage: 'Fabric due', receivedOn: day(today), dueOn: day(later(60)) }, fab = new SampleFabricController(db);
  await db.sampleScheduleLine.createMany({ data: [{ ...line, rowKey: `${tag}q1`, color: 'Black', qty: 4 }, { ...line, rowKey: `${tag}q2`, color: 'White', qty: 6 }] });
  const by = (role: string) => ({ user: { ...as('cut').user, roles: [role] } }), find = async () => (await c.track.list(as('head'))).rows.find((r: any) => r.styleNo === no), col = async (name: string) => (await find()).colours.find((x: any) => x.color === name), saved = async () => (await fab.list(by('KNITTING'), 'open')).rows.filter((r: any) => r.styleNo === no) as any[], put = (role: string, id: string, x: object) => fab.save(by(role), { rows: [{ id, ...x }] } as any);
  // The month's sheet: body and rib are two lines; the same file again changes them and adds nothing
  const r = { buyer: 'ONLY', sampleType: 'SMS', styleNo: no, colour: 'BLACK', fabric: 'S/J', gsm: '160', orderKg: 25, knitKg: 0 }, sheet = [r, { ...r, fabric: 'Rib', orderKg: 5 }, { ...r, colour: 'White', orderKg: 30, knitKg: 30 }];
  await rejects(fab.load(by('CUTTING'), { month, rows: sheet }), /./); assert.deepEqual(await fab.load(by('KNITTING'), { month, rows: sheet, dryRun: true }), { lines: 3, added: 3, updated: 0, kept: 0, errors: [] }); assert.equal((await saved()).length, 0);
  await fab.load(by('KNITTING'), { month, rows: sheet }); assert.equal((await fab.load(by('KNITTING'), { month, rows: sheet })).updated, 3);
  const [body, rib] = await saved(); assert.deepEqual([body.fabric, body.knitLeft, body.deliverLeft, rib.fabric], ['S/J', 25, 25, 'Rib']); let x = await col('Black'); assert.deepEqual([x.cloth.orderKg, x.cloth.knitLeft, x.cloth.knit], [30, 30, null]);
  // Each section writes its own; what cannot be right is refused; the last kg gives the day
  await rejects(put('KNITTING', body.id, { deliveredKg: 5 }), /another section/); await rejects(put('DYEING', body.id, { knitKg: 5 }), /another section/); await rejects(put('DYEING', body.id, { deliveredKg: 5 }), /than knitted/); await rejects(put('DYEING', body.id, { dyedOn: later(1) }), /future/); await rejects(put('KNITTING', body.id, { knitStart: later(5), knitEnd: later(3) }), /before its start/);
  await put('KNITTING', body.id, { knitKg: 25, knitStart: later(-3), knitEnd: later(-1) }); await put('KNITTING', rib.id, { knitKg: 5, remarks: 'Yarn late' }); assert.equal((await saved()).find((l) => l.id === body.id).knitClosedOn, today);
  x = await col('Black'); assert.deepEqual([x.cloth.knit, x.cloth.knitLeft, x.cloth.dyed, x.cloth.knitEnd, x.cloth.remarks], [today, 0, 0, later(-1), 'Yarn late']); assert.equal((await find()).track.knit, today); assert.equal((await find()).status, 'Fabric due');
  await put('DYEING', body.id, { dyeAt: 'Outside', batch: 'B 7' }); assert.equal((await col('Black')).cloth.dyed, 25); assert.equal((await fab.load(by('KNITTING'), { month, rows: sheet })).kept, 2); assert.equal((await saved()).find((l) => l.id === body.id).knitKg, 25);
  const two = await fab.save(by('DYEING'), { rows: [{ id: body.id, deliveredKg: 25 }, { id: rib.id, deliveredKg: 6 }] } as any); assert.deepEqual([two.done, two.refused.map((f: any) => f.id)], [1, [rib.id]]);
  await put('DYEING', rib.id, { deliveredKg: 5 }); await put('DYEING', (await saved())[0].id, { deliveredKg: 30 }); assert.deepEqual([(await saved()).length, (await find()).status, (await find()).track.fabric], [0, 'Need cut', today]);
  await rejects(fab.add(by('CUTTING'), { lines: [r] }), /./); await rejects(fab.add(by('KNITTING'), { lines: [r] }), /already in the list/); await fab.add(by('KNITTING'), { lines: [{ ...r, colour: 'Red' }] }); assert.deepEqual((await saved()).map((l) => l.colour), ['Red']);
  assert.deepEqual((await c.room.list(as('room'))).rows.filter((q: any) => q.styleNo === no).map((q: any) => [q.needKg, q.dyedKg, q.now[0]]), [[30, 30, 'Need Cut'], [30, 30, 'Need Cut']]);
});

test('a work order of two styles: Planning, the sections, two deliveries, the remake', { skip: !RUN, timeout: 60000 }, async () => {
  const one = { styleNo: `W1-${tag}`, fabric: [['Body', 'S/J', '', '12', '160', '100% cotton', 'Peach', 'kg'], ['Back tape', 'Twill', '', '20', '', '', '', 'yds']], colors: [{ color: 'Black', code: '19-0303', printName: 'Rose', size: 'M', qty: 4 }, { color: 'White', qty: 6 }], details: { finish: 'Print', item: 'T-shirt', bodyType: 'B1' } }, order = (x: object = {}) => c.sheet.workOrder({ buyerName: 'ZARA', sampleTypes: ['PP'], coll: '3', requiredDate: later(20), details: { buyerOrderNo: 'SO 7', season: 'SS27' }, styles: [one, { ...one, styleNo: `W2-${tag}` }], overQuota: true, ...x } as any, as('merch'));
  await rejects(c.sheet.workOrder({ styles: [] } as any, as('room')), /not allowed/); await rejects(order({ requiredDate: later(-3) }), /passed/); await rejects(order({ styles: [one, one] }), /twice/); await rejects(order({ styles: [{ ...one, image: 'http://x/y.png' }] }), /picture/);
  const w = await order(); assert.match(w.workOrderNo, /^SWO-/); const [s1, s2] = w.ids, rows = async (id: string) => (await c.room.list(as('room'))).rows.filter((r: any) => r.sheetId === id).sort((x: any, y: any) => x.color.localeCompare(y.color)), now = async (id: string) => (await rows(id)).map((r: any) => r.now.join(' + ')), keys = async (id: string) => (await rows(id)).map((r: any) => r.key);
  const saved = await db.sampleOrderSheet.findUnique({ where: { id: s1 }, include: { colors: { orderBy: { color: 'asc' } } } }); assert.deepEqual([saved.workOrderNo, saved.details.season, saved.details.finish, saved.fabric[1][7], saved.colors[0].code, saved.colors[0].printName], [w.workOrderNo, 'SS27', 'Print', 'yds', '19-0303', 'Rose']); assert.deepEqual(await now(s1), ['With Planning', 'With Planning']);
  let r = (await rows(s1))[0]; assert.deepEqual([r.expected, r.finish, r.item, r.pieces, r.trims], [later(20), 'Print', 'T-shirt', 'Back tape 20 yds', 'NOT_STARTED']); await rejects(c.room.steps({ keys: [r.key], step: 'fabric', day: today } as any, as('room')), /not accepted/);
  assert.deepEqual([(await c.track.approve({ ids: w.ids }, as('room'))).done], [0]); const bare = await c.track.approve({ ids: w.ids }, as('plan')); assert.equal(bare.done, 0); assert.match(bare.refused[0].why, /signed work order/); assert.equal((await c.track.approve({ ids: w.ids, paper: true }, as('plan'))).done, 2); assert.equal((await db.auditLog.findFirst({ where: { entityId: s1, action: 'SAMPLE_TNA_APPROVED' } })).after.signedPaper, true); assert.deepEqual(await now(s2), ['To Accept', 'To Accept']); assert.equal((await c.track.answer({ ids: w.ids, ok: true }, as('room'))).done, 4); assert.deepEqual(await now(s1), ['Fabric Due + Comments Due + Pattern Due', 'Fabric Due + Comments Due + Pattern Due']);
  const k = await keys(s1), step = (s: string, only = k, who = 'room') => c.room.steps({ keys: only, step: s, day: today } as any, as(who)), made = (what: string, n: number[], day = today) => c.room.made({ what, day, rows: k.map((key: string, i: number) => ({ key, qty: n[i] })).filter((_: any, i: number) => n[i] >= 0) } as any, as('room'));
  await step('fabric'); await step('comments'); await step('pattern', [k[0]]); assert.deepEqual(await now(s1), ['Need Cut', 'Pattern Due']); await step('pattern', [k[1]]); await step('cut'); await step('printOut'); await step('printIn', k, 'print'); assert.deepEqual(await now(s1), ['Print / Emb. ok', 'Print / Emb. ok']);
  await c.track.materials({ ids: [s1], trims: 'IN_HOUSE' }, as('trims')); assert.deepEqual(await now(s1), ['Ready for Sewing', 'Ready for Sewing']); assert.ok(!(await open(s1)).some((t: any) => t.title.startsWith('Trims ordering')));
  await made('SEW', [4, 2]); assert.deepEqual(await now(s1), ['Sewing Complete', 'Sewing Running']); await made('DELIVER', [4, 1], today); await made('SEW', [-1, 6]); assert.deepEqual(await now(s1), ['Delivery Complete', 'Partial Delivery']); assert.equal((await db.sampleOrderSheet.findUnique({ where: { id: s1 } })).sentAt, null); await made('DELIVER', [-1, 6]); assert.ok((await db.sampleOrderSheet.findUnique({ where: { id: s1 } })).sentAt);
  r = (await rows(s1))[0]; assert.equal(r.approval, 'Comments Due'); const say = (x: object) => c.room.approval({ key: k[0], date: today, ...x } as any, as('merch')); await rejects(say({ result: 'REVISE', comments: 'Neck' }), /remake/); await say({ result: 'REVISE', comments: 'Neck', reason: 'Measurement', remakeDue: later(30) }); assert.equal((await rows(s1))[0].approval, 'Revised'); await rejects(say({ result: 'APPROVED' }), /already saved/);
  const again = await db.sampleOrderSheet.findFirst({ where: { styleNo: one.styleNo, round: 2 }, include: { colors: true } }); assert.deepEqual([again.status, again.workOrderNo, again.remakeReason, again.colors.length, again.requiredDate.toISOString().slice(0, 10), again.merchandiserId], ['TNA_PENDING', w.workOrderNo, 'Measurement', 2, later(30), U.merch.id]); assert.deepEqual(await now(again.id), ['With Planning', 'With Planning']); assert.equal((await rows(s1))[0].expected, later(20));
});

test('approving many: Planning sees the quota in the list, and one approval counts for the next', { skip: !RUN, timeout: 60000 }, async () => {
  const name = `QUOTA ${tag}`, line = await db.quotaLine.create({ data: { name, team: `Crew ${tag}`, buyers: [name], otherQuota: 1, devQuota: 1, smsQuota: 1 } });
  try {
    const buyer = await db.buyer.create({ data: { name, code: `Q${tag}` } }).catch(() => null), style = (n: number) => ({ styleNo: `A${n}-${tag}`, fabric: [['Body', 'S/J', '', '12', '160', '', '', 'kg']], colors: [{ color: 'Black', qty: 5 }], details: {} }), w = await c.sheet.workOrder({ buyerName: name, sampleTypes: ['Fit'], requiredDate: later(20), details: {}, styles: [style(1), style(2)], overQuota: true } as any, as('merch'));
    const rows = async (who: string) => (await c.track.list(as(who))).rows.filter((r: any) => w.ids.includes(r.sheetId)); assert.deepEqual((await rows('plan')).map((r: any) => [r.quota.line, r.quota.over, r.quota.limits[0].after]), [[name, false, 1], [name, false, 1]]); assert.equal((await rows('merch'))[0].quota, undefined);
    assert.equal((await c.room.list(as('plan'))).rows.find((r: any) => r.sheetId === w.ids[0]).team, `Crew ${tag}`);
    const done = await c.track.approve({ ids: w.ids, paper: true }, as('plan')); assert.equal(done.done, 1); assert.match(done.refused[0].why, /over its quota/); void buyer;
  } finally { await db.quotaLine.delete({ where: { id: line.id } }); }
});

test('the KPI table: a typed month is replaced whole, a file does not touch it, and only Planning changes a target that stands', { skip: !RUN, timeout: 60000 }, async () => {
  const old = ['SAMPLE_KPI', 'SAMPLE_KPI_FILE', 'SAMPLE_MONTHS']; await db.factorySetting.deleteMany({ where: { key: { in: old } } }); const m = new Date(Date.parse(`${today.slice(0, 7)}-01`) - 864e5).toISOString().slice(0, 7), put = (typed: object, targets: object, who = 'room') => c.room.kpi({ typed, targets }, as(who)), got = async () => { const d = await c.room.list(as('room')); return [d.kpi.typed[m], d.kpi.file[m], d.months[m]?.pcs]; };
  await put({ [m]: { rft: 90, delivered: 10, onTime: 4 } }, { [m]: 500 }); await c.room.production({ rows: [], targets: { [m]: 700 }, kpi: { [m]: { rft: 80, remake: 3 } } }, as('room')); assert.deepEqual(await got(), [{ delivered: 10, onTime: 4, rft: 90 }, { rft: 80, remake: 3 }, 500]);
  await rejects(put({}, { [m]: 600 }), /Planning changes/); await put({ [m]: {} }, { [m]: 600 }, 'plan'); assert.deepEqual(await got(), [undefined, { rft: 80, remake: 3 }, 600]);
  await rejects(put({ [m]: { delivered: 1, onTime: 2 } }, {}), /on time/); await rejects(put({ [today.slice(0, 7)]: { rft: 9 } }, {}), /not over/); await rejects(put({}, {}, 'cut'), /not allowed/); await db.factorySetting.deleteMany({ where: { key: { in: old } } });
});
