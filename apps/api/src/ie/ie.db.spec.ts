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
import { bulletinBook, cmChartBook, smvBankBook } from './bulletin.sample';
import { importLibrary } from './library';
import { commitReportBatch, stageWorkbook } from '../imports';
import { SmvBankController } from './smv-bank.controller';
import { IePlanController } from './plan.controller';
import { IeCmController } from './cm.controller';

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

test('the SMV data bank keeps one row per code and counts the bulletins that use it', { skip }, async () => {
  const bank = new SmvBankController(db), n = 100 + (Date.now() % 800), code = (k) => `${n}.${k}`, mineOf = async () => (await bank.list()).filter((r) => r.code.replace('H', '').startsWith(`${n}.`));
  const file = (rows, hand) => ({ originalname: 'bank.xlsx', buffer: smvBankBook(rows, hand) });
  await refused(bank.excel(file([[code(1), 'Join', 'O/L', 0.3]]), undefined, as('SEWING')), /not allowed/);
  assert.deepEqual((({ added, changed, saved }) => [added, changed, saved])(await bank.excel(file([[code(1), 'Join', 'O/L', 0.3], [code(10), 'Tape', 'SND', 0.4]], [[code(1), 'Cut', 0.2]]), '1', as('IE'))), [3, 0, 0]);
  await bank.excel(file([[code(1), 'Join', 'O/L', 0.3], [code(10), 'Tape', 'SND', 0.4]], [[code(1), 'Cut', 0.2]]), undefined, as('IE'));
  const next = await bank.excel(file([[code(1), 'Join', 'O/L', 0.35], [code(10), 'Tape', 'SND', 0.4]]), undefined, as('IE')); assert.deepEqual([next.added, next.changed, next.changes[0].from, next.changes[0].to], [0, 1, 0.3, 0.35]);
  await refused(bank.save({ part: 'SEWING', code: code(10), operation: 'Other', smv: 1 }, as('IE')), /is Tape/);
  await bulletins.save(style.id, bulletin({ smv: 0.5, operations: [{ operation: 'Join', machineType: 'O/L', smv: 0.5, manpower: 1, code: code(1) }] }), as('IE'));
  const rows = await mineOf(); assert.deepEqual(rows.map((r) => [r.code, r.smv, r.used, r.average]), [[code(1), 0.35, 1, 0.5], [code(10), 0.4, 0, null], [`H${code(1)}`, 0.2, 0, null]]);
  await bank.remove(rows[1].id, as('IE')); assert.equal((await mineOf()).length, 2); await bank.save({ part: 'SEWING', code: code(10), operation: 'Tape again', smv: 0.6 }, as('IE')); assert.equal((await mineOf()).length, 3);
  await db.ieOperation.deleteMany({ where: { id: { in: (await mineOf()).map((r) => r.id) } } });
});

test('the library offers every bulletin, also of a job that is not in the ERP', { skip }, async () => {
  const mine = async () => (await bulletins.library()).filter((d) => d.jobNo.endsWith(tag)).map((d) => [d.jobNo, d.itemGroup, d.subItem, d.processes]).sort();
  const work = { smv: 0.5, operations: [{ operation: 'Join', machineType: 'O/L', smv: 0.5, manpower: 1 }], garment: 'SS V Nk Tee' };
  await bulletins.save(style.id, bulletin(work), as('IE')); assert.deepEqual(await mine(), [[`I${tag}`, 'T-shirt', 'SS V-neck', 1]]);
  await db.ieBulletinDoc.deleteMany({ where: { jobNo: `I${tag}` } }); assert.equal((await mine()).length, 1, 'an older release comes in by itself');
  const own = { ...bulletin(work), jobNo: `X${tag}`, styleNo: 'P1', buyer: 'Buyer', itemGroup: 'Polo', subItem: 'Own name' };
  await refused(bulletins.saveLibrary(own, as('SEWING')), /not allowed/); const { id } = await bulletins.saveLibrary(own, as('IE')); await refused(bulletins.saveLibrary(own, as('IE')), /already has a bulletin/);
  await bulletins.saveLibrary({ ...own, id, styleNo: 'P2' }, as('IE')); assert.deepEqual((await mine())[1], [`X${tag}`, 'Polo', 'Own name', 1]); assert.equal((await bulletins.libraryOne(id)).styleNo, 'P2');
  assert.equal(await db.order.count({ where: { jobNo: `X${tag}` } }), 0); assert.equal((await bulletins.saveLibrary({ ...own, jobNo: `I${tag}`, styleNo: style.styleNo }, as('IE'))).status, 'RELEASED', 'a job of the ERP gets it itself');
  await bulletins.removeLibrary(id, as('IE')); assert.equal((await mine()).length, 1); await db.ieBulletinDoc.deleteMany({ where: { jobNo: { endsWith: tag } } });
});

test('a model bulletin goes to the library as a standard and touches no job', { skip }, async () => {
  const file = bulletinBook([{ name: 'IE BULETIN', job: `I${tag}`, style: `M${tag}`, garment: 7, processes: [['Join', 0.4, 'O/L', 2, '1.1']], manual: [] }]), before = await db.style.findUnique({ where: { id: style.id } });
  const { batchId } = await stageWorkbook(db, file, `Job & Style #  & M${tag} NAME SS POLO Rib Collar - 7 Men.xls`, 'IE_BULLETIN'); await commitReportBatch(db, batchId, user.id); assert.equal(await importLibrary(db, batchId, as('IE').user), 1);
  const [d] = (await bulletins.library()).filter((x) => x.styleNo === `M${tag}`); assert.deepEqual([d.standard, d.variant, d.itemGroup, d.subItem, d.wear], ['7', 'Standard 7 men', 'Polo', 'SS rib collar', 'ADULT']);
  assert.deepEqual((await db.style.findUnique({ where: { id: style.id } })).sourceMetadata, before.sourceMetadata);
  await db.ieBulletinDoc.deleteMany({ where: { sourceBatchId: batchId } }); await db.importBatch.delete({ where: { id: batchId } });
});

test('the plan spreads a job over the days of its line, and a repeat lot takes the bulletin of the first', { skip }, async () => {
  const jobNo = `9${String(Date.now()).slice(-6)}`, at = { startDate: '2035-02-05', finishDate: '2035-02-07', factoryCode: factory.code, lineCode: line.name, dailyTarget: 400, workingHours: 8 }; // 5 February 2035 is a Monday
  const make = (no, meta) => db.order.create({ data: { jobNo: no, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `P${tag}`, quantity: 1000, sourceMetadata: meta } } }, include: { styles: true } });
  const one = await make(jobNo, { ganttPlan: at }), two = await make(`${jobNo} 2nd`, { ganttPlan: { ...at, startDate: '2035-02-10', finishDate: '2035-02-13', dailyTarget: 500 } });
  await bulletins.save(one.styles[0].id, bulletin({ smv: 0.9, machineQty: 3, machines: [{ machineType: 'O/L', qty: 2 }, { machineType: 'SND', qty: 1 }], operations: [{ operation: 'Join', machineType: 'O/L', smv: 0.5, manpower: 2 }, { operation: 'Tape', machineType: 'SND', smv: 0.4, manpower: 1 }] }), as('IE'));
  await db.style.update({ where: { id: one.styles[0].id }, data: { sourceMetadata: { ...(await db.style.findUnique({ where: { id: one.styles[0].id } })).sourceMetadata, ganttPlan: at } } });
  const { jobs, to } = await new IePlanController(db).plan('2035-02-05', '14'), of = (id) => jobs.find((j) => j.styleId === id), a = of(one.styles[0].id), b = of(two.styles[0].id); assert.equal(to, '2035-02-18');
  assert.deepEqual([a.days, a.lines[0].line, a.machines.map((m) => [m.name, m.qty]), a.operations.map((o) => o.name), a.released, a.changeover], [[['2035-02-05', 400], ['2035-02-06', 400], ['2035-02-07', 200]], line.name, [['Overlock', 2], ['Single needle', 1]], ['Overlock', 'Single needle'], true, 60]);
  assert.deepEqual([b.days, b.operationsOf, b.operations.length, b.released, b.smv], [[['2035-02-10', 500], ['2035-02-12', 500], ['2035-02-13', 0]], jobNo, 2, false, 0.9], 'Sunday is off');
  for (const o of [one, two]) await db.order.delete({ where: { id: o.id } }); await db.ieBulletinDoc.deleteMany({ where: { jobNo } });
});

test('the CM chart prices the SMV of the bulletin, for those who may see prices', { skip }, async () => {
  const cm = new IeCmController(db), before = await db.costRateSet.findMany(), file = (rows) => ({ originalname: 'cm.xlsx', buffer: cmChartBook(rows) }), mineOf = async (...roles) => (await cm.compare(as(...roles), '400')).jobs.find((j) => j.styleId === one.styles[0].id);
  const one = await db.order.create({ data: { jobNo: `C${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 12000, styles: { create: { styleNo: `C${tag}`, itemDescription: 'SS V Nk Tee', quantity: 12000 } } }, include: { styles: true } }), id = one.styles[0].id;
  try {
    await refused(cm.excel(file([['SS T-shirt', 10, 4, 3, 5, 4]]), undefined, as('SEWING')), /not allowed/); await refused(cm.show(as('SEWING')), /not allowed/);
    assert.deepEqual((({ rows, saved, extras, bulkFrom }) => [rows, saved, extras, bulkFrom])(await cm.excel(file([['SS T-shirt', 10, 4, 3, 5, 4], ['SS Polo', 9, 8, 7, 9, 8]]), '1', as('IE'))), [2, 0, 3, 12000]);
    await cm.excel(file([['SS T-shirt', 10, 4, 3, 5, 4], ['SS Polo', 9, 8, 7, 9, 8]]), undefined, as('IE'));
    await bulletins.save(id, bulletin({ smv: 8, garment: 'SS V Nk Tee' }), as('IE')); await db.costSheet.create({ data: { entityType: 'STYLE', entityId: id, data: { cm: '2.4' } } });
    const a = await mineOf('IE'); assert.deepEqual([a.chart.garment, a.chart.bulk, a.chart.cm, a.costCm, a.paidSmv, a.used], ['SS T-shirt', true, 3.2, 2.4, 6, null]);
    const hidden = await mineOf('SEWING'); assert.deepEqual([hidden.smv, hidden.chart, hidden.costCm], [8, null, null]);
    await refused(cm.choose(id, { garment: 'Hat' }, as('IE')), /not in the CM chart/); await cm.choose(id, { wear: 'CHILD', extras: [{ name: 'LS', cm: 0.4 }] }, as('IE')); const b = await mineOf('MERCH_BULK'); assert.deepEqual([b.chart.cm, b.chart.chosen, b.paidSmv], [2.8, true, 6.67]);
    await cm.choose(id, {}, as('IE')); assert.equal((await mineOf('IE')).chart.chosen, false);
  } finally { await db.costSheet.deleteMany({ where: { entityId: id } }); await db.ieBulletinDoc.deleteMany({ where: { jobNo: `C${tag}` } }); await db.order.delete({ where: { id: one.id } }); await db.costRateSet.deleteMany({ where: { id: { startsWith: 'CM_CH' } } }); if (before.length) await db.costRateSet.createMany({ data: before.filter((r) => r.id.startsWith('CM_CH')) }); }
});
test('the minutes of the line stand beside the SMV of the bulletin', { skip }, async () => {
  const { days } = floor, own = (await days.call(floor, d1, d1)).out.filter((s) => s.styleId === style.id && s.available), cm = new IeCmController(db);
  const minutes = own.reduce((a, s) => a + s.available, 0) / own.reduce((a, s) => a + s.output, 0); assert.ok(minutes > 0);
  cm.span = () => [d1, d1]; const j = (await cm.compare(as('IE'))).jobs.find((x) => x.styleId === style.id); assert.equal(j.used, minutes); assert.equal(Math.round(j.actualSmv * 1e6), Math.round((minutes * j.planned / 100) * 1e6));
});
