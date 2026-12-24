// @ts-nocheck -- DB integration test
/** Cutting plan on PostgreSQL. Run: CUTTING_DB_TEST=1 DATABASE_URL=... npm run test:cutting:db */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { CuttingController } from './cutting.controller';

const skip = !process.env.CUTTING_DB_TEST;
const tag = Date.now().toString(36).toUpperCase();
const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), next = new Date(Date.parse(today) + 86400_000).toISOString().slice(0, 10);
let db, api, user, buyer, factory, order, style;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const me = () => as('CUTTING');
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const line = (more = {}) => ({ kind: 'CUT', date: today, table: 'T1', styleId: style.id, color: 'black', qty: 300, ...more });
const mine = async () => { const p = await api.plan(me(), today, next); return { lines: p.lines.filter((l) => l.styleId === style.id), job: p.jobs.find((j) => j.styleId === style.id && j.color === 'Black') }; };

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new CuttingController(db);
  user = await db.user.create({ data: { email: `cutplan.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test' } });
  order = await db.order.create({ data: { jobNo: `C${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: 'S1', quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 400 }, { color: 'Black', size: 'M', qty: 600 }] } } } }, include: { styles: true } });
  style = order.styles[0];
});
after(async () => {
  if (skip) return;
  await db.cuttingPlanLine.deleteMany({ where: { styleId: style.id } }); await db.layPlan.deleteMany({ where: { styleId: style.id } }); await db.productionEntry.deleteMany({ where: { styleId: style.id } });
  await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('day plan against what was cut', { skip }, async () => {
  await refused(api.add({ lines: [line()] }, as('SEWING')), /not allowed/); await refused(api.add({ lines: [line({ color: 'Pink' })] }, me()), /Colour Pink/);
  await refused(api.add({ lines: [line({ table: 'T99' })] }, me()), /T99/); await refused(api.add({ lines: [line({ date: '2020-01-01' })] }, me()), /today or later/);
  await api.add({ lines: [line(), line({ qty: 200 }), line({ table: 'T2', qty: 100 })] }, me());
  await db.productionEntry.create({ data: { entryDate: new Date(today), process: 'CUT', styleId: style.id, color: 'Black', qty: 550, createdById: user.id } });
  let { lines, job } = await mine();
  assert.deepEqual(lines.map((l) => [l.table, l.qty, l.cut]).sort(), [['T1', 500, 500], ['T2', 100, 50]]);
  assert.deepEqual([job.balance, job.planned], [450, 600]);
  await api.edit(lines.find((l) => l.table === 'T2').id, { table: 'T1' }, me()); // same job on the same table: one line
  ({ lines } = await mine()); assert.deepEqual(lines.map((l) => [l.table, l.qty]), [['T1', 600]]);
  await api.edit(lines[0].id, { date: next }, me()); ({ lines } = await mine()); assert.equal(lines[0].date, next);
  await api.remove(lines[0].id, me()); assert.equal((await mine()).lines.length, 0);
});

test('relaxation asks the fabric store and closes the task when the fabric arrives', { skip }, async () => {
  await api.add({ lines: [line({ kind: 'RELAX' })] }, me());
  const row = (await mine()).lines[0], task = () => db.task.findFirst({ where: { module: 'CUTTING_FABRIC', entityId: row.id } });
  assert.deepEqual([(await task()).status, (await task()).ownerRoleCode], ['PENDING', 'FINISHED_FABRIC_STORE']);
  await refused(api.edit(row.id, { fabricIn: true, qty: 5 }, as('FINISHED_FABRIC_STORE')), /not allowed/);
  await api.edit(row.id, { fabricIn: true }, as('FINISHED_FABRIC_STORE'));
  assert.equal((await task()).status, 'COMPLETED'); assert.equal((await mine()).job.relaxed, 300);
});

test('lay plan: solve, approve, new revision, no overwriting', { skip }, async () => {
  const o = (await api.lay(style.id, me())).order;
  const plan = { sizes: o.sizes, qty: o.qty, allowance: { mode: 'pct', value: 2 }, maxPly: 80, minPly: 10, maxGarments: 6, tolerancePct: 3, goal: 'balanced', ratio: [], rows: [] };
  await refused(api.saveLay(style.id, { plan, version: 0, approve: true }, me()), /No cuttings/);
  const solved = api.solve({ plan }); assert.deepEqual(solved.issues, []); assert.ok(solved.compare.runs.cuttings > 0);
  const first = await api.saveLay(style.id, { plan: { ...plan, rows: solved.rows }, version: 0, approve: true }, me());
  assert.deepEqual([first.version, first.revision, first.status], [1, 1, 'APPROVED']);
  await refused(api.saveLay(style.id, { plan, version: 0 }, me()), /changed this plan/);
  assert.equal((await api.saveLay(style.id, { plan: { ...plan, rows: solved.rows }, version: 1 }, me())).revision, 2);
  await db.styleBreakdown.updateMany({ where: { styleId: style.id, size: 'S' }, data: { qty: 500 } });
  assert.equal((await api.lay(style.id, me())).outdated, true);
  await refused(api.saveLay(style.id, { plan: { ...plan, rows: solved.rows }, version: 2, approve: true }, me()), /differ from the order/);
});

test('auto plan answers without saving', { skip }, async () => { const r = await api.auto(today, '7', '2500'); assert.ok(Array.isArray(r.slots) && Array.isArray(r.left)); console.log('slots', r.slots.length, 'left', JSON.stringify(r.left.reduce((m, l) => ({ ...m, [l.why]: (m[l.why] || 0) + 1 }), {}))); });
