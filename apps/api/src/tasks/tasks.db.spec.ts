/** Tasks on PostgreSQL. Run: TASKS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/tasks/tasks.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { entriesChanged } from './flow';
import { TasksController } from './tasks.controller';

const RUN = !!process.env.TASKS_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase(); let db: any, c: TasksController, cut: any, cut2: any, sew: any, style: any;
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const get = async (id: string, who = cut) => (await c.board(who)).rows.find((r) => r.id === id);
const enter = async (process: string, qty: number) => { await db.productionEntry.create({ data: { entryDate: new Date('2026-12-20'), process, styleId: style.id, color: 'Black', qty, createdById: cut.user.id } }); entriesChanged(); };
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
test('an open task from before becomes the cutting task, and the entries close it', opt, async () => {
  const t = await db.task.create({ data: { title: `Start & Complete Bulk Cutting for J${tag}`, module: 'CUTTING', entityType: 'STYLE', entityId: style.id, orderId: style.orderId, ownerRoleCode: 'CUTTING' } });
  await rejects(c.update(t.id, { status: 'COMPLETED' }, sew), /another user/); await rejects(c.update(t.id, { status: 'COMPLETED' }, cut), /closes when the work is saved/);
  await enter('CUT', 50); assert.deepEqual([(await get(t.id))!.status, (await get(t.id))!.flow, (await get(t.id))!.qty], ['PENDING', 'cutting', 50]);
  await enter('CUT', 50); assert.deepEqual([(await get(t.id))!.status, (await get(t.id))!.closedBy], ['COMPLETED', null]);
});
test('what one section finishes is pending at the next one, up to the shipment', opt, async () => {
  /** open work of this style: section -> [pieces, from] */
  const pending = async () => Object.fromEntries((await c.board(cut)).rows.filter((r) => r.jobNo === `J${tag}` && r.flow && r.status !== 'COMPLETED' && r.readyAt).map((r) => [r.flow, [r.qty, r.from]]));
  assert.deepEqual(await pending(), { input: [100, 'Cutting'] });
  await enter('INPUT', 60); assert.deepEqual(await pending(), { input: [40, 'Cutting'], sewing: [60, 'Input'] }); await enter('INPUT', 40);
  await enter('SEW', 100); assert.deepEqual(await pending(), { finishing: [100, 'Sewing'] });
  await enter('FINISH', 100); assert.deepEqual(await pending(), { finishing: [100, 'Sewing'] }, 'still to pack');
  await enter('PACK', 100); assert.deepEqual(await pending(), { inspection: [100, 'Finishing'] });
  await db.qualityCheck.create({ data: { checkType: 'AUDIT', styleId: style.id, color: 'Black', checkDate: new Date('2026-12-21'), result: 'PASS', checkedQty: 20, defectiveQty: 0, totalDefects: 0, defects: [], createdById: cut.user.id } }); entriesChanged();
  assert.deepEqual(await pending(), { shipment: [100, 'Finishing'] });
  await enter('SHIP', 100); assert.deepEqual(await pending(), {});
  const n = await db.task.count({ where: { entityId: style.id } }); entriesChanged(); await Promise.all([c.board(cut), c.board(sew), c.count(cut)]); assert.equal(await db.task.count({ where: { entityId: style.id } }), n, 'pages opened together make nothing twice');
});
test('work that has not arrived yet is not counted', opt, async () => {
  const before = (await c.count(sew)).open, t = await db.task.create({ data: { title: `Sewing: J${tag} / x`, module: 'SEWING', entityType: 'ORDER', entityId: 'x', flowKey: 'sewing', ownerRoleCode: 'SEWING' } });
  assert.equal((await c.count(sew)).open, before); await db.task.update({ where: { id: t.id }, data: { readyAt: new Date() } }); assert.equal((await c.count(sew)).open, before + 1);
});
test('a cancelled order has no pending work, and gets it back when it is opened again', opt, async () => {
  const o = await db.order.create({ data: { jobNo: `X${tag}`, buyerId: (await db.order.findUnique({ where: { id: style.orderId } })).buyerId, factoryId: (await db.factory.findFirst()).id, createdById: cut.user.id, totalQty: 100, styles: { create: { styleNo: `X${tag}`, quantity: 100 } } }, include: { styles: true } }), id = o.styles[0].id;
  await db.productionEntry.create({ data: { entryDate: new Date('2026-12-20'), process: 'CUT', styleId: id, color: 'Red', qty: 100, createdById: cut.user.id } });
  const base = { orderId: o.id, ownerRoleCode: 'CUTTING' }, size = { ...base, title: `Size set: X${tag} / X`, module: 'MERCH', entityType: 'STYLE', entityId: id }, hand = { ...base, title: 'Sell the cut panels', module: 'GENERAL', entityType: 'ORDER', entityId: o.id }, whole = { ...base, title: 'IE work', module: 'IE', entityType: 'ORDER', entityId: o.id };
  for (const data of [size, hand, whole]) await db.task.create({ data });
  const open = async () => { entriesChanged(); return (await c.board(cut)).rows.filter((r) => r.jobNo === `X${tag}`).map((r) => r.flow || r.title.split(':')[0]).sort(); };
  assert.deepEqual(await open(), ['IE work', 'Sell the cut panels', 'Size set', 'input']);
  const cancel = (cancelled: boolean) => db.planningRecord.upsert({ where: { kind_recordKey: { kind: 'SHIP_DATE', recordKey: id } }, create: { kind: 'SHIP_DATE', recordKey: id, styleId: id, data: { cancelled }, updatedById: cut.user.id }, update: { data: { cancelled } } });
  await cancel(true); assert.deepEqual(await open(), ['Sell the cut panels']); assert.deepEqual(await open(), ['Sell the cut panels'], 'nothing comes back by itself');
  await cancel(false); assert.deepEqual(await open(), ['IE work', 'Sell the cut panels', 'Size set', 'input']);
  assert.equal(await db.task.count({ where: { orderId: o.id } }), 4, 'the same tasks, not new ones'); 
});
