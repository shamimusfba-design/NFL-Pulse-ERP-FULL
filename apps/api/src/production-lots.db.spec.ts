/** Production lots on PostgreSQL. Run: LOTS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/production-lots.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ProductionLotsController } from './production-lots';

const RUN = !!process.env.LOTS_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase(); let db: any, c: ProductionLotsController, me: any, other: any, cut: any, style: any;
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
before(async () => {
  if (!RUN) return; db = new PrismaClient(); c = new ProductionLotsController(db);
  const user = async (code: string, n: string) => { const u = await db.user.create({ data: { email: `${n}.${tag}@lot.test`, name: n, passwordHash: 'x' } }); return { user: { id: u.id, name: n, roles: [code] } }; };
  me = await user('MERCH_BULK', 'me'); other = await user('MERCH_BULK', 'other'); cut = await user('CUTTING', 'cut');
  const factory = await db.factory.findFirst(), buyer = await db.buyer.create({ data: { code: `L${tag}`, name: `Lot ${tag}` } }), sizes = [{ color: 'Black', size: 'M', qty: 60 }, { color: 'Black', size: 'L', qty: 40 }];
  const po = (n: string, ccd: string) => ({ poNumber: `${n}${tag}`, totalQty: 100, ccd: new Date(ccd), breakdowns: { create: sizes } });
  const order = await db.order.create({ data: { jobNo: `L${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: me.user.id, merchandiserId: me.user.id, totalQty: 200, styles: { create: { styleNo: `S${tag}`, quantity: 200, purchaseOrders: { create: [po('A', '2027-02-01'), po('B', '2027-03-01')] } } } }, include: { styles: { include: { purchaseOrders: { orderBy: { poNumber: 'asc' } } } } } }); style = order.styles[0];
});
after(async () => { if (db) await db.$disconnect(); });
const job = async (who = me) => (await c.list(who)).jobs.find((x) => x.styleId === style.id), lots = async () => (await c.list(cut)).lots.filter((x) => x.styleId === style.id);

test('a style is divided into lots and no piece goes twice', opt, async () => {
  const [a, b] = style.purchaseOrders.map((p: any) => p.id), cell = (size: string, qty: number) => ({ purchaseOrderId: a, color: 'Black', size, qty });
  assert.deepEqual([(await job())!.pos, (await job())!.inLots, (await job())!.mine, (await job(other))!.mine, (await job(cut))!.mine], [2, 0, true, false, false]);
  await rejects(c.create(style.id, { allocations: [cell('M', 10)] }, cut), /not allowed/); await rejects(c.create(style.id, { allocations: [cell('M', 10)] }, other), /assigned jobs/); await rejects(c.create(style.id, { allocations: [cell('M', 1.5)] }, me), /whole pieces/); await rejects(c.create(style.id, { purchaseOrderIds: [a, b] }, me), /different shipment dates/);
  await c.create(style.id, { allocations: [cell('M', 50), cell('L', 0)] }, me); await rejects(c.create(style.id, { allocations: [cell('M', 11)] }, me), /exceeds remaining quantity 10/);
  const both = await Promise.allSettled([1, 2].map(() => c.create(style.id, { purchaseOrderIds: [a] }, me))); assert.deepEqual(both.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  const all = await lots(); assert.deepEqual(all.map((l) => [l.code, l.lotQty, l.shipDate]).sort(), [['LOT-01', 50, '2027-02-01'], ['LOT-02', 50, '2027-02-01']]); assert.equal((await job())!.inLots, 100);
});
test('a cancelled lot gives its pieces back', opt, async () => {
  const lot = (await lots()).find((l) => l.code === 'LOT-01')!; await rejects(c.status(lot.id, { status: 'RELEASED' }, me), /cannot move/); await c.status(lot.id, { status: 'APPROVED' }, me); assert.equal((await lots()).find((l) => l.id === lot.id)!.approvedBy, 'me');
  await rejects(c.status(lot.id, { status: 'CANCELLED' }, me), /Write the reason/); await c.status(lot.id, { status: 'CANCELLED', reason: 'Wrong PO' }, me); assert.equal((await job())!.inLots, 50);
});
