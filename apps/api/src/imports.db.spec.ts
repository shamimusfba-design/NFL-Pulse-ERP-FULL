/** Excel import on PostgreSQL. Run: IMPORTS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/imports.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { ImportsController } from './imports';

const RUN = !!process.env.IMPORTS_DB_TEST, opt = { skip: !RUN }, base = 7_000_000 + (Date.now() % 900_000) * 1; let db: any, c: ImportsController, plan: any, sew: any;
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const job = (n: number) => String(base + n);
const file = (rows: object[], sheet = 'ERP_MASTER_IMPORT') => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.json_to_sheet(rows), sheet); return { originalname: 'plan.xlsx', buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }) }; };
const row = (n: number, qty: number, more = {}) => ({ Buyer: 'ONLY', Job_No: job(n), Style_No: `IMP${job(n)}`, Order_Qty_Pcs: qty, Ex_Factory_Date: '2027-03-01', Cargo_Closing_Date: '2027-03-05', ...more });
const order = (n: number) => db.order.findUnique({ where: { jobNo: job(n) }, include: { styles: { include: { purchaseOrders: true } } } });
before(async () => {
  if (!RUN) return; db = new PrismaClient(); c = new ImportsController(db);
  const user = async (code: string) => { const u = await db.user.create({ data: { email: `${code}.${base}@imp.test`, name: code, passwordHash: 'x' } }); return { user: { id: u.id, name: code, roles: [code] } }; };
  plan = await user('PLANNING'); sew = await user('SEWING');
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
  assert.deepEqual(await c.rollback(p.batchId, plan), { batchId: p.batchId, back: 2, kept: [] }); assert.equal(await order(1), null); await rejects(c.rollback(p.batchId, plan), /Only a saved import/);
});
test('taking back keeps every job that somebody worked on', opt, async () => {
  await db.dyeingLine.create({ data: { source: `T${base}`, sourceRow: 1, month: '2026-12', buyer: 'ONLY', jobNo: job(6), data: {} } });
  const first = await c.preview(file([row(3, 100), row(4, 100), row(5, 100), row(6, 100)]), {}, plan); await c.commit(first.batchId, plan);
  const second = await c.preview(file([row(3, 130)]), {}, plan); assert.equal((await c.summary(second.batchId, plan)).changedJobs, 1); await c.commit(second.batchId, plan); assert.equal((await order(3)).totalQty, 130);
  const [o4, o5] = [await order(4), await order(5)];
  await db.productionEntry.create({ data: { styleId: o4.styles[0].id, process: 'CUT', color: 'Black', entryDate: new Date('2026-12-24'), qty: 10, createdById: plan.user.id } });
  await db.purchaseOrder.update({ where: { id: o5.styles[0].purchaseOrders[0].id }, data: { ccd: new Date('2027-04-01') } });
  assert.deepEqual((await c.rollback(first.batchId, plan)).kept, [3, 4, 5].map(job)); assert.equal(await order(6), null); assert.equal((await order(4)).totalQty, 100);
  assert.deepEqual((await c.batches(plan)).rows.find((b) => b.id === first.batchId)!.kept, [3, 4, 5].map(job));
  assert.deepEqual((await c.rollback(second.batchId, plan)).kept, []); assert.equal((await order(3)).totalQty, 100);
});
test('a file that was not saved can be thrown away', opt, async () => {
  const p = await c.preview(file([row(7, 100)]), {}, plan); await rejects(c.discard(p.batchId, sew), /may not import/); await c.discard(p.batchId, plan); assert.equal(await db.importBatch.findUnique({ where: { id: p.batchId } }), null); assert.equal(await order(7), null);
});
