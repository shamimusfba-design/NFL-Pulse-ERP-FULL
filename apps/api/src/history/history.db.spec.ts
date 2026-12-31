// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/** Taking an Excel import back, on PostgreSQL. Run: HISTORY_DB_TEST=1 DATABASE_URL=... npx tsx --test src/history/history.db.spec.ts. Use a disposable database: the test clears job and dyeing data. */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as XLSX from 'xlsx';
import { DyeingDeskController } from '../dyeing/desk.controller';
import { applyFiles } from '../factory-files/apply';
import { FactoryFilesController } from '../factory-files/factory-files.controller';
import { MaintenanceController } from '../maintenance/maintenance.controller';
import { toJson } from '../merch/merch.common';
import { factoryToday } from '../trims/trims.rules';
import { KnittingController } from '../yarn-knit/knitting.controller';
import { YarnController } from '../yarn-knit/yarn.controller';
import { HistoryController } from './history.controller';
import { track } from './undo';

const RUN = !!process.env.HISTORY_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase(), today = factoryToday(); let db: any, h: HistoryController, admin: any, req: any;
const run = async (kind: string) => db.importRun.findFirst({ where: { kind, takenBackAt: null }, orderBy: [{ at: 'desc' }, { id: 'desc' }] });
const back = async (kind: string, who = req) => h.back((await run(kind)).id, { reason: 'Wrong file' }, who), rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });

before(async () => {
  if (!RUN) return; const { PrismaClient } = require('@prisma/client'); db = new PrismaClient(); h = new HistoryController(db);
  for (const code of ['NFL', 'NCL']) await db.factory.upsert({ where: { code }, update: {}, create: { code, name: code } });
  const u = await db.user.create({ data: { email: `history.${tag}@test.local`, name: 'History', passwordHash: 'x' } }); admin = { id: u.id, name: u.name, roles: ['ADMIN'] }; req = { user: admin };
  await db.importRun.deleteMany();
});
after(async () => { if (db) await db.$disconnect(); });

test('every table writes down what an import does; a new table needs SELECT import_watch() in its migration', opt, async () => {
  const rows = await db.$queryRaw`SELECT c.relname::text t FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'import_change')`;
  assert.deepEqual(rows.map((r) => r.t).sort(), ['AuditLog', 'DyeingChange', 'ImportChange', 'ImportRun', 'StoreChange', '_prisma_migrations']);
});

test('yarn: untouched lots go back, a lot that was used stays and is named', opt, async () => {
  const yarn = new YarnController(db), lot = (lotNo: string, closingKg: number) => ({ yarnDesc: `H ${tag}`, lotNo, closingKg }), kg = async () => Object.fromEntries((await db.yarnLot.findMany({ where: { yarnDesc: `H ${tag}` }, include: { ledger: true }, orderBy: { lotNo: 'asc' } })).map((l) => [l.lotNo, l.ledger.reduce((s, x) => s + Number(x.kg), 0)]));
  await yarn.import({ asOf: '2026-12-01', lots: [lot('A', 100), lot('B', 50)] }, req); await yarn.import({ asOf: '2026-12-20', lots: [lot('A', 70), lot('C', 30), lot('D', 40)], file: 'stock.xlsx' }, req); assert.deepEqual(await kg(), { A: 70, B: 0, C: 30, D: 40 });
  const c = await db.yarnLot.findFirst({ where: { yarnDesc: `H ${tag}`, lotNo: 'C' } }); await yarn.countLot(c.id, { kg: 25, reason: 'Counted' }, req);
  const first = await db.importRun.findFirst({ where: { kind: 'YARN' }, orderBy: { at: 'asc' } }); await rejects(h.back(first.id, { reason: 'x' }, req), /newer import/); await rejects(back('YARN', { user: { ...admin, roles: ['YARN_STORE'] } }), /not allowed/); await rejects(h.back(first.id, { reason: ' ' }, req), /reason/);
  const r = await back('YARN'); assert.deepEqual(await kg(), { A: 100, B: 50, C: 25 }); assert.deepEqual(r.kept, ['C']);
  const s = await h.show('yarn-store', req), i = s.imports[0]; assert.deepEqual([i.file, i.takenBackBy, i.reason, i.kept, i.can, s.imports[1].can], ['stock.xlsx', 'History', 'Wrong file', ['C'], false, true]); assert.ok(s.changes.some((x) => x.action === 'YARN_STOCK_COUNT' && x.after.reason === 'Counted'));
  assert.deepEqual((await back('YARN')).kept, []); assert.deepEqual(await kg(), { C: 25 });
});

test('knitting: new lines and their place on the machine go, a line with production stays', opt, async () => {
  const knit = new KnittingController(db), M = `H-${tag}`, line = (colour: string, pos: string, order = 100) => ({ mc: M, buyer: 'B', job: `J${tag}`, fabric: 'S/J', colour, order, prod: 0, pos }), all = async () => (await db.knitLine.findMany({ where: { jobCode: `J${tag}` }, include: { queue: true }, orderBy: { colour: 'asc' } })).map((l) => [l.colour, Number(l.orderKg), l.queue?.position]);
  await knit.import({ machines: [{ id: M, dia: '30', capKgDay: 100 }], program: [line('A', 'RUN'), line('B', '2')] }, req); await knit.import({ program: [line('B', 'RUN', 500), line('C', '2'), line('D', '3')] }, req);
  const c = await db.knitLine.findFirst({ where: { jobCode: `J${tag}`, colour: 'C' } }); await db.knitProduction.create({ data: { knitLineId: c.id, date: new Date(), knittedKg: 5, createdById: admin.id } });
  const r = await back('KNIT_PROGRAM'); assert.deepEqual(r.kept, [`J${tag}`]); assert.deepEqual((await all()).map((x) => x.slice(0, 2)), [['A', 100], ['B', 100], ['C', 100]]); assert.equal((await all())[0][2], 0);
});

test('machines: the quantity of before is back', opt, async () => {
  const m = new MaintenanceController(db), file = (total: number) => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([[`Date ${today.split('-').reverse().join('.')}`], ['Machine Name', 'Factory Total', 'Breakdown', 'Rent'], [`Hist ${tag}`, total, 1, 0]]), 'S'); return { buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }), originalname: `${total}.xlsx` }; }, total = async () => (await db.maintenanceMachine.findFirst({ where: { machineType: { startsWith: `Hist ${tag}` } } }))?.totalQty;
  await m.import(req, file(10), { factory: 'NFL', save: 'yes' }); await m.import(req, file(99), { factory: 'NFL', save: 'yes' }); assert.equal(await total(), 99); await back('MACHINES'); assert.equal(await total(), 10); await back('MACHINES'); assert.equal(await total(), undefined);
});

test('dyeing: the entries that the report had counted are entries again', opt, async () => {
  await db.dyeingStateSlice.deleteMany(); await db.dyeingLine.deleteMany(); const desk = new DyeingDeskController(db), L = (j: string, more = {}) => ({ b: 'B', j, m: '2026-12', c: 'Red', rt: 100, ...more }), slice = async (k: string) => (await db.dyeingStateSlice.findUnique({ where: { slice: k } }))?.data;
  await desk.importReport(req, { date: '2026-12-10', file: 'one.xlsx', lines: [L('1'), L('2')] }); const l = await db.dyeingLine.findFirst({ where: { jobNo: '1' } });
  await db.dyeingStateSlice.create({ data: { slice: 'ent', data: { [l.id]: [{ id: 'e1', t: 'dye', d: '2026-12-15', q: 60 }] } } });
  await desk.importReport(req, { date: '2026-12-20', file: 'two.xlsx', lines: [L('1', { rt: 555 }), L('2'), L('3'), L('4')] }); assert.deepEqual(await slice('ent'), {});
  const four = await db.dyeingLine.findFirst({ where: { jobNo: '4' } }); await db.dyeingStateSlice.update({ where: { slice: 'ent' }, data: { data: { [four.id]: [{ id: 'e2', t: 'dye', d: '2026-12-21', q: 5 }] } } });
  const r = await back('DYEING'); assert.deepEqual(r.kept, ['4']); assert.deepEqual((await db.dyeingLine.findMany({ orderBy: { jobNo: 'asc' } })).map((x) => [x.jobNo, x.data.rt]), [['1', 100], ['2', 100], ['4', 100]]);
  assert.deepEqual(await slice('ent'), { [l.id]: [{ id: 'e1', t: 'dye', d: '2026-12-15', q: 60 }], [four.id]: [{ id: 'e2', t: 'dye', d: '2026-12-21', q: 5 }] }); assert.deepEqual([(await slice('rep')).date, await slice('rev')], ['2026-12-10', {}]);
});

test('factory report: its jobs go, the figures of the report before are back, a job that was worked on is named', opt, async () => {
  await db.factoryFile.deleteMany(); const job = (key: string, qty: number) => ({ key, buyer: 'Hist Shop', style: `S-${key}`, item: 'T Shirt', qty, factory: 'NFL', merch: 'Hist Merch', printEmb: 'None', cutEnd: '2026-12-05', sewStart: '2026-12-08', sewEnd: '2026-12-15', exFactory: '2027-01-20' });
  const give = (name: string, rows: any[], reportDate: string) => db.$transaction(async (tx) => { await track(tx, admin, 'FACTORY', name, 'TNA'); const d = { reportDate, fileName: name, rows: rows.length, data: toJson(rows), uploadedAt: new Date() }; await tx.factoryFile.upsert({ where: { kind_part: { kind: 'TNA', part: '' } }, update: d, create: { kind: 'TNA', part: '', ...d } }); });
  await give('one.xlsx', [job('77001', 1000)], '2026-12-20'); await applyFiles(db, admin, today, true); await give('two.xlsx', [job('77001', 5), job('77002', 200), job('77003', 300)], '2026-12-21'); await applyFiles(db, admin, today, false); assert.equal(await db.order.count(), 3);
  const s = await db.style.findFirst({ where: { order: { jobNo: '77003' } } }); await db.productionEntry.create({ data: { entryDate: new Date(), process: 'CUT', styleId: s.id, color: 'Red', qty: 5, createdById: admin.id } });
  const r = await back('FACTORY'); assert.deepEqual(r.kept, ['77003']); assert.deepEqual((await db.order.findMany({ orderBy: { jobNo: 'asc' } })).map((o) => [o.jobNo, o.totalQty]), [['77001', 1000], ['77003', 300]]);
  assert.equal((await h.show('data-import', req)).imports[0].kept[0], '77003'); assert.equal((await new FactoryFilesController(db).list(req)).kinds.find((k) => k.kind === 'TNA').file, 'one.xlsx');
});

test('prices are shown to the management only, HR to HR', opt, async () => {
  const o = await db.order.findFirst(); await db.auditLog.create({ data: { userId: admin.id, action: 'ORDER_TEST', entityType: 'ORDER', entityId: o.id, before: { unitPrice: 2, qty: 1 }, after: { unitPrice: 3, qty: 2, reason: 'Typing mistake' } } });
  const row = async (roles: string[]) => (await h.show('merchandising', { user: { ...admin, roles } })).changes.find((x) => x.action === 'ORDER_TEST'); assert.deepEqual((await row(['CUTTING'])).after, { qty: 2, reason: 'Typing mistake' }); assert.equal((await row(['ADMIN'])).after.unitPrice, 3); assert.equal((await row(['ADMIN'])).jobNo, o.jobNo);
  await rejects(h.show('hr-compliance', { user: { ...admin, roles: ['CUTTING'] } }), /not allowed/); await rejects(h.show('constructor', req), /no history/);
});
