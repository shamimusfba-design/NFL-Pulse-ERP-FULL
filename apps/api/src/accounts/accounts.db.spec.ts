// @ts-nocheck -- DB integration test
/** Accounts and masters on PostgreSQL. Run: ACCOUNTS_DB_TEST=1 DATABASE_URL=... npm run test:accounts:db */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { JwtService } from '@nestjs/jwt';
import { PrismaClient } from '@prisma/client';
import { AuthService } from '../auth';
import { MastersSetupController } from '../masters-setup';
import { AccountsController } from './accounts.controller';

const skip = !process.env.ACCOUNTS_DB_TEST;
const tag = Date.now().toString(36).toUpperCase();
let db, api, auth, masters, admin;
const as = (id, ...roles) => ({ user: { id, name: 'Tester', roles } });
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new AccountsController(db); auth = new AuthService(db, new JwtService({})); masters = new MastersSetupController(db);
  for (const code of ['ADMIN', 'CUTTING']) await db.role.upsert({ where: { code }, update: {}, create: { code, name: code } });
  admin = await db.user.create({ data: { email: `admin.${tag}@test.local`.toLowerCase(), name: 'Admin', passwordHash: 'x', roles: { create: { role: { connect: { code: 'ADMIN' } } } } } });
});
after(async () => {
  if (skip) return;
  const users = await db.user.findMany({ where: { email: { contains: tag.toLowerCase() } } }); const ids = users.map((u) => u.id);
  await db.task.deleteMany({ where: { module: 'ACCOUNTS', entityId: { in: ids } } }); await db.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await db.order.deleteMany({ where: { createdById: { in: ids } } }); await db.buyer.deleteMany({ where: { code: { contains: tag } } }); await db.factory.deleteMany({ where: { code: { contains: tag } } });
  await db.user.deleteMany({ where: { id: { in: ids } } }); await db.$disconnect();
});

test('a new user signs in, a reset or switch-off ends every session', { skip }, async () => {
  const email = `cut.${tag}@test.local`; const dto = { name: 'Cutter', email, roles: ['CUTTING'] };
  await refused(api.create({ ...dto, password: 'Needle-42-x' }, as(admin.id, 'CUTTING')), /not allowed/);
  await refused(api.create({ ...dto, password: 'short' }, as(admin.id, 'ADMIN')), /8 characters/);
  const u = await api.create({ ...dto, password: 'Needle-42-x' }, as(admin.id, 'ADMIN'));
  assert.equal(u.passwordHash, undefined);
  await refused(api.create({ ...dto, email: email.toUpperCase(), password: 'Needle-42-x' }, as(admin.id, 'ADMIN')), /Another user/);
  const s = await auth.login({ email, password: 'Needle-42-x' });
  assert.deepEqual(s.user.roles, ['CUTTING']);
  await auth.forgot(email); await auth.forgot(email); await auth.forgot('nobody@test.local');
  const open = { module: 'ACCOUNTS', entityId: u.id, status: 'PENDING' };
  assert.equal(await db.task.count({ where: open }), 1);
  await api.reset(u.id, { password: 'Thread-43-y' }, as(admin.id, 'ADMIN'));
  assert.equal(await db.task.count({ where: open }), 0);
  await assert.rejects(auth.refresh(s.refreshToken)); await assert.rejects(auth.login({ email, password: 'Needle-42-x' }));
  await refused(api.ownPassword({ current: 'wrong', password: 'Bobbin-44-z' }, as(u.id, 'CUTTING')), /current password/);
  await api.ownPassword({ current: 'Thread-43-y', password: 'Bobbin-44-z' }, as(u.id, 'CUTTING'));
  const again = await auth.login({ email, password: 'Bobbin-44-z' });
  await api.update(u.id, { ...dto, active: false }, as(admin.id, 'ADMIN'));
  await assert.rejects(auth.refresh(again.refreshToken)); await assert.rejects(auth.login({ email, password: 'Bobbin-44-z' }));
  assert.ok((await api.history(as(admin.id, 'ADMIN'))).some((r) => r.action === 'USER_PASSWORD_RESET' && r.entityId === u.id));
});

test('an administrator cannot remove their own access', { skip }, async () => {
  const dto = { name: 'Admin', email: admin.email };
  await refused(api.update(admin.id, { ...dto, roles: ['CUTTING'] }, as(admin.id, 'ADMIN')), /your own/);
  await refused(api.update(admin.id, { ...dto, roles: ['ADMIN'], active: false }, as(admin.id, 'ADMIN')), /your own/);
});

test('masters: no twins, a planned line stays on, merged buyers keep their jobs', { skip }, async () => {
  const me = as(admin.id, 'ADMIN');
  const a = await masters.addBuyer({ code: `BA${tag}`, name: `Alpha ${tag}` }, me), b = await masters.addBuyer({ code: `BB${tag}`, name: `Beta ${tag}` }, me);
  await refused(masters.addBuyer({ code: `BC${tag}`, name: `alpha  ${tag}` }, me), /already/);
  await refused(masters.addBuyer({ code: 'X', name: 'X' }, as(admin.id, 'CUTTING')), /not allowed/);
  const factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test' } });
  const floor = await masters.addFloor({ factoryId: factory.id, name: 'S-1' }, me);
  const dto = { floorId: floor.id, name: 'a1', machineCount: 30, lineType: 'GENERAL' };
  const line = await masters.addLine(dto, me);
  await refused(masters.addLine({ ...dto, name: 'A 1' }, me), /already/);
  const order = await db.order.create({ data: { jobNo: `A${tag}`, buyerId: a.id, factoryId: factory.id, createdById: admin.id, totalQty: 10, styles: { create: { styleNo: 'S', quantity: 10, sourceMetadata: { ganttPlan: { lineId: line.id, startDate: '2099-01-01', finishDate: '2099-01-05' } } } } }, include: { styles: true } });
  await refused(masters.editLine(line.id, { ...dto, active: false }, me), new RegExp(`A${tag}`));
  await db.style.update({ where: { id: order.styles[0].id }, data: { sourceMetadata: { ganttPlan: { lineId: 'other', finishDate: '2099-01-05', splitPlan: [{ lineId: line.id, pct: 40 }] } } } });
  await refused(masters.editLine(line.id, { ...dto, active: false }, me), new RegExp(`A${tag}`));
  await masters.editLine(line.id, { ...dto, machineCount: 32 }, me);
  const row = (await masters.setup(me)).lines.find((l) => l.id === line.id);
  assert.deepEqual([row.name, row.machineCount, row.lineType, row.active], ['A1', 32, 'GENERAL', true]);
  assert.equal((await masters.mergeBuyer(a.id, { intoId: b.id }, me)).jobs, 1);
  assert.equal((await db.order.findUnique({ where: { id: order.id } })).buyerId, b.id);
  assert.equal((await db.buyer.findUnique({ where: { id: a.id } })).active, false);
  await db.order.delete({ where: { id: order.id } });
});
