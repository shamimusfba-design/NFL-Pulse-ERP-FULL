// @ts-nocheck -- DB integration test
/** A buyer login over HTTP on PostgreSQL. Run: BUYER_DB_TEST=1 DATABASE_URL=... npm run test:buyer:db. Creates its own rows. Runs on the compiled build, because tsx leaves out the types that Nest injects by. */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import { NestFactory } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../app.module';

const skip = !process.env.BUYER_DB_TEST, tag = Date.now().toString(36).toUpperCase(), password = 'Needle-42-x';
let app, base, db, admin, mine, other, token;
const call = async (method, path, who, body) => { const r = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${who}` } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, text: await r.text() }; };
const signIn = async (email) => JSON.parse((await call('POST', '/auth/login', null, { email, password })).text).accessToken;

before(async () => {
  if (skip) return;
  db = new PrismaClient(); app = await NestFactory.create(AppModule, { logger: false }); app.setGlobalPrefix('api'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  await app.listen(0, '127.0.0.1'); base = await app.getUrl();
  const hash = await bcrypt.hash(password, 4), factory = await db.factory.findFirst();
  const boss = await db.user.create({ data: { email: `boss.${tag}@t.test`.toLowerCase(), name: 'Boss', passwordHash: hash, roles: { create: { role: { connect: { code: 'ADMIN' } } } } } });
  const make = async (n) => {
    const buyer = await db.buyer.create({ data: { code: `${n}${tag}`, name: `Buyer ${n} ${tag}` } });
    const order = await db.order.create({ data: { jobNo: `${n}-${tag}`, factoryId: factory.id, buyerId: buyer.id, createdById: boss.id, totalQty: 100, styles: { create: { styleNo: `ST-${n}-${tag}`, quantity: 100, fob: 7.77, purchaseOrders: { create: { poNumber: `PO-${n}-${tag}`, totalQty: 100 } } } } }, include: { styles: true } });
    return { buyer, style: order.styles[0] };
  };
  mine = await make('MINE'); other = await make('OTHER'); admin = await signIn(boss.email);
});
after(async () => {
  if (skip) return;
  await db.order.deleteMany({ where: { jobNo: { endsWith: `-${tag}` } } }); const users = { email: { contains: `.${tag.toLowerCase()}@` } };
  await db.auditLog.deleteMany({ where: { user: users } }); await db.user.deleteMany({ where: users }); await db.buyer.deleteMany({ where: { code: { endsWith: tag } } });
  await db.$disconnect(); await app.close();
});

test('the administrator opens a buyer login that reads one buyer only', { skip }, async () => {
  const dto = { name: 'Visitor', email: `visitor.${tag}@t.test`.toLowerCase(), roles: ['BUYER'], password };
  assert.equal((await call('POST', '/accounts', admin, dto)).status, 400);
  assert.equal((await call('POST', '/accounts', admin, { ...dto, buyerIds: ['nobody'] })).status, 400);
  assert.equal((await call('POST', '/accounts', admin, { ...dto, buyerIds: [mine.buyer.id] })).status, 201);
  token = await signIn(dto.email);
  const r = await call('GET', '/buyer/orders', token), { orders } = JSON.parse(r.text);
  assert.deepEqual(orders.map((o) => o.jobNo), [`MINE-${tag}`]); assert.doesNotMatch(r.text, /OTHER|7\.77|fob|merchandiser/i);
  assert.equal((await call('GET', `/buyer/orders?buyerId=${other.buyer.id}`, token)).text, r.text);
  assert.equal((await call('GET', '/buyer/orders', admin)).status, 403);
});
test('every other guarded route refuses the buyer, reading and writing', { skip }, async () => {
  const verbs = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], open = []; let tried = 0;
  for (const c of Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AppModule)) for (const k of Object.getOwnPropertyNames(c.prototype)) {
    const h = c.prototype[k]; if (k === 'constructor' || !Reflect.hasMetadata(METHOD_METADATA, h)) continue;
    if (![h, c].some((t) => (Reflect.getMetadata(GUARDS_METADATA, t) || []).length)) continue;
    const paths = [].concat(Reflect.getMetadata(PATH_METADATA, h)); const verb = verbs[Reflect.getMetadata(METHOD_METADATA, h)];
    for (const x of paths) { const path = `/${Reflect.getMetadata(PATH_METADATA, c)}/${x}`.replace(/\/+/g, '/').replace(/:\w+/g, other.style.id); tried++; const r = await call(verb, path, token, verb === 'GET' ? undefined : {}); if (r.status !== 403) open.push(`${verb} ${path} ${r.status}`); }
  }
  assert.ok(tried > 150, `${tried} tried`);
  assert.deepEqual(open.sort(), ['GET /auth/me 200', 'GET /buyer/orders 200', 'POST /accounts/me/password 400']);
});
test('a buyer login that is switched off or without a buyer reads nothing', { skip }, async () => {
  const user = await db.user.findFirst({ where: { name: 'Visitor', email: { contains: tag.toLowerCase() } } });
  await db.userBuyer.deleteMany({ where: { userId: user.id } }); assert.deepEqual(JSON.parse((await call('GET', '/buyer/orders', token)).text).orders, []);
  await db.user.update({ where: { id: user.id }, data: { active: false } }); assert.equal((await call('GET', '/buyer/orders', token)).status, 401);
});
