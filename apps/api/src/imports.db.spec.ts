/** Excel import on PostgreSQL. Run: IMPORTS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/imports.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { bulletinBook } from './ie/bulletin.sample';
import { ImportsController } from './imports';
import { PlanningController } from './planning';

const RUN = !!process.env.IMPORTS_DB_TEST, opt = { skip: !RUN }, base = 7_000_000 + (Date.now() % 900_000) * 1; let db: any, c: ImportsController, plan: any, sew: any;
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const job = (n: number) => String(base + n);
const file = (rows: object[], sheet = 'ERP_MASTER_IMPORT') => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.json_to_sheet(rows), sheet); return { originalname: 'plan.xlsx', buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }) }; };
const row = (n: number, qty: number, more = {}) => ({ Buyer: 'ONLY', Job_No: job(n), Style_No: `IMP${job(n)}`, Order_Qty_Pcs: qty, Ex_Factory_Date: '2027-03-01', Cargo_Closing_Date: '2027-03-05', ...more });
const order = (n: number) => db.order.findUnique({ where: { jobNo: job(n) }, include: { styles: { include: { purchaseOrders: true } } } });
before(async () => {
  if (!RUN) return; db = new PrismaClient(); c = new ImportsController(db);
  const user = async (code: string) => { const u = await db.user.create({ data: { email: `${code}.${base}@imp.test`, name: code, passwordHash: 'x' } }); return { user: { id: u.id, name: code, roles: [code] } }; };
  plan = await user('PLANNING'); plan.user.roles.push('MERCH_HEAD'); sew = await user('SEWING');
});
after(async () => { if (db) await db.$disconnect(); });

test('a file is read, checked, saved once and taken back', opt, async () => {
  await rejects(c.preview(file([row(1, 100)]), {}, sew), /may not import/); await rejects(c.preview(file([{ a: 1 }], 'Mine'), {}, plan), /does not know this Excel. Sheets in it: Mine/);
  const p = await c.preview(file([row(1, 100), row(2, 200)]), {}, plan); assert.deepEqual([(await c.summary(p.batchId, plan)).newJobs, (await c.summary(p.batchId, plan)).changedJobs], [2, 0]);
  const two = (await c.reviewRows(p.batchId, job(2))).rows[0]; await rejects(c.editStagedRow(p.batchId, two.id, { patch: { orderQty: 1.5 } }, plan), /whole pieces/); await rejects(c.editStagedRow(p.batchId, two.id, { patch: { orderQty: 5 } }, sew), /may not import/);
  await c.editStagedRow(p.batchId, two.id, { patch: { orderQty: 250 } }, plan); await rejects(c.commit(p.batchId, sew), /may not import/);
  assert.deepEqual((await Promise.allSettled([c.commit(p.batchId, plan), c.commit(p.batchId, plan)])).map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.deepEqual([(await order(2)).totalQty, (await order(2)).createdById], [250, plan.user.id]); assert.equal((await order(1)).styles[0].purchaseOrders[0].totalQty, 100); await rejects(c.discard(p.batchId, plan), /already saved/);
  const seen = (await c.batches(plan)).rows.find((b) => b.id === p.batchId)!; assert.deepEqual([seen.by, seen.status, seen.mine], ['PLANNING', 'COMMITTED', true]); assert.equal((await c.batches(sew)).types.length, 0);
  assert.deepEqual(await c.rollback(p.batchId, { reason: 'Wrong file' }, plan), { batchId: p.batchId, back: 2, kept: [] }); assert.equal(await order(1), null); await rejects(c.rollback(p.batchId, { reason: 'Wrong file' }, plan), /Only a saved import/);
});
test('taking back keeps every job that somebody worked on', opt, async () => {
  await db.dyeingLine.create({ data: { source: `T${base}`, sourceRow: 1, month: '2026-12', buyer: 'ONLY', jobNo: job(6), data: {} } });
  const first = await c.preview(file([row(3, 100), row(4, 100), row(5, 100), row(6, 100)]), {}, plan); await c.commit(first.batchId, plan);
  const second = await c.preview(file([row(3, 130)]), {}, plan); assert.equal((await c.summary(second.batchId, plan)).changedJobs, 1); await c.commit(second.batchId, plan); assert.equal((await order(3)).totalQty, 130);
  const [o4, o5] = [await order(4), await order(5)];
  await db.productionEntry.create({ data: { styleId: o4.styles[0].id, process: 'CUT', color: 'Black', entryDate: new Date('2026-12-24'), qty: 10, createdById: plan.user.id } });
  await db.purchaseOrder.update({ where: { id: o5.styles[0].purchaseOrders[0].id }, data: { ccd: new Date('2027-04-01') } });
  assert.deepEqual((await c.rollback(first.batchId, { reason: 'Wrong file' }, plan)).kept, [3, 4, 5].map(job)); assert.equal(await order(6), null); assert.equal((await order(4)).totalQty, 100);
  assert.deepEqual((await c.batches(plan)).rows.find((b) => b.id === first.batchId)!.kept, [3, 4, 5].map(job));
  assert.deepEqual((await c.rollback(second.batchId, { reason: 'Wrong file' }, plan)).kept, []); assert.equal((await order(3)).totalQty, 100);
});
test('a file that was not saved can be thrown away', opt, async () => {
  const p = await c.preview(file([row(7, 100)]), {}, plan); await rejects(c.discard(p.batchId, sew), /may not import/); await c.discard(p.batchId, plan); assert.equal(await db.importBatch.findUnique({ where: { id: p.batchId } }), null); assert.equal(await order(7), null);
});
test('the factory line plan sheet fills the Gantt and leaves the order as merchandising has it', opt, async () => {
  const head = ['Line', 'SL No.', 'Buyer', 'Job', 'Style', 'Item', 'Sewing  Start Date', 'CCD', 'O.Qty', 'No of M/C', 'SMV', 'TGT', 'Present Status', 'Merchant Name', 'Plan Fail Reason', 'Remarks', 'Line'];
  const line = (at: string, n: number, start: string, qty: number, mc: number, more: any[] = []) => [at, '', 'ONLY', job(n), `IMP${job(n)}`, 'T-shirt', new Date(start), new Date('2027-03-10'), qty, mc, 8, 100, 'Need Cut', 0, more[0] ?? 0, more[1] ?? '', at];
  // 2027-02-01 is a Monday. D: 100 pcs x 10 h x 65% = 650 a day.
  const rows = [['Sewing Line Plan & Execution March'], head, line('D', 21, '2027-02-01', 1300, 25, ['Fabric late']), line('D', 22, '2027-02-04', 650, 25), line('Sew-02 to Sew-01', 23, '2027-02-10', 500, 25), line('E', 24, '2027-02-02', 1500, 20, ['', 'E+C']), line('C', 24, '2027-02-01', 1500, 20, ['', 'E+C']), ['Total', '', '', '', '', '', '', '', 9999]];
  const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(rows as any), "March'27"); const sheet = { originalname: 'line plan.xlsx', buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }) };
  const orders = await c.preview(file([row(22, 1300)]), {}, plan); await c.commit(orders.batchId, plan);
  await rejects(c.preview(sheet, {}, sew), /may not import/); const p = await c.preview(sheet, {}, plan); assert.equal(p.reportType, 'SEWING_LINE_PLAN'); assert.equal(p.totalRows, 5); await c.commit(p.batchId, plan);
  const g = async (n: number) => ((await order(n)).styles[0].sourceMetadata as any).ganttPlan, d = (v: any) => JSON.stringify(v).slice(1, 11);
  const a = await g(21); assert.deepEqual([a.lineCode, a.floorCode, d(a.startDate), d(a.finishDate), a.dailyTarget, a.efficiencyPct, a.workingHours, a.remark, a.risk], ['D', 'Sewing-01', '2027-02-01', '2027-02-02', 650, 65, 10, 'Fabric late', 'ON_TRACK']);
  assert.ok((await db.machinePool.findFirst({ where: { lineId: a.lineId, active: true } })).machineCount > 0);
  const b = await g(22); assert.deepEqual([b.dayTargets, (await order(22)).totalQty, d((await order(22)).styles[0].purchaseOrders[0].ccd), b.bufferDays > 0], [[650, 650], 1300, '2027-03-05', true], 'quantity and ship date of the order count');
  const none = await g(23); assert.deepEqual([none.lineCode, none.sheetPlace, d(none.startDate)], [undefined, 'Sew-02 to Sew-01', '2027-02-10']);
  const two = await g(24); assert.deepEqual([two.lineCode, two.splitPlan.map((x: any) => [x.lineCode, x.pct]), d(two.startDate), two.requiredDays], ['E', [['C', 50]], '2027-02-01', 1]);
  const shown = await new PlanningController(db).gantt(plan, undefined, undefined, undefined, job(23)); assert.equal(shown.length, 1); assert.equal(shown[0].taApproved, false);
  assert.equal((await c.rollback(p.batchId, { reason: 'Wrong file' }, plan)).back, 4); assert.equal(await order(21), null); assert.equal((await order(22)).totalQty, 1300);
});
test('an operation bulletin brings its processes to the job that is there and ends the IE work', opt, async () => {
  const sheet = (n: number, more = {}) => ({ originalname: 'bulletin.xlsx', buffer: bulletinBook([{ name: 'IE BULETIN', job: job(n), style: `IMP-${job(n)}`, processes: [['Shoulder join', 0.4, 'O/L', 2, '1.10'], ['Bottom hem', 0.5, 'F/L', 2, 'Est'], ['Iron', 0.6, 'IR', 3, '']], manual: [['Thread cut', 0.2, 1, '1.4']], ...more }]) }), ask = { reportType: 'IE_BULLETIN' };
  const orders = await c.preview(file([row(31, 5000), row(32, 700)]), {}, plan); await c.commit(orders.batchId, plan); const before = await order(31), style = before.styles[0];
  await db.task.create({ data: { title: 'IE', module: 'IE', entityType: 'STYLE', entityId: style.id, orderId: before.id, ownerRoleCode: 'IE' } });
  const p = await c.preview(sheet(31), ask, plan); assert.equal(p.preview[0].normalizedData.operations.length, 5); await c.commit(p.batchId, plan);
  const after = await order(31), b = after.styles[0].sourceMetadata.ieBulletin;
  assert.deepEqual([after.styles.length, after.totalQty, after.styles[0].quantity, b.status, b.revision, b.smv, b.operator, b.helper, b.finishingManpower, b.machineQty], [1, 5000, 5000, 'RELEASED', 1, 1.82, 4, 1, 3, 4], 'the 1,200 of the sheet does not touch the order');
  assert.deepEqual([b.operations[0].code, b.operations.at(-1).code, b.dailyTarget, b.changeoverMinutes, after.styles[0].sourceMetadata.ganttPlan?.lineCode ?? null], ['1.10', 'H1.4', 1680, 100, style.sourceMetadata.ganttPlan?.lineCode ?? null]);
  assert.equal((await db.task.findFirst({ where: { entityId: style.id, module: 'IE' } })).status, 'COMPLETED');
  const again = await c.preview(sheet(31), ask, plan); await c.commit(again.batchId, plan); assert.equal((await order(31)).styles[0].sourceMetadata.ieBulletin.revision, 2);
  assert.deepEqual((await c.rollback(again.batchId, { reason: 'Wrong file' }, plan)).kept, []); assert.equal((await order(31)).styles[0].sourceMetadata.ieBulletin.revision, 1);
  const wrong = await c.preview({ ...sheet(32), originalname: `Job & Style # ${job(31)} & X.xlsx` }, ask, plan); assert.deepEqual([wrong.validRows, wrong.errorRows], [0, 1]); assert.match(wrong.preview[0].errors[0], /file name says job/);
  await db.style.create({ data: { orderId: (await order(32)).id, styleNo: 'SECOND', quantity: 10 } }); const two = await c.preview(sheet(32, { style: 'THIRD' }), ask, plan); await rejects(c.commit(two.batchId, plan), /has the styles .*SECOND.* says THIRD/); assert.equal((await order(32)).styles.length, 2);
});
test('a bulletin of a job that is not in the ERP goes to the library with its other sheets', opt, async () => {
  const p = (smv: number): [string, number, string, number, string][] => [['Shoulder join', smv, 'O/L', 2, '1.10'], ['Bottom hem', 0.5, 'F/L', 2, 'Est']], one = { job: job(41), style: `IMP-${job(41)}`, manual: [['Thread cut', 0.2, 1, '1.4']] as [string, number, number, string][] };
  const sheet = (smv: number) => ({ originalname: `Job & Style # ${job(41)} & IMP SS V NK TEE.xlsx`, buffer: bulletinBook([{ ...one, name: 'SOLID', processes: p(smv), date: '05-03-2025' }, { ...one, name: 'YD', processes: p(0.9), date: '01-03-2025' }]) }), ask = { reportType: 'IE_BULLETIN' }, docs = () => db.ieBulletinDoc.findMany({ where: { jobNo: job(41) }, orderBy: { variant: 'asc' } });
  const a = await c.preview(sheet(0.4), ask, plan), done: any = await c.commit(a.batchId, plan); assert.deepEqual([done.released, done.library, await order(41)], [0, 2, null]);
  assert.deepEqual((await docs()).map((d: any) => [d.variant, d.itemGroup, d.subItem, d.smv, d.processes]), [['', 'T-shirt', 'SS V-neck', 1.18, 4], ['YD', 'T-shirt', 'SS V-neck', 1.68, 4]]);
  const b = await c.preview(sheet(0.6), ask, plan); await c.commit(b.batchId, plan); assert.equal((await docs())[0].smv, 1.38); await c.rollback(b.batchId, { reason: 'Wrong file' }, plan); assert.equal((await docs())[0].smv, 1.18); await c.rollback(a.batchId, { reason: 'Wrong file' }, plan); assert.equal((await docs()).length, 0);
});
