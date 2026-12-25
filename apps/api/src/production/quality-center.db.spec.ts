// @ts-nocheck -- DB integration test
/** Quality of every section on PostgreSQL. Run: QC_DB_TEST=1 DATABASE_URL=... npm run test:quality:db */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { QualityCenterController } from './quality-center.controller';
import { QualityController } from './quality.controller';
import { JobHistoryController } from '../management/job-history.controller';

const skip = !process.env.QC_DB_TEST, tag = Date.now().toString(36).toUpperCase(), today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), jobNo = String(Date.now()).slice(-8);
let db, api, line, user, other, buyer, factory, l1, order, style, dye;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), check = (stage, more = {}) => ({ date: today, stage, styleId: style.id, color: 'black', checkedQty: 100, defectiveQty: 2, defects: [{ name: 'Hole', qty: 3 }], ...more });

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new QualityCenterController(db); line = new QualityController(db);
  user = await db.user.create({ data: { email: `qc.${tag}@test`, name: 'Tester', passwordHash: 'x' } }); other = await db.user.create({ data: { email: `qc2.${tag}@test`, name: 'Other', passwordHash: 'x' } }); buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'Floor 1', lines: { create: [{ code: `Q1${tag}`, name: 'Q1' }] } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  l1 = factory.sections[0].floors[0].lines[0];
  order = await db.order.create({ data: { jobNo, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: 'S1', quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 1000 }] } } } }, include: { styles: true } });
  style = order.styles[0]; dye = await db.dyeingLine.create({ data: { source: tag, sourceRow: 1, month: '12', buyer: buyer.name, jobNo, colour: 'Black', data: { j: jobNo, c: 'Black' } } });
});
after(async () => {
  if (skip) return;
  const s = await db.dyeingStateSlice.findUnique({ where: { slice: 'fqc' } }); if (s) { const d = { ...s.data }; delete d[`${jobNo}|Black`]; await db.dyeingStateSlice.update({ where: { slice: 'fqc' }, data: { data: d } }); }
  await db.dyeingChange.deleteMany({ where: { actorId: user.id } }); await db.dyeingLine.delete({ where: { id: dye.id } });
  await db.sectionCheck.deleteMany({ where: { styleId: style.id } }); await db.qualityCheck.deleteMany({ where: { styleId: style.id } }); await db.needleLog.deleteMany({ where: { lineId: l1.id } }); await db.auditLog.deleteMany({ where: { userId: { in: [user.id, other.id] } } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } });
  const fl = factory.sections[0].floors[0]; await db.line.deleteMany({ where: { floorId: fl.id } }); await db.floor.delete({ where: { id: fl.id } }); await db.section.delete({ where: { id: factory.sections[0].id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.deleteMany({ where: { id: { in: [user.id, other.id] } } }); await db.$disconnect();
});

test('each section enters its own checks only', { skip }, async () => {
  const r = await api.add(check('CUT_PANEL', { place: 'T3' }), as('CUTTING_QC')); assert.deepEqual([r.color, r.place, r.totalDefects, r.result], ['Black', 'T3', 3, null]);
  await assert.rejects(api.add(check('PRINT'), as('CUTTING_QC')), /not allowed/);
  await assert.rejects(api.add(check('LINE_AUDIT'), as('SEWING_QC')), /sewing line/);
  await assert.rejects(api.add(check('CUT_PANEL', { color: 'Red' }), as('CUTTING_QC')), /Red is not in job/);
  await assert.rejects(api.add(check('CUT_PANEL', { date: '2099-01-01' }), as('CUTTING_QC')), /future/);
  const audit = await api.add(check('LINE_AUDIT', { lineId: l1.id, checkedQty: 80, defectiveQty: 5, defects: [{ name: 'Open seam', qty: 5 }], hour: 1 }), as('SEWING_QC')); assert.equal(audit.result, 'FAIL');
  await line.addCheck({ date: today, checkType: 'END_LINE', styleId: style.id, lineId: l1.id, hour: 1, checkedQty: 200, defectiveQty: 4, defects: [{ name: 'Skip stitch', qty: 6 }] }, as('SEWING_QC'));
  await assert.rejects(line.addCheck({ date: today, checkType: 'AUDIT', styleId: style.id, checkedQty: 80, defectiveQty: 0, defects: [] }, as('SEWING_QC')), /not allowed/);
});
test('the final fabric inspection reaches the dyeing desk', { skip }, async () => {
  const f = await api.add(check('FABRIC', { checkedQty: 120.5, defectiveQty: 3.5, points: 14, lotQty: 6, result: 'PASS', final: true }), as('FABRIC_FINISHING')); assert.equal(f.warning, null);
  const s = await db.dyeingStateSlice.findUnique({ where: { slice: 'fqc' } }); assert.deepEqual([s.data[`${jobNo}|Black`].res, s.data[`${jobNo}|Black`].rl], ['Pass', 6]);
  assert.deepEqual((await api.job(style.id)).fabric.map((x) => [x.color, x.inspection]), [['Black', 'Pass']]);
});
test('with two batches the inspection names one', { skip }, async () => {
  const at = async () => (await db.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }))?.data || {}, put = (data) => db.dyeingStateSlice.upsert({ where: { slice: 'ent' }, create: { slice: 'ent', data, version: 1 }, update: { data } }), was = await at();
  await put({ ...was, [dye.id]: ['Q-1', 'Q-2'].map((b) => ({ t: 'dye', d: today, q: 100, b })) });
  try {
    assert.deepEqual(await api.batches(style.id, 'Black'), [{ batch: 'Q-1', kg: 100 }, { batch: 'Q-2', kg: 100 }]);
    const c = (x) => api.add(check('FABRIC', { checkedQty: 50, defectiveQty: 1, points: 9, result: 'PASS', final: true, ...x }), as('FABRIC_FINISHING'));
    await assert.rejects(c({}), /Choose the batch: Q-1, Q-2/); await assert.rejects(c({ batch: 'Q-9' }), /not dyed/); const saved = await c({ batch: 'Q-2' });
    const s = (await db.dyeingStateSlice.findUnique({ where: { slice: 'fqc' } })).data; assert.deepEqual([s[`${jobNo}|Black|Q-2`].res, s[`${jobNo}|Black|Q-1`]], ['Pass', undefined]);
    assert.deepEqual((await api.job(style.id)).fabric.map((x) => x.color), ['Black', 'Black · Q-2']);
    await db.sectionCheck.delete({ where: { id: saved.id } }); const f = { ...s }; delete f[`${jobNo}|Black|Q-2`]; await db.dyeingStateSlice.update({ where: { slice: 'fqc' }, data: { data: f } });
  } finally { await put(was); }
});
test('the centre adds everything up per day, with floor and hours', { skip }, async () => {
  const d = await api.center(today, today), own = d.rows.filter((r) => r.styleId === style.id), end = own.find((r) => r.kind === 'END_LINE');
  assert.deepEqual(own.map((r) => r.kind).sort(), ['CUT_PANEL', 'END_LINE', 'FABRIC', 'LINE_AUDIT']); assert.deepEqual([end.jobNo, end.lineName, end.floor, end.hours], [jobNo, 'Q1', `${factory.code} · Floor 1`, { 1: [200, 6] }]);
  assert.equal((await api.job(style.id)).rows.length, 4);
});
test('Job 360 shows the history of the job', { skip }, async () => {
  const at = new Date(`${today}T00:00:00.000Z`), by = { createdById: user.id }, planning = { cuttingStart: '2026-01-01', cuttingEnd: '2026-01-05', sewingEnd: '2099-01-01' };
  await db.style.update({ where: { id: style.id }, data: { sourceMetadata: { planning } } });
  await db.productionEntry.createMany({ data: [{ entryDate: at, process: 'CUT', styleId: style.id, color: 'Black', qty: 400, ...by }, { entryDate: at, process: 'SEW', styleId: style.id, color: 'Black', qty: 100, rejectQty: 2, lineId: l1.id, lineName: 'Q1', hour: 1, ...by }] });
  const h = await new JobHistoryController(db).history(jobNo), s = h.styles[0];
  assert.deepEqual(s.days, [{ date: today, reject: 2, CUT: 400, SEW: 100 }]);
  const cut = s.ta.find((r) => r.key === 'cutting'); assert.deepEqual([cut.actualStart, cut.done, cut.late > 300], [today, false, true]);
  assert.deepEqual(h.sewing.days.map((d) => [d.line, d.output]), [['Q1', 100]]); assert.deepEqual(h.fabric.colours.map((c) => [c.color, c.inspection.result]), [['Black', 'Pass']]);
  await db.productionEntry.deleteMany({ where: { styleId: style.id } });
  await assert.rejects(new JobHistoryController(db).history('no-such-job'), /not found/);
});
test('needles, own entries, and who may cancel', { skip }, async () => {
  await assert.rejects(api.needle({ date: today, lineId: l1.id, changed: 1, broken: 0, missing: 1 }, as('SEWING_QC')), /missing piece/);
  await api.needle({ date: today, lineId: l1.id, machines: 30, changed: 2, broken: 1, missing: 0 }, as('SEWING_QC'));
  const mine = await api.mine(as('SEWING_QC'), today); assert.deepEqual(mine.map((m) => m.table).sort(), ['line', 'needle', 'section', 'section', 'section']);
  const cut = mine.find((m) => m.kind === 'CUT_PANEL');
  await assert.rejects(api.void('section', cut.id, { reason: 'x' }, { user: { id: other.id, name: 'Other', roles: ['CUTTING_QC'] } }), /Only Quality/);
  await api.void('section', cut.id, { reason: 'Wrong job' }, as('CUTTING_QC')); await assert.rejects(api.void('section', cut.id, { reason: 'x' }, as('QUALITY')), /already cancelled/);
  assert.equal((await api.center(today, today)).rows.some((r) => r.styleId === style.id && r.kind === 'CUT_PANEL'), false);
});
test('the forms follow the role', { skip }, async () => {
  const f = await api.forms(as('CUTTING_QC')); assert.deepEqual(f.stages.filter((s) => s.can).map((s) => s.id), ['CUT_PANEL', 'CUT_FEEDBACK']); assert.deepEqual([f.can.final, f.can.knit], [false, false]);
});
