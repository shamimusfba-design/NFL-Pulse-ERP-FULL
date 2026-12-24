// @ts-nocheck -- DB integration test
/** IE floor on PostgreSQL. Run: IE_DB_TEST=1 DATABASE_URL=... npx tsx --test src/ie/ie.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { IeBulletinController } from './bulletin.controller';
import { IeExcelController } from './excel.controller';
import { IeFloorController } from './floor.controller';
import { IeRegistersController } from './registers.controller';

const RUN = !!process.env.IE_DB_TEST, skip = !RUN, tag = Date.now().toString(36).toUpperCase();
const d1 = '2025-03-03', d2 = '2025-03-04';
let db, floor, bulletins, registers, excel, user, buyer, factory, style, line, key;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const bulletin = (more = {}) => ({ smv: 5, operator: 30, helper: 8, finishingManpower: 2, efficiency: 50, hours: 8, machineQty: 28, machines: [], operations: [], release: true, ...more });
const sew = (hour, qty, date = d1) => db.productionEntry.create({ data: { entryDate: new Date(date), process: 'SEW', styleId: style.id, color: 'Black', qty, lineId: line.id, lineName: line.name, hour, createdById: user.id } });
const mine = (r) => r.days.filter((d) => d.key === key);

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); floor = new IeFloorController(db); bulletins = new IeBulletinController(db); registers = new IeRegistersController(db); excel = new IeExcelController(db);
  user = await db.user.create({ data: { email: `ie.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `I${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test factory', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'F1', lines: { create: { code: `L${tag}`, name: `L${tag}` } } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  line = factory.sections[0].floors[0].lines[0]; key = `${factory.code}|${line.name}`;
  const order = await db.order.create({ data: { jobNo: `I${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 5000, styles: { create: { styleNo: `S${tag}`, quantity: 5000 } } }, include: { styles: true } });
  style = order.styles[0];
});
after(async () => {
  if (!RUN) return;
  const at = { factoryCode: factory.code };
  await db.productionEntry.deleteMany({ where: { styleId: style.id } });
  for (const t of ['ieTargetEntry', 'ieActualAssignment', 'ieNptRecord', 'ieQcoRecord']) await db[t].deleteMany({ where: at });
  await db.ieNptRecord.deleteMany({ where: { sourceFileName: `${tag}.xlsx` } }); await db.kaizenEntry.deleteMany({ where: { title: tag } }); await db.ieSkillMatrix.deleteMany({ where: { employeeName: tag } });
  await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: style.orderId } }); await db.buyer.delete({ where: { id: buyer.id } });
  await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('a bulletin is released, and a change becomes the next revision', { skip }, async () => {
  await refused(bulletins.save(style.id, bulletin(), as('SEWING')), /not allowed/);
  await refused(bulletins.save(style.id, bulletin({ operations: [{ operation: 'Shoulder', smv: 1, manpower: 2 }] }), as('IE')), /add up to 1 minutes/);
  assert.equal((await bulletins.save(style.id, bulletin({ release: false }), as('IE'))).status, 'DRAFT');
  assert.deepEqual(await bulletins.save(style.id, bulletin(), as('IE')), { ok: true, revision: 1, status: 'RELEASED', dailyTarget: 1920, perHour: 240 });
  await refused(bulletins.save(style.id, bulletin({ release: false }), as('IE')), /new revision/);
  assert.equal((await bulletins.save(style.id, bulletin(), as('IE'))).revision, 2);
  const row = (await bulletins.list()).find((b) => b.styleId === style.id);
  assert.deepEqual([row.status, row.revision, row.smv, row.manpower], ['RELEASED', 2, 5, 40]);
});

test('people, target and hourly output give the efficiency of the line', { skip }, async () => {
  const job = { styleId: style.id, smv: 5, efficiency: 50, hours: 8 };
  await refused(floor.saveDay({ date: d1, line: key, operators: 30, helpers: 8, finishing: 2, jobs: [job] }, as('SEWING')), /target is not allowed/i);
  await floor.saveDay({ date: d1, line: key, operators: 30, helpers: 8, finishing: 2, jobs: [job] }, as('IE'));
  for (let h = 1; h <= 8; h++) await sew(h, 240);
  const [s, ...more] = mine(await floor.floor(d1, d1));
  assert.deepEqual([more.length, s.output, s.earned, s.available, s.target, s.due, s.people], [0, 1920, 9600, 19200, 1920, 1920, 40]);
  await bulletins.save(style.id, bulletin({ smv: 6 }), as('IE')); // the day keeps the SMV it was planned with
  assert.equal(mine(await floor.floor(d1, d1))[0].earned, 9600);
  await floor.saveDay({ date: d1, line: key, operators: 40, helpers: 8, finishing: 2 }, as('SEWING')); // people only: the job stays
  assert.deepEqual([mine(await floor.floor(d1, d1))[0].available, mine(await floor.floor(d1, d1))[0].target], [50 * 480, 1920]);
});

test('yesterday is copied once, and a job taken off the plan is cancelled', { skip }, async () => {
  assert.equal((await floor.copy({ from: d1, to: d2, lines: [key] }, as('IE'))).copied, 1);
  assert.equal((await floor.copy({ from: d1, to: d2, lines: [key] }, as('IE'))).copied, 0);
  assert.equal(mine(await floor.floor(d2, d2))[0].target, 1920);
  await floor.saveDay({ date: d2, line: key, operators: 10, helpers: 0, finishing: 0, jobs: [] }, as('IE'));
  assert.equal(mine(await floor.floor(d2, d2)).length, 0);
  assert.equal(await db.ieTargetEntry.count({ where: { factoryCode: factory.code, status: 'CANCELLED' } }), 1);
});

test('a stoppage counts minutes times people, and a wrong one leaves the figures', { skip }, async () => {
  const s = await floor.addStop({ date: d1, line: key, type: 'Machine breakdown', minutes: 15, people: 40 }, as('SEWING'));
  const row = (await floor.floor(d1, d1)).stops.find((x) => x.id === s.id);
  assert.deepEqual([row.lost, row.styleId], [600, style.id]);
  await floor.void('stops', s.id, { reason: 'Wrong line' }, as('IE'));
  await refused(floor.void('stops', s.id, { reason: 'Again' }, as('IE')), /not open/);
  assert.ok((await floor.floor(d1, d1)).stops.find((x) => x.id === s.id).voidedAt);
});

test('a changeover over the standard needs a reason', { skip }, async () => {
  const change = { date: d1, line: key, styleId: style.id, start: '08:00', firstGood: '09:30' };
  await refused(floor.addChange(change, as('IE')), /standard is 60 minutes/);
  const c = await floor.addChange({ ...change, reason: 'Folder missing' }, as('IE'));
  assert.deepEqual([c.standardMinutes, c.actualMinutes, c.lossMinutes], [60, 90, 30]);
  await refused(floor.addChange({ ...change, reason: 'x' }, as('IE')), /already entered/);
});

test('settings: only the management changes who counts', { skip }, async () => {
  await refused(floor.saveSetting({ countHelpers: false }, as('IE')), /who counts/);
  await refused(floor.saveSetting({ changeover: [{ minSmv: 0, maxSmv: 8, standardMin: 60 }, { minSmv: 5, standardMin: 90 }] }, as('IE')), /overlap/);
});

test('the NPT workbook is read, and sending it again does not double it', { skip }, async () => {
  const wb = XLSX.utils.book_new(), known = (await db.line.findFirst({ where: { floor: { section: { factory: { code: 'NFL' }, code: { not: 'SEW-TNA' } } } } })).name;
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Date', 'Line', 'Type', '', '', '', 'Min', 'Tk'], ['03.03.25', known, 'Input shortage', '', '', '', 320, 100], ['total', '', '', '', '', '', 320]]), 'All NPT');
  const file = { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), originalname: `${tag}.xlsx` };
  assert.deepEqual((({ kind, rows, skipped, saved, from }) => [kind, rows, skipped, saved, from])(await excel.read(file, '1', as('IE'))), ['Stoppages', 1, 1, 0, d1]);
  await excel.read(file, undefined, as('IE')); await excel.read(file, undefined, as('IE'));
  assert.equal(await db.ieNptRecord.count({ where: { sourceFileName: file.originalname } }), 1);
  await refused(excel.read({ buffer: Buffer.from('a,b\n1,2'), originalname: 'x.csv' }, '1', as('IE')), /not a daily MIS/);
});

test('kaizen numbers do not repeat, and only IE decides', { skip }, async () => {
  const made = await Promise.all([1, 2, 3].map(() => registers.saveKaizen({ title: tag }, as('SEWING'))));
  assert.equal(new Set(made.map((k) => k.kaizenNo)).size, 3);
  await refused(registers.saveKaizen({ id: made[0].id, title: tag, status: 'IMPLEMENTED' }, as('SEWING')), /not allowed/);
  assert.ok((await registers.saveKaizen({ id: made[0].id, title: tag, status: 'IMPLEMENTED' }, as('IE'))).implementationDate);
  await registers.saveSkill({ employeeName: tag, operation: 'Neck join', skillLevel: 4 }, as('IE'));
  await refused(registers.saveSkill({ employeeName: tag, operation: 'neck join', skillLevel: 2 }, as('IE')), /already has/);
});

test('KPI months come from sums', { skip }, async () => {
  const k = await floor.kpi('2025'), eff = k.auto.find((x) => x.name === 'Factory Sewing Efficiency (%)' && x.month === 3);
  assert.equal(eff.value, 40); // 9,600 earned of 24,000 available
});
