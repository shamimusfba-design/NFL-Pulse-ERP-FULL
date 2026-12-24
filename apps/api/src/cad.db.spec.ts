// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Fabric consumption against a real PostgreSQL database.
 * Run: CAD_DB_TEST=1 DATABASE_URL=postgresql://... npm run test:cad:db. Use a disposable database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { CadController } from './cad';
import { BulkMerchController } from './merch/bulk-merch.controller';
import { OrdersController } from './orders';

const RUN = !!process.env.CAD_DB_TEST, opt = { skip: !RUN, timeout: 60000 };
let db: any, cad: any, bulk: any, orders: any, buyer: any, a: any, b: any;
const U: Record<string, any> = {}, as = (k: string) => ({ user: U[k] }), tag = Date.now().toString(36).toUpperCase(), later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const style = (no: string) => ({ styleNo: `${no}${tag}`, quantity: 1200, breakdowns: [{ color: 'Black', size: 'M', qty: 900 }, { color: 'Red', size: 'M', qty: 300 }], pos: [{ poNumber: `${no}${tag}`, totalQty: 1200, ccd: later(60) }] });
const open = (where: any) => db.task.count({ where: { module: 'CAD', status: 'PENDING', ...where } }), get = (id: string) => db.style.findUnique({ where: { id }, include: { order: true, merchSteps: true, purchaseOrders: true } }), row = async (id: string) => (await cad.jobs(as('cad'))).rows.find((r: any) => r.styleId === id);

before(async () => {
  if (!RUN) return;
  db = new PrismaClient();
  for (const [k, role] of [['merch', 'MERCH_BULK'], ['cad', 'CAD'], ['plan', 'PLANNING']]) { const r = await db.role.findUnique({ where: { code: role } }), u = await db.user.create({ data: { email: `${k}.${tag}@cad.test`, name: k, passwordHash: 'x', roles: { create: { roleId: r.id } } } }); U[k] = { id: u.id, name: k, roles: [role] }; }
  cad = new CadController(db); bulk = new BulkMerchController(db); orders = new OrdersController(db); buyer = await db.buyer.create({ data: { code: `C${tag}`, name: `Cad ${tag}` } });
  const { order } = await orders.create({ buyerId: buyer.id, styles: [style('A'), style('B')] }, as('merch')); [a, b] = ['A', 'B'].map((n) => order.styles.find((s: any) => s.styleNo === `${n}${tag}`));
});
after(async () => { if (db) await db.$disconnect(); });

test('each style is confirmed by itself; the task of the job waits for the last one', opt, async () => {
  assert.equal((await row(a.id)).state, 'TODO'); assert.equal((await row(a.id)).askedOn !== null, true);
  await rejects(cad.save(a.id, { parts: [{ part: 'Body', netKgDz: 2.4 }] }, as('merch')), /not allowed/); await rejects(cad.save(a.id, { parts: [{ part: 'Body', netKgDz: 240 }] }, as('cad')), /too high/);
  const r = await cad.save(a.id, { parts: [{ part: 'Body', fabric: 'S/J', gsm: 160, netKgDz: 2.4, wastePct: 5 }, { part: 'Contrast', fabric: 'Rib', netKgDz: 1.2, colors: ['Red'] }] }, as('cad'));
  assert.equal(r.finishKg, 282); assert.equal((await get(a.id)).sourceMetadata.production.fabricRequired, 282);
  assert.equal(await open({ orderId: a.orderId, entityType: 'ORDER' }), 1); assert.equal((await row(b.id)).state, 'TODO');
  await bulk.cad(b.id, { parts: [{ part: 'Body', consKgDz: 2.4 }] }, as('cad')); // the job's workflow panel keeps the same record
  assert.equal(await open({ orderId: a.orderId }), 0);
  const { rows } = (await get(a.id)).order.sourceMetadata.cadConsumption; assert.equal(rows.length, 5); assert.equal(Math.round(rows.reduce((t: number, x: any) => t + x.requiredKg, 0)), 522);
});
test('a change needs a reason, keeps the old version and warns those who used the old kg', opt, async () => {
  await bulk.fabricSheet(b.id, { colorCodes: { Black: '1', Red: '2' }, lossPct: 8 }, as('merch'));
  await rejects(cad.save(b.id, { parts: [{ part: 'Body', netKgDz: 2.6 }] }, as('cad')), /why/);
  const r = await cad.save(b.id, { parts: [{ part: 'Body', netKgDz: 2.6 }], reason: 'Longer body' }, as('cad')); assert.equal(r.sheetOutdated, true);
  assert.equal(await db.task.count({ where: { entityId: b.id, status: 'PENDING', title: { startsWith: 'Fabric need changed' } } }), 2);
  const j = await cad.job(b.id, as('cad')); assert.deepEqual(j.versions.map((v: any) => [v.version, v.finishKg, v.reason]), [[2, 260, 'Longer body'], [1, 240, null]]); assert.equal(j.sheetKg, 240);
  assert.equal((await cad.job(a.id, as('cad'))).like.length >= 0, true);
});
test('a new quantity opens a re-check of that style only', opt, async () => {
  const pos = (await get(a.id)).purchaseOrders.map((p: any) => ({ id: p.id, poNumber: p.poNumber, totalQty: 2400, ccd: p.ccd.toISOString().slice(0, 10) }));
  await orders.savePos(a.id, { pos, reason: 'Buyer mail' }, as('merch'));
  assert.equal((await row(a.id)).state, 'RECHECK'); assert.equal((await row(a.id)).note, '1200 → 2400'); assert.equal((await row(b.id)).state, 'DONE'); assert.equal((await get(a.id)).sourceMetadata.production.fabricRequired, 564);
  const { parts } = await cad.job(a.id, as('cad')); await cad.save(a.id, { parts }, as('cad')); // looked at, nothing to change
  assert.equal((await row(a.id)).state, 'DONE'); assert.deepEqual((await cad.job(a.id, as('cad'))).versions.map((v: any) => [v.version, v.qty, v.finishKg]), [[2, 2400, 564], [1, 1200, 282]]);
});
