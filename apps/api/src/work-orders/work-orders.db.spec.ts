// @ts-nocheck -- DB integration test
/** Work order sheets on PostgreSQL. Run: WORK_ORDERS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/work-orders/work-orders.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PlanningRecordsController } from '../planning-records/planning-records.controller';
import { WorkOrdersController } from './work-orders.controller';

const RUN = !!process.env.WORK_ORDERS_DB_TEST, skip = !RUN, tag = String(10000 + (Date.now() % 89999));
let db, api, plan, user, buyer, factory, a, b;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), merch = () => as('MERCH_BULK');
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const make = async (jobNo, over = {}) => (await db.order.create({ data: { jobNo, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `S${jobNo}`, quantity: 1000, printEmbType: 'Print', printEmbDesc: 'Chest logo', breakdowns: { create: [{ color: 'Red', size: 'S', qty: 400 }, { color: 'Red', size: 'M', qty: 200 }, { color: 'Blue', size: 'S', qty: 400 }] }, purchaseOrders: { create: { poNumber: `PO${jobNo}`, totalQty: 1000, ccd: new Date('2027-03-01') } }, ...over } } }, include: { styles: true } })).styles[0];
const head = { supplier: 'Sky Prints', closeDate: '2027-02-01', issueDate: '2027-01-01' };

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); api = new WorkOrdersController(db); plan = new PlanningRecordsController(db);
  user = await db.user.create({ data: { email: `wo.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `W${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `W${tag}`, name: 'Test factory' } });
  a = await make(`${tag}`, { trimsChecklist: { create: { status: 'READY', lines: { create: [{ sortNo: 1, name: 'Main label', unit: 'pcs', perPc: 1, wastePct: 3, requiredQty: 1029.99 }, { sortNo: 2, name: 'Thread', spec: '50/2', colour: 'Red', size: '4000 m', forColour: 'Red', unit: 'cone', perPc: 0.031, wastePct: 2, requiredQty: 32 }] } } } });
  b = await make(`${tag} 2nd`);
});
after(async () => {
  if (!RUN) return;
  await db.workOrderSheet.deleteMany({ where: { createdById: user.id } }); await db.planningRecord.deleteMany({ where: { styleId: { in: [a.id, b.id] } } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.knitOutsideAllocation.deleteMany({ where: { line: { source: `T${tag}` } } }); await db.dyeingLine.deleteMany({ where: { source: `T${tag}` } }); await db.knitLine.deleteMany({ where: { source: `T${tag}` } });
  await db.order.deleteMany({ where: { buyerId: buyer.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('trims come from the merchandiser\'s list, are marked ordered when issued and opened again when cancelled', { skip }, async () => {
  const p = await api.prefill('TRIMS', a.id); assert.deepEqual(p.lines.map((l) => [l.item, l.qty, l.extra]), [['Main label', 1000, 3], ['Thread, 50/2', 31, 2]]); assert.deepEqual([p.lines[1].colour, p.lines[1].size, p.lines[1].remarks], ['Red', '4000 m', 'For Red garments']);
  await refused(api.create({ kind: 'TRIMS', ...head, lines: [p.lines[0]] }, as('TRIMS_STORE')), /not allowed/);
  const w = await api.create({ kind: 'TRIMS', ...head, lines: [p.lines[0]] }, merch()); assert.match(w.no, /^TR-27-\d{4}$/);
  const status = async () => (await db.trimsChecklistLine.findMany({ where: { checklist: { styleId: a.id } }, orderBy: { sortNo: 'asc' } })).map((l) => l.orderStatus);
  assert.deepEqual(await status(), ['NOT_ORDERED', 'NOT_ORDERED']); await api.issue(w.id, merch()); assert.deepEqual(await status(), ['ORDERED', 'NOT_ORDERED']);
  assert.equal((await api.prefill('TRIMS', a.id)).lines[0].on, w.no);
  await refused(api.save(w.id, { ...head, lines: p.lines }, merch()), /Revise it first/);
  await api.revise(w.id, { reason: 'Quantity changed' }, merch()); await api.save(w.id, { ...head, lines: [p.lines[1]] }, merch()); await api.issue(w.id, merch());
  assert.deepEqual(await status(), ['NOT_ORDERED', 'ORDERED']); assert.equal((await api.one(w.id, merch())).revision, 1);
  await refused(api.cancel(w.id, {}, merch()), /why/); await api.cancel(w.id, { reason: 'Other supplier' }, merch()); assert.deepEqual(await status(), ['NOT_ORDERED', 'NOT_ORDERED']);
});
test('a printing sheet of two jobs becomes the work orders that Printing follows', { skip }, async () => {
  const p = await api.prefill('PRINTING', `${a.id},${b.id}`); assert.deepEqual(p.lines.map((l) => [l.colour, l.qty, l.item]).slice(0, 2), [['Blue', 400, 'Chest logo'], ['Red', 600, 'Chest logo']]);
  const back = { ...p.lines[0], item: 'Back print', part: 'Back' }; // a second print on the same pieces
  const w = await api.create({ kind: 'PRINTING', ...head, lines: [...p.lines, back] }, merch()); await api.issue(w.id, merch());
  const mine = async () => (await plan.subcontracts(merch())).rows.filter((r) => [a.id, b.id].includes(r.styleId)), rows = await mine();
  assert.deepEqual(rows.map((r) => [r.workOrderNo, r.vendorName, r.orderQty, r.expectedReturnDate, r.sheetId]).sort(), [[`${w.no}/${tag} 2nd`, 'Sky Prints', 1000, '2027-02-01', w.id], [`${w.no}/${tag}`, 'Sky Prints', 1000, '2027-02-01', w.id]]);
  await refused(plan.subcontract({ styleId: a.id, workOrderNo: rows[0].workOrderNo, vendorName: 'X', orderQty: 5 }, merch()), /comes from its work order sheet|already exists/);
  await api.revise(w.id, { reason: 'Quantity changed' }, merch()); await api.save(w.id, { ...head, lines: p.lines.filter((l) => l.styleId === a.id) }, merch()); await api.issue(w.id, merch());
  assert.deepEqual((await mine()).map((r) => r.workOrderNo), [w.no]); await api.cancel(w.id, { reason: 'x' }, merch()); assert.equal((await mine()).length, 0);
});
test('print lines by part as Planning entered them; a merchandiser sees the sheets of the own jobs', { skip }, async () => {
  const garment = { item: 'T-shirt', rows: [{ kind: 'PRINT', part: 'Front', type: 'Rubber', clr: 3, colors: ['Red'], note: '' }, { kind: 'PRINT', part: 'Neck label', type: 'Transfer', clr: null, colors: [], note: '' }, { kind: 'EMB', part: 'Sleeve', type: 'Flat', clr: 1, colors: [], note: '' }] };
  await db.style.update({ where: { id: b.id }, data: { sourceMetadata: { garment } } });
  const p = await api.prefill('PRINTING', b.id); assert.deepEqual(p.lines.map((l) => [l.part, l.colour, l.qty, l.item]), [['Front', 'Red', 600, '3 colours, Rubber'], ['Neck label', 'Blue', 400, 'Transfer'], ['Neck label', 'Red', 600, 'Transfer']]);
  const w = await api.create({ kind: 'PRINTING', ...head, lines: p.lines }, merch()), seen = async (id, role) => (await api.list({ user: { id, name: 'x', roles: [role] } })).rows.some((r) => r.id === w.id);
  assert.deepEqual([await seen(user.id, 'MERCH_BULK'), await seen('nobody', 'MERCH_BULK'), await seen('nobody', 'MERCH_HEAD')], [true, false, true]); await api.cancel(w.id, { reason: 'x' }, merch());
});
test('dyeing and knitting fill from the program of the section', { skip }, async () => {
  await db.dyeingLine.create({ data: { source: `T${tag}`, sourceRow: 1, month: '2027-01', buyer: 'B', jobNo: tag, colour: 'Red', data: { j: tag, c: 'Red', f: 'S/J', gsm: '180', dia: '72', rb: 100, rl: 10, gb: 115 } } });
  assert.deepEqual((await api.prefill('DYEING', `${a.id},${b.id}`)).lines.map((l) => [l.styleId === a.id, l.part, l.finish, l.qty, l.item]), [[true, 'Body', 100, 115, 'S/J - 180 GSM'], [true, 'Rib', 10, 12, 'S/J - 180 GSM']]);
  // No greige yet: by the loss matrix, on the quantity of the whole colour; a fabric nobody can name stays empty.
  await db.dyeingLine.createMany({ data: [['Navy', 'S/J 100% combed cotton', 880], ['Black', 'CVC fleece', 95, 'Brush'], ['Pink', 'Imported', 50]].map(([c, f, rb, ap], i) => ({ source: `T${tag}`, sourceRow: 10 + i, month: '2027-01', buyer: 'B', jobNo: tag, colour: c, data: { j: tag, c, f, rb, ap } })) });
  assert.deepEqual((await api.prefill('DYEING', a.id)).lines.slice(2).map((l) => [l.colour, l.finish, l.qty]), [['Navy', 880, 1000], ['Black', 95, 108], ['Pink', 50, 0]]);
  const k = { source: `T${tag}`, buyer: 'B', jobCode: tag, colour: 'Red', fabric: 'S/J', yarnCount: '30/1', orderKg: 120 };
  await db.knitLine.create({ data: k }); await db.knitLine.create({ data: { ...k, colour: 'Blue', mode: 'OUTSOURCE', finalKg: 90, outside: { create: { factory: 'Loop Knit', allocatedById: user.id } } } });
  const p = await api.prefill('KNITTING', a.id); assert.equal(p.supplier, 'Loop Knit'); assert.deepEqual(p.lines.map((l) => [l.colour, l.qty, l.pick]).sort(), [['Blue', 90, true], ['Red', 120, false]]);
});
test('two people on one draft, and an incomplete sheet', { skip }, async () => {
  const p = await api.prefill('YARN_DYEING', a.id), yd = as('YARN_MANAGEMENT'), w = await api.create({ kind: 'YARN_DYEING', ...head, lines: p.lines }, yd), was = (await api.one(w.id, yd)).updatedAt;
  await refused(api.issue(w.id, yd), /Line 1 has no quantity/);
  await new Promise((r) => setTimeout(r, 5)); await api.save(w.id, { ...head, seen: was, lines: p.lines }, yd); await refused(api.save(w.id, { ...head, seen: was, lines: p.lines }, yd), /Someone else/);
  const l = await api.list(yd); assert.deepEqual(l.makes, ['YARN_DYEING']); assert.equal(l.suppliers.YARN_DYEING.some((s) => s.supplier === 'Sky Prints'), true);
});
