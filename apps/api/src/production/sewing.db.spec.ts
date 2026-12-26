// @ts-nocheck -- DB integration test
/** Sewing board on PostgreSQL. Run: SEWING_DB_TEST=1 DATABASE_URL=... npm run test:sewing:db */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ProductionController } from './production.controller';
import { SewingController } from './sewing.controller';
import { ReportsController } from '../management/reports.controller';

const skip = !process.env.SEWING_DB_TEST, tag = Date.now().toString(36).toUpperCase(), today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
let db, api, entries, user, buyer, factory, floor, a, b, order, style;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), row = (process, qty, line, more = {}) => ({ process, date: today, styleId: style.id, color: 'black', qty, lineId: line?.id, ...more });

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new SewingController(db); entries = new ProductionController(db);
  user = await db.user.create({ data: { email: `sew.${tag}@test`, name: 'Tester', passwordHash: 'x' } }); buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'Floor 1', lines: { create: [{ code: `X1${tag}`, name: 'X1' }, { code: `X2${tag}`, name: 'X2' }] } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  [a, b] = factory.sections[0].floors[0].lines.sort((x, y) => x.name.localeCompare(y.name));
  const g = (o) => ({ ganttPlan: { factoryCode: factory.code, floorCode: 'F1', lineId: 'old-id', lineCode: 'X1', startDate: today, finishDate: today, dailyTarget: 400, ...o } });
  order = await db.order.create({ data: { jobNo: `W${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: 'S1', quantity: 1000, sourceMetadata: g({}), breakdowns: { create: [{ color: 'Black', size: 'S', qty: 1000 }] } } } }, include: { styles: true } });
  style = order.styles[0];
  await db.productionEntry.create({ data: { entryDate: new Date(today), process: 'CUT', styleId: style.id, color: 'Black', qty: 900, createdById: user.id } });
});
after(async () => {
  if (skip) return;
  await db.qualityCheck.deleteMany({ where: { styleId: style.id } }); await db.productionEntry.deleteMany({ where: { styleId: style.id, reversalOfId: { not: null } } }); await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } });
  const fl = factory.sections[0].floors[0]; await db.line.deleteMany({ where: { floorId: fl.id } }); await db.floor.delete({ where: { id: fl.id } }); await db.section.delete({ where: { id: factory.sections[0].id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('pieces on the line, the plan as target, rejects and the job of the plan', { skip }, async () => {
  await entries.create({ entries: [row('INPUT', 300, a)] }, as('CUTTING'));
  const res = await entries.create({ entries: [row('SEW', 40, a, { hour: 1 }), row('SEW', 50, a, { hour: 2, rejectQty: 5 })] }, as('SEWING')); assert.deepEqual(res.warnings, []);
  const d = await api.board(as('SEWING')), l = d.lines.find((x) => x.lineId === a.id), j = d.jobs.find((x) => x.styleId === style.id);
  assert.deepEqual([l.floor, l.target, l.targetFrom, l.jobs[0].colors], [`${factory.code} · Floor 1`, 400, 'PLAN', [{ color: 'Black', wip: 205 }]]);
  assert.equal(j.factory, factory.code);
  assert.deepEqual([j.lineId, j.lineName, j.input, j.sewn, j.wip, j.ready], [l.key, 'X1', 300, 90, 205, 600]); // the plan names an old line id
  assert.deepEqual(d.flow.filter((f) => f.styleId === style.id && f.process === 'SEW').map((f) => [f.key, f.qty, f.reject]), [[l.key, 90, 5]]);
  assert.deepEqual([d.canSew, d.canInput, (await api.board(as('CUTTING'))).canInput], [true, false, true]);
});
test('the production report names the factory of the line, else the one of the plan', { skip }, async () => {
  const { rows } = await new ReportsController(db).production(today, today), own = rows.filter((r) => r.buyer === buyer.name); // the cut has no line
  assert.deepEqual(own.map((r) => [r.factory, r.CUT, r.INPUT, r.SEW]), [[factory.code, 900, 300, 90]]);
});
test('output on a line that did not get the pieces is saved with a warning', { skip }, async () => {
  const res = await entries.create({ entries: [row('SEW', 30, b, { hour: 1 })] }, as('SEWING')); assert.match(res.warnings[0], /line X2 has output of 30 pcs more than its input/);
  const d = await api.job(style.id); assert.deepEqual(d.lines.map((l) => [l.line, l.input, l.sewn, l.reject]), [['X1', 300, 90, 5], ['X2', 0, 30, 0]]); assert.deepEqual([d.colors[0].orderQty, d.days.length], [1000, 1]);
});
test('checks of the line without audits and cancelled ones', { skip }, async () => {
  const c = (o) => ({ checkDate: new Date(today), checkType: 'END_LINE', styleId: style.id, lineId: a.id, checkedQty: 100, defectiveQty: 2, totalDefects: 3, defects: [], createdById: user.id, ...o });
  await db.qualityCheck.createMany({ data: [c({}), c({ checkType: 'AUDIT' }), c({ voidedAt: new Date() })] });
  assert.deepEqual((await api.board(as('SEWING'))).checks.filter((x) => x.styleId === style.id).map((x) => [x.checked, x.defects]), [[100, 3]]);
});
