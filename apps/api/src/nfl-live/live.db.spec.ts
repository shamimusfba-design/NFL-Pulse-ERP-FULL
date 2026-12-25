// @ts-nocheck -- DB integration test
/** The feed of NFL Live on PostgreSQL, with made-up records. Run: LIVE_DB_TEST=1 DATABASE_URL=... npm run test:nfl-live:db */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { LiveSync } from './live.sync';
import { NflLiveController } from './live.controller';
import { ProductionController } from '../production/production.controller';
import { QualityController } from '../production/quality.controller';
import { QualityCenterController } from '../production/quality-center.controller';
import { IeFloorController } from '../ie/floor.controller';

const skip = !process.env.LIVE_DB_TEST, today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), number = String(Date.now()).slice(-8), store = { production_entries: {}, quality_entries: {}, daily_setups: {}, factory_alerts: {} };
let db, sync, user, buyer, line, order, style, asked = 0, tick = Date.now();
const source = {
  async changed(c, f, after) { asked++; return Object.entries(store[c]).filter(([, d]) => Number(d[f]) > after).map(([id, data]) => ({ id, data })); },
  async between(c, f, a, b) { asked++; return Object.entries(store[c]).filter(([, d]) => d[f] >= a && d[f] < b).map(([id, data]) => ({ id, data })); },
};
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } }), put = (c, id, data) => { store[c][id] = { ...store[c][id], floor: 'Sew 1', lineId: 'A1', date: today, timestamp: ++tick, snapshotTimestamp: tick, ...data }; };
const sewn = () => db.productionEntry.findMany({ where: { styleId: style.id, process: 'SEW' }, orderBy: [{ hour: 'asc' }, { id: 'asc' }] }), run = () => sync.run(tick + 60_000), entry = (id) => db.liveEntry.findUnique({ where: { id } });

before(async () => {
  if (skip) return; db = new PrismaClient(); sync = new LiveSync(db, source, today); await db.liveFeed.deleteMany(); await db.liveEntry.deleteMany();
  user = await db.user.create({ data: { email: `live.${number}@test`, name: 'Tester', passwordHash: 'x' } }); buyer = await db.buyer.create({ data: { code: `L${number}`, name: `Live ${number}` } });
  line = await db.line.findFirst({ where: { name: 'A1', floor: { section: { factory: { code: 'NFL' } } } }, include: { floor: { include: { section: true } } } });
  order = await db.order.create({ data: { jobNo: `ZZZ ${number}`, buyerId: buyer.id, factoryId: line.floor.section.factoryId, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: 'L1', quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 600 }, { color: 'Red', size: 'S', qty: 400 }] } } } }, include: { styles: true } }); style = order.styles[0];
  const at = new Date(`${today}T00:00:00.000Z`), by = { createdById: user.id, entryDate: at, styleId: style.id }; await db.productionEntry.createMany({ data: [{ ...by, process: 'CUT', color: 'Black', qty: 600 }, { ...by, process: 'CUT', color: 'Red', qty: 400 }, { ...by, process: 'INPUT', color: 'Red', qty: 100, lineId: line.id, lineName: 'A1' }] });
  await db.productionEntry.create({ data: { ...by, process: 'INPUT', color: 'Black', qty: 300, lineId: line.id, lineName: 'A1', createdAt: new Date(Date.now() + 1000) } });
});
after(async () => {
  if (skip) return; const on = { gte: new Date(`${today}T00:00:00.000Z`) };
  await db.liveEntry.deleteMany(); await db.liveFeed.deleteMany(); await db.ieTargetEntry.deleteMany({ where: { id: { startsWith: 'live:' } } }); await db.ieNptRecord.deleteMany({ where: { id: { startsWith: 'live:' } } }); await db.ieActualAssignment.deleteMany({ where: { date: on, updatedByName: 'NFL Live' } });
  await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.qualityCheck.deleteMany({ where: { styleId: style.id } }); await db.sectionCheck.deleteMany({ where: { styleId: style.id } }); await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('one entry in NFL Live fills output, quality, target, people and lost time', { skip }, async () => {
  put('daily_setups', `A1_${today}`, { jobNo: number, smv: 10, operatorsCount: 30, helpersCount: 5, finishingStaffCount: 5, targetDailyPcs: 1000, targetHourlyPcs: 125, totalShiftHours: 8, targetEfficiencyPct: 52 });
  put('production_entries', 'P1', { hourSlot: '08:00 - 09:00', outputQty: 80, modifiedBy: 'Reporter' }); put('production_entries', 'P2', { hourSlot: '09:00 - 10:00', outputQty: 90 });
  put('quality_entries', 'Q1', { hourSlot: '08:00 - 09:00', checkedGarments: 80, defectiveGarments: 2, totalDefects: 3, defects: [{ defectType: 'Rawedge', count: 3 }] }); put('quality_entries', 'Q2', { entryType: 'AUDIT', hourSlot: '08:00 - 09:00', checkedGarments: 80, defectiveGarments: 4, totalDefects: 4 });
  put('quality_entries', 'Q3', { lineId: 'CUT-Table-2', floor: 'Cutting', jobNo: number, hourSlot: '08:00 - 09:00', checkedGarments: 200, defectiveGarments: 1, totalDefects: 1, defects: [{ defectType: 'Hole', count: 1 }] });
  const start = Date.parse(`${today}T08:10:00+06:00`); store.factory_alerts.N1 = { floor: 'Sew 1', lineId: 'A1', category: 'MACHINE_BREAKDOWN', startTimeMillis: start, endTimeMillis: start + 20 * 60_000, affectedManpower: 10 };
  const r = await run(); assert.equal(r.left, 0);
  assert.deepEqual((await sewn()).map((x) => [x.hour, x.color, x.qty]), [[1, 'Red', 80], [2, 'Red', 20], [2, 'Black', 70]]);
  const d = await new QualityCenterController(db).center(today, today), own = d.rows.filter((x) => x.styleId === style.id); assert.deepEqual(own.map((x) => [x.kind, x.checked, x.total, x.failed, x.place]).sort(), [['CUT_PANEL', 200, 1, 0, 'Table 2'], ['END_LINE', 80, 3, 0, null], ['LINE_AUDIT', 80, 4, 1, null]]);
  const ie = await new IeFloorController(db).floor(today, today), day = ie.days.find((x) => x.styleId === style.id); assert.deepEqual([day.output, day.earned, day.available, day.target, day.people], [170, 1700, 2 * 40 * 60, 1000, 40]); assert.deepEqual(ie.stops.filter((s) => s.styleId === style.id).map((s) => [s.minutes, s.lost]), [[20, 200]]);
});
test('reading again changes nothing, a correction there corrects here, a deleted entry leaves', { skip }, async () => {
  const ids = (await sewn()).map((x) => x.id); await run(); assert.deepEqual((await sewn()).map((x) => x.id), ids);
  put('production_entries', 'P1', { outputQty: 60 }); put('production_entries', 'P2', { isDeleted: true }); await run(); assert.deepEqual((await sewn()).map((x) => [x.hour, x.qty]), [[1, 60]]); assert.equal(await entry('production_entries/P2'), null);
});
test('the same work cannot be typed in the ERP too', { skip }, async () => {
  const p = new ProductionController(db), q = new QualityController(db), c = new QualityCenterController(db), at = { date: today, styleId: style.id };
  await assert.rejects(p.create({ entries: [{ ...at, process: 'SEW', color: 'Black', qty: 5, lineId: line.id }] }, as('ADMIN')), /comes from NFL Live/); await assert.rejects(p.reverse((await sewn())[0].id, { reason: 'x' }, as('ADMIN')), /Correct it there/);
  await assert.rejects(q.addCheck({ ...at, checkType: 'END_LINE', lineId: line.id, checkedQty: 5, defectiveQty: 0, defects: [] }, as('ADMIN')), /comes from NFL Live/); await assert.rejects(c.add({ ...at, stage: 'CUT_PANEL', checkedQty: 5, defectiveQty: 0, defects: [] }, as('ADMIN')), /comes from NFL Live/);
  await c.add({ ...at, stage: 'PRE_FINAL', checkedQty: 80, defectiveQty: 0, defects: [] }, as('ADMIN')); assert.deepEqual((await c.forms(as('ADMIN'))).live.sort(), ['CUT_PANEL', 'END_LINE', 'LINE_AUDIT', 'OUTPUT', 'PLAN', 'STOP']);
  // Finishing looks at the whole job, because the colours of the output were not entered.
  const f = await p.create({ entries: [{ ...at, process: 'FINISH', color: 'Black', qty: 50 }] }, as('ADMIN')); assert.equal(f.saved, 1); await assert.rejects(p.create({ entries: [{ ...at, process: 'FINISH', color: 'Black', qty: 11 }] }, as('ADMIN')), /waiting for finishing/);
});
test('an unknown job waits, and comes in when a person chooses it', { skip }, async () => {
  put('production_entries', 'P3', { hourSlot: '10:00 - 11:00', outputQty: 40, jobNo: `9${number}` }); await run(); assert.equal((await entry('production_entries/P3')).state, 'NO_JOB');
  const api = new NflLiveController(db), s = await api.status(), w = s.waiting.find((x) => x.jobNo === `9${number}`); assert.equal(w.entries, 1); await assert.rejects(api.job({ jobText: w.jobText, styleId: style.id }, as('STORE')), /not allowed/);
  const done = await api.job({ jobText: w.jobText, styleId: style.id }, as('IE')); assert.ok(!done.waiting.length); assert.deepEqual((await sewn()).map((x) => [x.hour, x.qty]), [[1, 60], [3, 40]]);
});
test('a line and day typed in the ERP keeps what was typed', { skip }, async () => {
  const api = new NflLiveController(db); await api.section({ kind: 'OUTPUT', live: false }, as('IE')); await new ProductionController(db).create({ entries: [{ date: today, styleId: style.id, process: 'SEW', color: 'Black', qty: 33, lineId: line.id, hour: 1 }] }, as('SEWING'));
  await run(); assert.deepEqual((await sewn()).map((x) => x.qty), [33]); assert.equal((await entry('production_entries/P1')).state, 'HAND');
});
test('a failed reading is told and loses nothing', { skip }, async () => {
  const bad = new LiveSync(db, { changed: async () => { throw new Error('NFL Live does not answer (503)'); }, between: source.between }, today); await assert.rejects(bad.run(tick + 120_000)); assert.match((await new NflLiveController(db).status()).problem, /503/); assert.equal((await sewn()).length, 1);
  await run(); assert.equal((await new NflLiveController(db).status()).problem, null);
});
