// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Order entry, repeat jobs and PO changes against a real PostgreSQL database.
 * Run: ORDERS_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:orders:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { OrdersController } from './orders';
import { CadController } from './cad';
import { BulkMerchController } from './merch/bulk-merch.controller';

const RUN = !!process.env.ORDERS_DB_TEST, opt = { skip: !RUN, timeout: 60000 };
let db: any, c: any, bulk: any, buyer: any, order: any, style: any;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase();
const later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const row = (color: string, size: string, qty: number) => ({ color, size, qty }), sheet = (x = {}) => ({ styleNo: `S${tag}`, quantity: 300, breakdowns: [], pos: [{ poNumber: `A${tag}`, totalQty: 100, ccd: later(60) }, { poNumber: `B${tag}`, totalQty: 200, ccd: later(70) }], ...x });
const now = () => db.style.findUnique({ where: { id: style.id }, include: { order: true, breakdowns: true, purchaseOrders: { include: { breakdowns: true }, orderBy: { poNumber: 'asc' } } } });
const send = (s: any) => s.purchaseOrders.map((p: any) => ({ id: p.id, poNumber: p.poNumber, totalQty: p.totalQty, ccd: p.ccd.toISOString().slice(0, 10) }));

before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BULK'], ['other', 'MERCH_BULK'], ['head', 'MERCH_HEAD'], ['cad', 'CAD']]) {
    const r = await db.role.findUnique({ where: { code: role } }), u = await db.user.create({ data: { email: `${k}.${tag}@order.test`, name: k, passwordHash: 'x', roles: { create: { roleId: r.id } } } }); U[k] = { id: u.id, name: k, roles: [role] };
  }
  c = new OrdersController(db); bulk = new BulkMerchController(db); buyer = await db.buyer.create({ data: { code: `O${tag}`, name: `Orders ${tag}` } });
});
after(async () => { if (db) await db.$disconnect(); });

test('an order is saved only when it is complete, and its PO and file only once', opt, async () => {
  const count = () => db.order.count({ where: { buyerId: buyer.id } });
  await rejects(c.create({ buyerId: buyer.id, styles: [sheet()] }, as('cad')), /not allowed/);
  await rejects(c.create({ buyerId: buyer.id, styles: [sheet({ quantity: 299 })] }, as('merch')), /POs have 300/);
  await rejects(c.create({ buyerId: buyer.id, styles: [sheet({ pos: [{ poNumber: '', totalQty: 300, ccd: later(9) }] })] }, as('merch')), /PO number/);
  assert.equal(await count(), 0);
  const top = (await c.jobSequence()).nextJobNo;
  ({ order } = await c.create({ buyerId: buyer.id, source: { fileName: 'po.pdf', fileSha256: tag }, styles: [sheet()] }, as('merch'))); style = order.styles[0];
  assert.equal(order.jobNo.split(' ').at(-1), String(top)); assert.equal(order.merchandiserId, U.merch.id); assert.equal(order.source, 'IMPORT'); assert.equal(order.totalQty, 300);
  await rejects(c.create({ buyerId: buyer.id, styles: [sheet()] }, as('merch')), /already in job/);
  await rejects(c.create({ buyerId: buyer.id, source: { fileName: 'po.pdf', fileSha256: tag }, styles: [sheet({ styleNo: `T${tag}` })] }, as('merch')), /This file is already job/);
});
test('fabric, labels and destinations of the buyer sheet are kept; they follow a changed PO', opt, async () => {
  const deliveries = [{ lineNo: 1, destination: 'WHS Germany', qty: 60, ccd: later(60), pack: 'MIX 10', polybag: false, boxes: 6, perBox: 10, cells: [row('Red', 'M', 60)] }, { lineNo: 2, destination: 'E-COM', qty: 40, ccd: later(75) }];
  const s = (await c.create({ buyerId: buyer.id, source: { fileName: 'sheet.pdf' }, styles: [sheet({ styleNo: `D${tag}`, quantity: 100, metadata: { sheet: { fabrics: [{ part: 'Shell', gsm: 210 }], trims: [{ name: 'Main Label' }] } }, pos: [{ poNumber: `D${tag}`, totalQty: 100, ccd: later(60), deliveries }] })] }, as('merch'))).order.styles[0];
  const read = async () => (await bulk.detail(s.id, as('merch'))).style, day = (d: any) => new Date(d).toISOString().slice(0, 10);
  let x = await read(); assert.equal(x.sourceMetadata.sheet.fabrics[0].gsm, 210);
  assert.equal((await new CadController(db).job(s.id, as('cad'))).sheetFabrics[0].gsm, 210, 'CAD starts with the cloth of the sheet');
  assert.deepEqual(x.purchaseOrders[0].deliveries.map((d: any) => [d.destination, d.qty, day(d.ccd), d.boxes, d.polybag]), [['WHS Germany', 60, later(60), 6, false], ['E-COM', 40, later(75), null, null]]);
  const po = { id: x.purchaseOrders[0].id, poNumber: `D${tag}`, totalQty: 100, ccd: later(65) };
  await c.savePos(s.id, { pos: [po], reason: 'New date' }, as('merch')); x = await read();
  assert.deepEqual(x.purchaseOrders[0].deliveries.map((d: any) => day(d.ccd)), [later(65), later(75)], 'the destination with the old date moves along');
  await c.savePos(s.id, { pos: [{ ...po, totalQty: 90 }], reason: 'Less' }, as('merch')); assert.equal((await read()).purchaseOrders[0].deliveries.length, 0, 'the old split is wrong now');
});
test('the running number starts after the imported jobs, and a repeat takes a free lot', opt, async () => {
  const f = await db.factory.findUnique({ where: { code: 'NFL' } }), top = (await c.jobSequence()).lastJobNo, base = String(Math.max(top, 40000) + 5);
  await db.order.create({ data: { jobNo: `${base} 2nd`, factoryId: f.id, buyerId: buyer.id, totalQty: 1, createdById: U.head.id } });
  assert.equal((await c.repeatBases()).find((x: any) => x.base === base).nextLot, '3rd');
  await rejects(c.create({ buyerId: buyer.id, jobType: 'REPEAT', repeatBaseJobNo: base, repeatLotNo: '2', styles: [sheet({ styleNo: `R${tag}` })] }, as('merch')), /already exists/);
  const rep = await c.create({ buyerId: buyer.id, jobType: 'REPEAT', repeatBaseJobNo: base, repeatLotNo: '3', merchandiserId: U.other.id, styles: [sheet({ styleNo: `R${tag}` })] }, as('head'));
  assert.match(rep.order.jobNo, new RegExp(`${base} 3rd$`)); assert.equal(rep.order.merchandiserId, U.other.id);
  const next = await c.create({ buyerId: buyer.id, styles: [sheet({ styleNo: `N${tag}` })] }, as('merch'));
  assert.equal(next.order.jobNo.split(' ').at(-1), String(Number(base) + 1));
});
test('colour and size per PO add up to the job', opt, async () => {
  const [a, b] = (await now()).purchaseOrders;
  await rejects(bulk.breakdown(style.id, { poId: a.id, rows: [row('Red', 'M', 90)] }, as('merch')), /total is 90/);
  await bulk.breakdown(style.id, { poId: a.id, rows: [row('Red', 'M', 100)] }, as('merch')); assert.equal((await now()).breakdowns.length, 0);
  await bulk.breakdown(style.id, { poId: b.id, rows: [row('Red', 'M', 50), row('Blue', 'M', 150)] }, as('merch'));
  assert.deepEqual((await now()).breakdowns.map((r: any) => [r.color, r.qty]).sort(), [['Blue', 150], ['Red', 150]]);
});
test('a changed PO moves quantity, fabric, trims and the T&A task', opt, async () => {
  await bulk.cad(style.id, { parts: [{ part: 'Body', consKgDz: 2.4 }] }, as('cad'));
  await bulk.saveChecklist(style.id, { lines: [{ name: 'Main label', perPc: 1, wastePct: 0 }, { name: 'Poly bag', perPc: 1, wastePct: 0 }] }, as('merch'));
  const line = await db.trimsChecklistLine.findFirst({ where: { name: 'Main label', checklist: { styleId: style.id } } }); await db.trimsChecklistLine.update({ where: { id: line.id }, data: { orderStatus: 'ORDERED' } });
  const s = await now(), pos = send(s); pos[0].totalQty = 700; pos[0].ccd = later(50);
  await rejects(c.savePos(style.id, { pos }, as('merch')), /reason/); await rejects(c.savePos(style.id, { pos, reason: 'x' }, as('other')), /Only the job merchandiser/); await rejects(c.savePos(style.id, { pos: send(s), reason: 'x' }, as('merch')), /Nothing is changed/);
  assert.equal((await c.savePos(style.id, { pos, reason: 'Buyer mail' }, as('merch'))).quantity, 900);
  const n = await now(); assert.equal(n.quantity, 900); assert.equal(n.order.totalQty, 900); assert.equal(n.purchaseOrders[0].breakdowns.length, 0, 'the old table of the PO is gone'); assert.equal(n.purchaseOrders[1].breakdowns.length, 2);
  assert.equal(n.purchaseOrders[0].shipmentDate.toISOString().slice(0, 10), later(50)); assert.deepEqual(n.sourceMetadata.poHistory[0].changes.map((x: any) => x.what), ['QTY', 'CCD']); assert.equal(n.sourceMetadata.qtyRevisionHistory[0].newQuantity, 900);
  assert.equal((await db.merchStep.findUnique({ where: { styleId_step: { styleId: style.id, step: 'CAD' } } })).data.finishKg, 180);
  assert.deepEqual((await db.trimsChecklistLine.findMany({ where: { checklist: { styleId: style.id } }, orderBy: { name: 'asc' } })).map((l: any) => Number(l.requiredQty)), [300, 900]);
  const titles = (await db.task.findMany({ where: { entityId: style.id, status: 'PENDING' } })).map((t: any) => t.title).join('|');
  for (const re of [/CAD consumption re-check/, /Trims already ordered/, /Ship date changed/]) assert.match(titles, re);
  await rejects(c.reviseStyleQuantity(style.id, { newQuantity: 5, reason: 'x' }, as('merch')), /on the PO/);
});
test('a cancelled PO leaves; pieces that are shipped stay', opt, async () => {
  await db.productionEntry.create({ data: { entryDate: new Date(later(0)), process: 'SHIP', styleId: style.id, color: 'Red', qty: 250, createdById: U.head.id } });
  const pos = send(await now());
  await rejects(c.savePos(style.id, { pos: [pos[1]], reason: 'Cancelled' }, as('merch')), /250 pcs are already shipped/);
  await c.savePos(style.id, { pos: [pos[0], { poNumber: `C${tag}`, totalQty: 10, ccd: later(90) }], reason: 'B cancelled' }, as('merch'));
  const n = await now(); assert.equal(n.quantity, 710); assert.deepEqual(n.purchaseOrders.map((p: any) => p.poNumber), [`A${tag}`, `C${tag}`]);
  const r = (await bulk.list(as('merch'), undefined, undefined, undefined, undefined, '1', '1')).rows.find((x: any) => x.styleId === style.id); assert.equal(r.shipped, 250); assert.equal(r.pos.length, 2);
});
test('front and back picture: saved with the order, changed by its own merchandiser, shown as due', opt, async () => {
  const front = '/api/uploads/items/aa-11.jpg', back = '/api/uploads/items/bb-22.jpg', of = async (id: string) => (await bulk.list(as('merch'), undefined, undefined, undefined, undefined, '1', '1')).rows.find((x: any) => x.styleId === id).picture;
  const { order: o } = await c.create({ buyerId: buyer.id, styles: [sheet({ styleNo: `P${tag}`, itemImageUrl: front, backPrint: true })] }, as('merch')), id = o.styles[0].id;
  assert.equal(o.styles[0].imageUrl, front); assert.equal(await of(id), 'BACK_DUE'); assert.equal(await of(style.id), 'FRONT_DUE');
  await rejects(c.savePictures(id, { back }, as('other')), /Only the job merchandiser/); await rejects(c.savePictures(id, { back }, as('cad')), /not allowed|cannot|only/i);
  const p = await c.savePictures(id, { back }, as('merch')); assert.deepEqual([p.imageUrl, p.backImageUrl, p.backPrint], [front, back, true]); assert.equal(await of(id), 'ADDED');
  await c.savePictures(id, { front: null, backPrint: false }, as('merch')); assert.equal(await of(id), 'FRONT_DUE');
  assert.equal(await db.auditLog.count({ where: { action: 'STYLE_PICTURES', entityId: id } }), 2);
});
test('one picture for the job: a change reaches all its styles; a set has a bottom too', opt, async () => {
  const front = '/api/uploads/items/cc-11.jpg', bottom = '/api/uploads/items/dd-22.jpg', { order: o } = await c.create({ buyerId: buyer.id, styles: [sheet({ styleNo: `Q1${tag}` }), sheet({ styleNo: `Q2${tag}` })] }, as('merch'));
  await c.savePictures(o.styles[0].id, { front, topBottom: true, bottom }, as('merch'));
  const all = await db.style.findMany({ where: { orderId: o.id } }); assert.equal(all.length, 2); for (const s of all) assert.deepEqual([s.imageUrl, s.topBottom, s.bottomImageUrl], [front, true, bottom]);
});
test('one file, several jobs: all or none, each with its typed number', opt, async () => {
  const count = () => db.order.count({ where: { buyerId: buyer.id } }), was = await count(), n = (await c.jobSequence()).nextJobNo, src = { fileName: 'many.pdf', fileSha256: `M${tag}` };
  const one = (styleNo: string) => sheet({ styleNo: `${styleNo}${tag}`, pos: [{ poNumber: `${styleNo}${tag}`, totalQty: 300, ccd: later(60) }] });
  await rejects(c.createJobs({ jobs: [{ buyerId: buyer.id, jobNo: String(n), source: src, styles: [one('J1')] }, { buyerId: buyer.id, jobNo: 'abc', styles: [one('J2')] }] }, as('merch')), /job number/); assert.equal(await count(), was, 'nothing is saved');
  await rejects(c.create({ buyerId: buyer.id, jobNo: String(n + 5000), styles: [one('J2')] }, as('merch')), /far above/);
  const { orders } = await c.createJobs({ jobs: [{ buyerId: buyer.id, jobNo: String(n), source: src, styles: [one('J1'), one('J2')] }, { buyerId: buyer.id, jobNo: String(n + 1), source: src, styles: [one('J3')] }] }, as('merch'));
  assert.deepEqual(orders.map((o: any) => [o.jobNo.split(' ').at(-1), o.styles.length]), [[String(n), 2], [String(n + 1), 1]]);
  await rejects(c.create({ buyerId: buyer.id, jobNo: String(n), styles: [one('J4')] }, as('merch')), /already exists/); await rejects(c.create({ buyerId: buyer.id, source: src, styles: [one('J4')] }, as('merch')), /This file is already job/);
  const lot = (await c.create({ buyerId: buyer.id, jobNo: `${n} 2`, styles: [sheet({ styleNo: `J1${tag}`, pos: [{ poNumber: `J9${tag}`, totalQty: 300, ccd: later(90) }] })] }, as('merch'))).order; assert.match(lot.jobNo, new RegExp(`${n} 2nd$`));
  const [a, b] = (await c.knownStyles({ buyerId: buyer.id, styles: [{ styleNo: `j1${tag}`, qty: 1, ccd: later(1), pos: [] }, { styleNo: `NONE${tag}`, qty: 1, ccd: '', pos: [] }] })).styles;
  assert.deepEqual([a.base, a.last.jobNo, a.already, b], [String(n), lot.jobNo, null, null]);
});
test('an order that the factory reports already hold is not saved again', opt, async () => {
  const f = await db.factory.findUnique({ where: { code: 'NFL' } }), no = `BAD${String(Date.now()).slice(-7)}`, job = String(10000 + (Date.now() % 30000));
  await db.order.create({ data: { jobNo: `${job} 6th`, factoryId: f.id, buyerId: buyer.id, totalQty: 900, createdById: U.head.id, sourceMetadata: { factoryFiles: true }, styles: { create: [{ styleNo: `${no}E+F`, quantity: 900, purchaseOrders: { create: [{ poNumber: 'IMPORT-MASTER', totalQty: 900, ccd: new Date(later(40)) }] } }] } } });
  const utg = (l: string) => sheet({ styleNo: `${no}${l}`, pos: [{ poNumber: `${no}${l}`, referenceType: 'ORDER', totalQty: 300, ccd: later(45) }] });
  await rejects(c.create({ buyerId: buyer.id, styles: [utg('F')] }, as('merch')), new RegExp(`already in job ${job} 6th`));
  assert.equal((await c.create({ buyerId: buyer.id, jobNo: `${job} 7th`, styles: [utg('G')] }, as('merch'))).order.styles.length, 1);
});
