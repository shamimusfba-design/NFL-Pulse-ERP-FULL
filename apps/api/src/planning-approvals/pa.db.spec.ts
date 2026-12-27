// @ts-nocheck -- DB integration test: lookups are asserted at runtime
/**
 * Planning approvals against a real PostgreSQL database (all migrations applied).
 * Run: PA_DB_TEST=1 DATABASE_URL=postgresql://... npx tsx --test src/planning-approvals/pa.db.spec.ts
 * Use a disposable test database: the test creates its own rows.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { BulkMerchController } from '../merch/bulk-merch.controller';
import { SampleMerchController } from '../merch/sample-merch.controller';
import { PlanningApprovalsController } from './planning-approvals.controller';
import { QuotaController } from '../quota/quota.controller';
import { KnittingController } from '../yarn-knit/knitting.controller';

const RUN = !!process.env.PA_DB_TEST;
let db: any, quota: QuotaController, bulk: BulkMerchController, sample: SampleMerchController, pa: PlanningApprovalsController, knit: KnittingController;
const U: Record<string, any> = {};
const as = (k: string) => ({ user: U[k] });
const tag = Date.now().toString(36).toUpperCase();
const rejects = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; }); };

before(async () => {
  if (!RUN) return;
  if (process.env.YK_TEST_CLIENT) { const { PrismaClient } = require(process.env.YK_TEST_CLIENT); const { PrismaPg } = require(process.env.YK_PG_ADAPTER!); db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), errorFormat: 'minimal' }); }
  else { const { PrismaClient } = require('@prisma/client'); db = new PrismaClient(); }
  for (const [k, role] of [['merch', 'MERCH_BULK'], ['smerch', 'MERCH_SAMPLE'], ['central', 'PLANNING'], ['splan', 'SAMPLE'], ['kplan', 'KNIT_PLANNER']]) {
    const u = await db.user.create({ data: { email: `${k}.${tag}@pa.test`, name: k, passwordHash: 'x' } }); U[k] = { id: u.id, name: k, roles: [role] };
  }
  bulk = new BulkMerchController(db); sample = new SampleMerchController(db); pa = new PlanningApprovalsController(db); quota = new QuotaController(db); knit = new KnittingController(db);
});
after(async () => { if (db) await db.$disconnect(); });

test('bulk: queue → return → signed copy gate → approve both → release to knitting', { skip: !RUN }, async () => {
  const f = await db.factory.create({ data: { code: `F${tag}`, name: 'NFL test' } });
  const b = await db.buyer.create({ data: { code: `NMT${tag}`, name: 'NAME IT' } });
  const o = await db.order.create({ data: { jobNo: `NMT ${tag}`, factoryId: f.id, buyerId: b.id, merchandiserId: U.merch.id, totalQty: 1200, createdById: U.merch.id, confirmedAt: new Date('2026-10-01T00:00:00Z') } });
  const s = await db.style.create({ data: { orderId: o.id, styleNo: `S${tag}`, quantity: 1200, printEmbType: 'Print', purchaseOrders: { create: { poNumber: `PO${tag}`, totalQty: 1200, ccd: new Date(Date.now() + 120 * 864e5) } }, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 300 }, { color: 'Black', size: 'M', qty: 300 }, { color: 'Navy', size: 'S', qty: 600 }] } } });
  const steps = { ORDER: 'DONE', CAD: 'DONE', IE: 'DONE', THREAD: 'DONE', FABRIC_SHEET: 'READY', TNA: 'READY', FILE_HANDOVER: 'WAIT', PRE_PRODUCTION: 'WAIT', SIZE_SET: 'WAIT', PP_MEETING: 'WAIT' };
  for (const [step, status] of Object.entries(steps)) await db.merchStep.create({ data: { styleId: s.id, step, status, data: step === 'CAD' ? { parts: [{ part: 'Body', fabric: 'S/J 30s', gsm: 160, consKgDz: 2.4 }, { part: 'Neck', fabric: '1x1 Rib', consKgDz: 0.3 }], finishKg: 270 } : undefined } });

  await bulk.fabricSheet(s.id, { colorCodes: { Black: '19-4008', Navy: '19-3933' }, lossPct: 8 } as any, as('merch'));
  let q = await pa.queue(as('central'));
  let row = q.bulk.find((x) => x.styleId === s.id);
  assert.equal(row.nextAction, 'Receive signed fabric order sheet');
  await rejects(pa.queue(as('merch')), /not allowed/);

  await pa.returnDoc(s.id, { doc: 'FABRIC_SHEET', reason: 'Navy code wrong' } as any, as('central'));
  assert.ok(await db.task.findFirst({ where: { entityId: s.id, ownerUserId: U.merch.id, title: { startsWith: 'Returned by Planning' }, status: 'PENDING' } }));
  await bulk.fabricSheet(s.id, { colorCodes: { Black: '19-4008', Navy: '19-4010' }, lossPct: 8 } as any, as('merch'));
  assert.equal(await db.task.count({ where: { entityId: s.id, title: { startsWith: 'Returned by Planning' }, status: 'PENDING' } }), 0);

  await rejects(bulk.approveFabric(s.id, as('central')), /signed physical fabric order sheet/);
  await pa.signed(s.id, { doc: 'FABRIC_SHEET', note: 'GM signed' } as any, as('central'));
  await bulk.approveFabric(s.id, as('central'));

  await rejects(bulk.tnaSend(s.id, as('merch')), /Make the T&A dates first/);
  await bulk.tnaGenerate(s.id, as('merch')); await bulk.tnaSend(s.id, as('merch'));
  q = await pa.queue(as('central')); row = q.bulk.find((x) => x.styleId === s.id);
  assert.equal(row.nextAction, 'Receive signed TNA');
  await rejects(bulk.tnaApprove(s.id, as('central')), /signed physical TNA/);
  await pa.signed(s.id, { doc: 'TNA' } as any, as('central'));
  await bulk.tnaApprove(s.id, as('central'));

  q = await pa.queue(as('central')); row = q.bulk.find((x) => x.styleId === s.id);
  assert.equal(row.nextAction, 'Release to knitting');
  const d = await pa.draft(s.id, as('central'));
  assert.equal(d.lines.length, 4); // 2 colours × 2 parts
  assert.equal(d.lines.find((l) => l.colour === 'Black' && l.part === 'Body').finishKg, 120);
  assert.equal(d.lines.find((l) => l.colour === 'Navy').colourCode, '19-4010');
  assert.equal(d.check.total, 270); assert.equal(d.check.ok, true);

  const r = await pa.release(s.id, { lines: d.lines } as any, as('central'));
  const kj = await db.knitJob.findUnique({ where: { id: r.knitJobId } });
  assert.equal(kj.status, 'PENDING_PLANNING'); assert.equal(kj.lines.length, 4); assert.equal(kj.jobCode, `NMT ${tag}`);
  assert.ok((await knit.jobs('PENDING_PLANNING')).some((j) => j.id === r.knitJobId), 'knitting planner sees the released job');
  await rejects(pa.release(s.id, { lines: d.lines } as any, as('central')), /Already released/);

  q = await pa.queue(as('central')); row = q.bulk.find((x) => x.styleId === s.id);
  assert.equal(row.nextAction, 'Write item and print/emb description');
  await bulk.descriptions(s.id, { itemDescription: 'Girls LS top', printEmbDescription: 'Front chest print' } as any, as('central'));
  q = await pa.queue(as('central'));
  assert.equal(q.bulk.find((x) => x.styleId === s.id), undefined, 'job leaves the queue when nothing is left for Planning');
  const h = await pa.history(s.id, as('central'));
  assert.ok(h.some((x) => x.action === 'PLANNING_RELEASED_TO_KNITTING') && h.some((x) => x.action === 'PLANNING_SIGNED_COPY_TNA'));
});

test('sample: queue shows quota use; over-quota sheet is flagged', { skip: !RUN }, async () => {
  const line = `ONLY ${tag}`;
  await db.quotaLine.create({ data: { name: line, buyers: [`B${tag}`], devQuota: 1, smsQuota: 0 } });
  const mk = (st: string, over?: boolean) => sample.create({ buyerName: 'BESTSELLER', subBrand: line, styleNo: st, sampleTypes: ['Development'], colors: [{ color: 'Black', qty: 2 }], overQuota: over } as any, as('smerch'));
  await mk(`D1${tag}`);
  await rejects(mk(`D2${tag}`), /quota/);
  await mk(`D2${tag}`, true);
  const q = await pa.queue(as('splan'));
  const mine = q.sample.filter((x) => x.line === line);
  assert.equal(mine.length, 2); assert.ok(mine.every((x) => !x.quota.over), 'nothing is approved yet: there is room for one of them');
  const plan = { activities: { Sewing: { s: '2026-12-01', e: '2026-12-02' } }, plannedDelivery: '2026-12-05' }, [one, two] = mine;
  await sample.approveTna(one.id, plan as any, as('splan'));
  const left = (await pa.queue(as('splan'))).sample.find((x) => x.id === two.id).quota; assert.equal(left.over, true); assert.deepEqual([left.limits[0].used, left.limits[0].quota], [1, 1]);
  await rejects(sample.approveTna(two.id, plan as any, as('splan')), /over its quota/);
  await sample.approveTna(two.id, { ...plan, quotaReason: 'Buyer asked for it' } as any, as('splan'));
  const kept = (await db.sampleOrderSheet.findUnique({ where: { id: two.id } })).quotaNote; assert.equal(kept.reason, 'Buyer asked for it'); assert.equal(kept.by, 'splan');
  assert.equal(q.bulk.length, 0, 'Sample Planning does not see the bulk desk');
});

test('bulk: an order over the quota of its sub-brand needs a reason, one without a sub-brand needs a pick', { skip: !RUN }, async () => {
  const f = await db.factory.findFirst({ where: { code: `F${tag}` } }), name = `Shop ${tag}`, b = await db.buyer.create({ data: { code: `SH${tag}`, name } }), ccd = new Date('2031-05-10T00:00:00Z');
  const line = await quota.add({ name: `Shop Kids ${tag}`, buyer: name, monthQty: 1000 } as any, as('central')); await quota.add({ name: `Shop Men ${tag}`, buyer: name, monthQty: 1000 } as any, as('central'));
  await rejects(quota.add({ name: 'x' } as any, as('merch')), /not allowed/);
  const job = async (n: number, qty: number) => {
    const o = await db.order.create({ data: { jobNo: `${n} ${tag}`, factoryId: f.id, buyerId: b.id, merchandiserId: U.merch.id, totalQty: qty, createdById: U.merch.id, confirmedAt: new Date() } });
    const s = await db.style.create({ data: { orderId: o.id, styleNo: `Q${n}${tag}`, quantity: qty, purchaseOrders: { create: [{ poNumber: `P${n}`, totalQty: qty, ccd }] } } });
    for (const step of ['ORDER', 'CAD', 'IE', 'THREAD', 'FABRIC_SHEET', 'TNA']) await db.merchStep.create({ data: { styleId: s.id, step, status: step === 'FABRIC_SHEET' ? 'SENT' : step === 'TNA' ? 'READY' : 'DONE', data: step === 'FABRIC_SHEET' ? { signedCopy: { by: 'x' } } : undefined } });
    return { id: s.id, jobNo: o.jobNo };
  };
  const no = 100000 + (Date.now() % 800000), first = await job(no, 700), second = await job(no + 1, 500), of = async (id: string) => (await pa.queue(as('central'))).bulk.find((x) => x.styleId === id).quota;
  assert.equal((await of(first.id)).pick, true); await rejects(bulk.approveFabric(first.id, as('central')), /Choose the sub-brand/);
  await quota.pick({ job: first.jobNo, lineId: line.id } as any, as('central')); await quota.pick({ job: second.jobNo, lineId: line.id } as any, as('central'));
  await bulk.approveFabric(first.id, as('central'));
  const check = await of(second.id); assert.equal(check.over, true); assert.deepEqual([check.months[0].month, check.months[0].used, check.months[0].after, check.months[0].quota], ['2031-05', 700, 1200, 1000]);
  await rejects(bulk.approveFabric(second.id, as('central')), /over its quota/);
  // More room in a month: the quota follows the sales target. With both lines at 1,000, a target of 4,000 doubles them.
  const others = (await db.quotaLine.aggregate({ where: { active: true }, _sum: { monthQty: true } }))._sum.monthQty; await quota.setTarget({ month: '2031-05', target: others * 2 } as any, as('central')); assert.equal((await of(second.id)).over, false); await quota.setTarget({ month: '2031-05', target: null } as any, as('central'));
  await bulk.approveFabric(second.id, as('central'), { quotaReason: 'Buyer moved it here' } as any);
  const rows = (await quota.jobs(as('central'), '2031-05')).rows.filter((x) => x.lineId === line.id); assert.deepEqual(rows.map((x) => [x.qty, x.accepted, x.reason]).sort((x, y) => x[0] - y[0]), [[500, true, 'Buyer moved it here'], [700, true, null]]);
  // The merchandiser of the jobs finds them, another merchandiser does not.
  const seen = async (user: any) => (await quota.jobs({ user }, '2031-05')).rows.filter((x) => x.lineId === line.id).length; assert.deepEqual([await seen({ id: U.merch.id, name: 'm', roles: ['MERCH_BULK'] }), await seen({ id: 'someone', name: 'o', roles: ['MERCH_BULK'] })], [2, 0]);
  await quota.projection({ lineId: line.id, month: new Date().toISOString().slice(0, 7), qty: 300 } as any, as('central'));
  const cell = (await quota.report(as('central'))).rows.find((x) => x.id === line.id).months[new Date().toISOString().slice(0, 7)]; assert.deepEqual([cell.projected, cell.typed, cell.quota], [300, true, 1000]);
  await quota.change(line.id, { name: line.name, monthQty: null } as any, as('central')); assert.equal((await db.quotaLine.findUnique({ where: { id: line.id } })).monthQty, null);
});
