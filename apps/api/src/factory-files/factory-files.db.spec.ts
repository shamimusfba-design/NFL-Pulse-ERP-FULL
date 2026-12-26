// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * The factory's reports into every section, against a real PostgreSQL database (all migrations applied).
 * Run: FILES_DB_TEST=1 DATABASE_URL=postgresql://... npx tsx --test src/factory-files/factory-files.db.spec.ts
 * Use a disposable test database: the test clears the job data.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { YarnController } from '../yarn-knit/yarn.controller';
import { applyFiles, backup, restore } from './apply';

const RUN = !!process.env.FILES_DB_TEST, TODAY = '2026-12-25'; let db: any, admin: any;
const give = (kind: string, rows: any[], reportDate: string, part = '') => db.factoryFile.upsert({ where: { kind_part: { kind, part } }, update: { reportDate, rows: rows.length, data: rows }, create: { kind, part, reportDate, fileName: `${kind}.xlsx`, rows: rows.length, data: rows, uploadedAt: new Date() } });
const cutting = (date: string, cut: number, cutToday: number) => give('CUTTING', [{ key: '59001', colour: 'Red', qty: 1000, cut, cutToday, input: 500 }], date, date);
const cutRows = async () => (await db.productionEntry.findMany({ where: { process: 'CUT' }, orderBy: { entryDate: 'asc' } })).map((r: any) => [r.entryDate.toISOString().slice(0, 10), r.qty]);

before(async () => {
  if (!RUN) return; const { PrismaClient } = require('@prisma/client'); db = new PrismaClient();
  for (const code of ['NFL', 'NCL']) await db.factory.upsert({ where: { code }, update: {}, create: { code, name: code } });
  await db.role.upsert({ where: { code: 'MERCH_BULK' }, update: {}, create: { code: 'MERCH_BULK', name: 'Bulk' } });
  admin = await db.user.create({ data: { email: `files.${Date.now()}@files.test`, name: 'Files', passwordHash: 'x' } }); admin.roles = ['ADMIN']; await db.factoryFile.deleteMany();
});
after(async () => { if (db) await db.$disconnect(); });

test('the reports become orders and entries, and the same reports again change nothing', { skip: !RUN }, async () => {
  await give('TNA', [{ key: '59001', buyer: 'Files Shop', style: 'F-1', item: 'T Shirt', qty: 1000, factory: 'NFL', merch: 'Files Merch', printEmb: 'None', cutEnd: '2026-12-05', sewStart: '2026-12-08', sewEnd: '2026-12-15', exFactory: '2027-01-20' }], '2026-12-22'); await cutting('2026-12-22', 800, 200);
  const first = await applyFiles(db, admin, TODAY, true); assert.equal(first.orders, 1); assert.deepEqual(first.failed, []);
  const order = await db.order.findUnique({ where: { jobNo: '59001' }, include: { buyer: true, styles: true } }); assert.equal(order.buyer.name, 'Files Shop'); assert.equal(order.totalQty, 1000);
  const merch = await db.user.findUnique({ where: { id: order.merchandiserId } }); assert.equal(merch.name, 'Files Merch'); assert.equal(merch.active, false);
  assert.deepEqual(await cutRows(), [['2026-12-05', 600], ['2026-12-22', 200]]);
  const again = await applyFiles(db, admin, TODAY, false); assert.equal(again.orders, 0); assert.equal(await db.order.count(), 1); assert.deepEqual(await cutRows(), [['2026-12-05', 600], ['2026-12-22', 200]]);
});
test('a newer report brings the job up to date, and what was entered by hand counts once', { skip: !RUN }, async () => {
  const style = await db.style.findFirst(); await db.productionEntry.create({ data: { entryDate: new Date('2026-12-23T00:00:00Z'), process: 'CUT', styleId: style.id, color: 'Red', qty: 50, createdById: admin.id } });
  await cutting('2026-12-24', 1000, 100); await applyFiles(db, admin, TODAY, false);
  const { _sum } = await db.productionEntry.aggregate({ where: { process: 'CUT' }, _sum: { qty: true } }); assert.equal(_sum.qty, 1000);
});
test('print and embroidery that Planning entered by part stay when the reports come again', { skip: !RUN }, async () => {
  const s = await db.style.findFirst({ where: { order: { jobNo: { contains: '59001' } } } }), garment = { item: 'T-shirt', rows: [{ kind: 'PRINT', part: 'Chest', type: 'Rubber', clr: 2, colors: [], note: '' }] };
  await db.style.update({ where: { id: s.id }, data: { printEmbType: 'Print', printEmbDesc: 'Chest 2 clr Rubber print', sourceMetadata: { ...s.sourceMetadata, garment } } });
  await applyFiles(db, admin, TODAY, false);
  const after = await db.style.findUnique({ where: { id: s.id } }); assert.equal(after.printEmbType, 'Print'); assert.equal(after.printEmbDesc, 'Chest 2 clr Rubber print'); assert.deepEqual(after.sourceMetadata.garment, garment);
});
test('the backup puts the cleared data back', { skip: !RUN }, async () => {
  const kept = JSON.parse(JSON.stringify(await backup(db))), had = await cutRows(); await db.productionEntry.deleteMany(); await restore(db, admin, kept); assert.deepEqual(await cutRows(), had);
  await assert.rejects(restore(db, admin, { tables: { User: [] } }), /not a backup/);
});
test('a newer yarn stock corrects the lots that nobody worked on', { skip: !RUN }, async () => {
  const yarn = new YarnController(db), req = { user: admin }, tag = `F${Date.now()}`, lot = (lotNo: string, closingKg: number) => ({ yarnDesc: tag, lotNo, lpNo: '1', closingKg }), kg = async () => (await db.yarnLedger.findMany({ where: { lot: { yarnDesc: tag } }, orderBy: { lot: { lotNo: 'asc' } } })).map((r: any) => Number(r.kg));
  await yarn.import({ asOf: '2026-09-28', counts: [], lots: [lot('A', 100), lot('B', 50)] }, req); await yarn.import({ asOf: '2026-12-20', counts: [], lots: [lot('A', 70)] }, req); assert.deepEqual(await kg(), [70]);
  await yarn.import({ asOf: '2026-12-20', counts: [], lots: [lot('A', 70)] }, req); assert.deepEqual(await kg(), [70]);
});
test('the quota file is taken once: a correction on the page stays until a newer file comes', { skip: !RUN }, async () => {
  const row = (name: string, monthQty: number) => ({ team: 'Team 1', leader: 'L', name, buyers: ['Files Shop'], monthQty, dev: 0, other: 5 });
  await give('QUOTA', [row('Files Kids', 100), row('Files Men', 300)], '2026-04-15'); await give('ORDER_SUMMARY', [{ month: '2027-01', target: 800 }, { name: 'Files Kids', month: '2027-01', confirmed: 10, projected: 20 }], '2026-12-15');
  assert.deepEqual((await applyFiles(db, admin, TODAY, false)).failed, []); const get = (name: string) => db.quotaLine.findUnique({ where: { name } });
  let l = await get('Files Kids'); assert.deepEqual([l.monthQty, l.devQuota, l.smsQuota, l.otherQuota], [100, 0, null, 5]); await db.quotaLine.update({ where: { id: l.id }, data: { monthQty: 150 } });
  await applyFiles(db, admin, TODAY, false); assert.equal((await get('Files Kids')).monthQty, 150); assert.equal((await db.quotaMonth.findFirst({ where: { name: 'Files Kids' } })).projected, 20); assert.equal((await db.quotaTarget.findUnique({ where: { month: '2027-01' } })).target, 800);
  await db.factoryFile.deleteMany({ where: { kind: 'QUOTA' } }); await give('QUOTA', [row('Files Kids', 200)], '2026-12-20'); await applyFiles(db, admin, TODAY, false); assert.equal((await get('Files Kids')).monthQty, 200); assert.equal((await get('Files Men')).active, false);
});
