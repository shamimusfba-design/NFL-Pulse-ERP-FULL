/** Tasks on PostgreSQL. Run: TASKS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/tasks/tasks.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { TasksController } from './tasks.controller';

const RUN = !!process.env.TASKS_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase(); let db: any, c: TasksController, cut: any, cut2: any, sew: any, style: any;
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const get = async (id: string, who = cut) => (await c.board(who)).rows.find((r) => r.id === id);
before(async () => {
  if (!RUN) return; db = new PrismaClient(); c = new TasksController(db);
  const user = async (code: string, n = '') => { const role = await db.role.upsert({ where: { code }, update: {}, create: { code, name: code } }), u = await db.user.create({ data: { email: `${code}${n}.${tag}@task.test`, name: `${code}${n}`, passwordHash: 'x', roles: { create: { roleId: role.id } } } }); return { user: { id: u.id, name: u.name, roles: [code] } }; };
  cut = await user('CUTTING'); cut2 = await user('CUTTING', '2'); sew = await user('SEWING');
  const factory = await db.factory.findFirst(), buyer = await db.buyer.create({ data: { code: `K${tag}`, name: `Task ${tag}` } });
  const order = await db.order.create({ data: { jobNo: `J${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: cut.user.id, totalQty: 100, styles: { create: { styleNo: `S${tag}`, quantity: 100 } } }, include: { styles: true } }); style = order.styles[0];
});
after(async () => { if (db) await db.$disconnect(); });

test('a task is given, taken, stopped and done', opt, async () => {
  await rejects(c.create({ title: 'x', role: 'BUYER' }, sew), /department/); await rejects(c.create({ title: 'x', role: 'CUTTING', jobNo: 'none' }, sew), /not found/); await rejects(c.create({ title: 'x', role: 'CUTTING', ownerUserId: sew.user.id }, sew), /not in the department/);
  const { id } = await c.create({ title: 'Cut panel again', role: 'CUTTING', jobNo: `j${tag}`, dueOn: '2027-01-05' }, sew), row = await get(id);
  assert.deepEqual([row!.jobNo, row!.styleNo, row!.dueOn, row!.by, row!.mine, row!.auto], [`J${tag}`, `S${tag}`, '2027-01-05', 'SEWING', true, false]);
  await c.update(id, { take: true }, cut); assert.equal((await get(id))!.owner, 'CUTTING'); await c.update(id, { take: false }, cut2); assert.equal((await get(id))!.owner, null);
  await rejects(c.update(id, { status: 'BLOCKED' }, cut), /reason/); await c.update(id, { status: 'BLOCKED', blockedReason: 'No fabric' }, cut); assert.equal((await get(id))!.blockedReason, 'No fabric');
  await c.update(id, { status: 'COMPLETED' }, cut); assert.deepEqual([(await get(id))!.status, (await get(id))!.closedBy], ['COMPLETED', 'CUTTING']); await rejects(c.update(id, { status: 'PENDING' }, cut), /already closed/);
});
test('the entries of the floor close a dated task', opt, async () => {
  const t = await db.task.create({ data: { title: `Start & Complete Bulk Cutting for J${tag}`, module: 'CUTTING', entityType: 'STYLE', entityId: style.id, orderId: style.orderId, ownerRoleCode: 'CUTTING' } });
  await rejects(c.update(t.id, { status: 'COMPLETED' }, sew), /another user/); await rejects(c.update(t.id, { status: 'COMPLETED' }, cut), /closes when the work is saved/);
  const entry = (qty: number) => db.productionEntry.create({ data: { entryDate: new Date('2026-12-20'), process: 'CUT', styleId: style.id, color: 'Black', qty, createdById: cut.user.id } });
  await entry(50); await c.closeFinished(); assert.equal((await get(t.id))!.status, 'PENDING'); await entry(50); assert.ok((await c.closeFinished()) >= 1); assert.deepEqual([(await get(t.id))!.status, (await get(t.id))!.closedBy], ['COMPLETED', null]);
});
