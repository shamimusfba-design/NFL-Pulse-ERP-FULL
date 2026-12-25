// @ts-nocheck -- DB integration test
/**
 * Integration test against a real PostgreSQL database (all migrations applied).
 * Run:  DYE_DB_TEST=1 DATABASE_URL=postgresql://... npx tsx --test src/dyeing/dyeing.db.spec.ts
 * Disposable test database only: it loads the 29.09.26 report and writes desk records.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DyeingController } from './dyeing.controller';
import { DyeingDeskController } from './desk.controller';
import { seedDyeingReport } from '../../prisma/dyeing-report-seed';

const RUN = !!process.env.DYE_DB_TEST;
let db: any, api: DyeingController, desk: DyeingDeskController, lines: any[] = [];
const U: Record<string, any> = {};
const as = (k: string) => ({ user: U[k] });
const tag = Date.now().toString(36).toUpperCase();
const day = new Date().toISOString().slice(0, 10);
const fails = async (p: Promise<unknown>, status: number, re: RegExp) => {
  await assert.rejects(p, (e: any) => { assert.equal(e?.status, status); assert.match(JSON.stringify(e?.response ?? e?.message), re); return true; });
};
const ver = async () => (await api.state(as('admin'))).state;

before(async () => {
  if (!RUN) return;
  if (process.env.DYE_TEST_CLIENT) { const { PrismaClient } = require(process.env.DYE_TEST_CLIENT); const { PrismaPg } = require(process.env.DYE_PG_ADAPTER!); db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), errorFormat: 'minimal' }); }
  else { const { PrismaClient } = require('@prisma/client'); db = new PrismaClient(); }
  await db.dyeingChange.deleteMany(); await db.dyeingStateSlice.deleteMany(); await db.dyeingLine.deleteMany();
  const n = await seedDyeingReport(db);
  assert.equal(n, 5581);
  for (const [k, role] of [['admin', 'ADMIN'], ['plan', 'DYEING_PLANNER'], ['greige', 'GREIGE_STORE'], ['dye', 'DYEING'], ['pc', 'PLANNING'], ['dlab', 'DYEING_LAB'], ['lab', 'LAB'], ['fqc', 'FABRIC_FINISHING'], ['merch', 'MERCH_BULK'], ['sew', 'SEWING']]) {
    const u = await db.user.create({ data: { email: `${k}.${tag}@test.local`, name: k, passwordHash: 'x' } }); U[k] = { id: u.id, name: k, roles: [role] };
  }
  api = new DyeingController(db); desk = new DyeingDeskController(db);
});
after(async () => { if (db) await db.$disconnect(); });

test('bootstrap returns all report lines, desk roles and empty slices', { skip: !RUN }, async () => {
  const b = await api.bootstrap(as('plan'));
  lines = b.lines;
  assert.equal(lines.length, 5581);
  assert.deepEqual(b.user.uiRoles, ['Dyeing Planner']);
  assert.equal(b.state.wos.version, 0);
  assert.equal(b.machines.length, 20);
  await fails(api.bootstrap(as('sew')), 403, /no dyeing desk role/);
  // re-running the seed updates in place, no duplicate lines
  await seedDyeingReport(db);
  assert.equal(await db.dyeingLine.count(), 5581);
});

test('work order → approval → board → delivery gates, all persisted', { skip: !RUN }, async () => {
  const L = lines.find((l) => l.j && l.c && !l.it && l.df === 'NFL' && !l.bn && !l.dd && l.rt >= 300 && l.rt < 2000);
  const key = `${L.j}|${L.c}`;
  const wo = { no: 'DWO-26-0001', name: 'test', job: L.b + ' ' + L.j, route: 'In-house', fac: 'NFL', proc: ['fin'], rows: [L.id], kg: L.rt, st: 'Awaiting approval' };

  await fails(api.save(as('greige'), { slices: { wos: { version: 0, data: [wo] } } }), 400, /Dyeing Planner creates/);
  let r = await api.save(as('plan'), { slices: { wos: { version: 0, data: [wo] }, rowWo: { version: 0, data: { [L.id]: wo.no } }, woSeq: { version: 0, data: 1 } } });
  assert.deepEqual(r.versions, { wos: 1, rowWo: 1, woSeq: 1 });

  // two people on version 1: first wins, second gets a conflict
  await api.save(as('pc'), { slices: { wos: { version: 1, data: [{ ...wo, st: 'Approved', apBy: 'Planning & Control' }] } } });
  await fails(api.save(as('plan'), { slices: { wos: { version: 1, data: [{ ...wo, name: 'renamed' }] } } }), 409, /Someone else saved wos/);

  // board: refused until the lab dip is approved
  const batch = { id: 'b1', m: 'MC-06', d: day, kg: 300, parts: [{ i: L.id, kg: 300 }], shade: 'Dark', c: L.c };
  await fails(api.save(as('plan'), { slices: { batches: { version: 0, data: [batch] } } }), 400, /not approved/);
  await fails(api.save(as('dye'), { slices: { labdip: { version: 0, data: { [key]: { st: 'Approved' } } } } }), 400, /Dyeing Lab or Merchandiser/);
  await api.save(as('dlab'), { slices: { labdip: { version: 0, data: { [key]: { st: 'Approved', rd: 1 } } } } });
  await fails(api.save(as('plan'), { slices: { batches: { version: 0, data: [{ ...batch, parts: [{ i: L.id, kg: 950 }] }] } } }), 400, /over the safe load/);
  await api.save(as('plan'), { slices: { batches: { version: 0, data: [{ ...batch, conf: true, card: 'BC-TEST-001' }] }, bcSeq: { version: 0, data: 1 } } });
  await fails(api.save(as('plan'), { slices: { batches: { version: 1, data: [] } } }), 400, /already issued/);

  // daily entries and the delivery gate
  const ent = (list: any[], v: number, who: string) => api.save(as(who), { slices: { ent: { version: v, data: { [L.id]: list } } } });
  const dyed = { t: 'dye', d: day, q: 300, b: 'BC-TEST-001', by: 'Dyeing Production' };
  await fails(ent([dyed], 0, 'greige'), 400, /Dyeing Production/);
  await ent([dyed], 0, 'dye');
  const dlv = { t: 'dlv', d: day, q: 250, by: 'Dyeing Production' };
  await fails(ent([dyed, dlv], 1, 'dye'), 400, /testing lab pass/);
  await api.save(as('lab'), { slices: { tests: { version: 0, data: { [key]: { res: 'Pass', d: day, t: { GSM: 'Pass' } } } } } });
  await fails(ent([dyed, dlv], 1, 'dye'), 400, /final inspection/);
  await api.save(as('fqc'), { slices: { fqc: { version: 0, data: { [key]: { res: 'Pass', d: day, rolls: 12 } } } } });
  await ent([dyed, dlv], 1, 'dye');

  const st = await ver();
  assert.equal(st.ent.data[L.id].length, 2);
  assert.equal(st.wos.data[0].st, 'Approved');
  assert.equal(st.batches.data[0].card, 'BC-TEST-001');
  const log = await api.changes(as('admin'), '50');
  assert.ok(log.length >= 9);
  assert.ok(log.some((c) => c.slice === 'ent' && c.actorName === 'dye'));
});

const release = async (keys: string[]) => { const c = (await ver()).cond; await api.save(as('merch'), { slices: { cond: { version: c.version, data: { ...c.data, ...Object.fromEntries(keys.map((k) => [k, { n: 'Buyer agrees', d: day }])) } } } }); };
const challans = async () => ((await db.storeSlice.findMany({ where: { desk: 'FINISHED', slice: 'ddel' } }))[0]?.data || []) as any[];

test('day sheet: all rows or none, the same sheet twice is one, a delivery waits in the finished store', { skip: !RUN }, async () => {
  const [A, B] = lines.filter((l) => l.c && !l.it && l.rt >= 300 && !l.dt && !l.vt && l.df === 'NFL').slice(-2), sum = async () => Object.values((await ver()).ent.data).flat().length, n = await sum();
  await fails(desk.sheet(as('dye'), { date: day, ref: `r1-${tag}`, rows: [{ lineId: A.id, t: 'dye', q: 200 }, { lineId: B.id, t: 'offer', q: 100 }] }), 400, /not offered yet/);
  assert.equal(await sum(), n);
  await fails(desk.sheet(as('lab'), { date: day, ref: `r1-${tag}`, rows: [{ lineId: A.id, t: 'dye', q: 200 }] }), 400, /Dyeing Production/);
  await release([`${A.j}|${A.c}`]);
  const body = { date: day, ref: `r2-${tag}`, rows: [{ lineId: A.id, t: 'dye', q: 200 }, { lineId: B.id, t: 'dye', q: 250 }, { lineId: A.id, t: 'dlv', q: 150, ch: 'CH-9', body: 120, lrib: 30, sj: 0 }] };
  const r = await desk.sheet(as('dye'), body); assert.equal(r.rows, 3); assert.equal((await desk.sheet(as('dye'), body)).rows, 0); assert.equal(await sum(), n + 3);
  const own = (await ver()).ent.data[A.id], dlv = own.find((e) => e.t === 'dlv'), dye = own.find((e) => e.t === 'dye'), c = (await challans()).find((x) => x.id === `y${dlv.id}`);
  if (!r.lost.length) assert.deepEqual([c.ch, c.body, c.lrib, c.st], ['CH-9', 120, 30, 'Pending']);
  await fails(desk.reverse(as('dye'), dye.id, { reason: 'wrong job' }), 400, /delivery first/);
  await desk.reverse(as('dye'), dlv.id, { reason: 'wrong job' }); assert.equal((await challans()).some((x) => x.id === `y${dlv.id}`), false);
  await desk.reverse(as('dye'), dye.id, { reason: 'wrong job' }); const st = await ver(); assert.equal(st.ent.data[A.id], undefined); assert.equal(st.rev.data[A.id].length, 2);
  await fails(desk.reverse(as('dye'), dye.id, { reason: 'again' }), 404, /not there/);
});

test('batch: dyed in one step, taken back in one step, cancelled only before that', { skip: !RUN }, async () => {
  const L = lines.filter((l) => l.c && !l.it && l.rt >= 300 && l.rt < 2000 && !l.dt && l.df === 'NFL').slice(-3)[0], key = `${L.j}|${L.c}`, dip = (await ver()).labdip;
  await api.save(as('dlab'), { slices: { labdip: { version: dip.version, data: { ...dip.data, [key]: { st: 'Approved', rd: 1 } } } } });
  const b = (await ver()).batches, card = { id: 'b2', m: 'MC-06', d: day, kg: 200, parts: [{ i: L.id, kg: 200 }], shade: 'Dark', c: L.c, conf: true, card: 'BC-TEST-002' };
  await api.save(as('plan'), { slices: { batches: { version: b.version, data: [...b.data, card] } } });
  await desk.dyed(as('dye'), 'b2', { date: day }); let st = await ver(); assert.equal(st.batches.data.find((x) => x.id === 'b2').dn, day); const e = st.ent.data[L.id].find((x) => x.bid === 'b2'); assert.equal(e.q, 200);
  await fails(desk.dyed(as('dye'), 'b2', { date: day }), 400, /already dyed/); await fails(desk.cancel(as('plan'), 'b2', { reason: 'test' }), 400, /already dyed/);
  await desk.reverse(as('dye'), e.id, { reason: 'wrong card' }); st = await ver(); assert.equal(st.batches.data.find((x) => x.id === 'b2').dn, undefined);
  await fails(desk.cancel(as('dye'), 'b2', { reason: 'test' }), 403, /Dyeing Planner/); await desk.cancel(as('plan'), 'b2', { reason: 'test' }); assert.equal((await ver()).batches.data.some((x) => x.id === 'b2'), false);
});

test('two batches of a colour: only the one that passed is delivered; rib of a batch card is kept apart', { skip: !RUN }, async () => {
  const L = lines.filter((l) => l.c && !l.it && l.rb >= 300 && l.rl > 0 && l.rt < 3000 && !l.dt && !l.vt && l.df === 'NFL').slice(-6)[0], key = `${L.j}|${L.c}`, dip = (await ver()).labdip;
  await api.save(as('dlab'), { slices: { labdip: { version: dip.version, data: { ...dip.data, [key]: { st: 'Approved', rd: 1 } } } } });
  const b = (await ver()).batches, card = (id: string) => ({ id, m: 'MC-06', d: day, kg: 100, parts: [{ i: L.id, kg: 100 }], shade: 'Dark', c: L.c, conf: true, card: `BC-${id}` });
  await api.save(as('plan'), { slices: { batches: { version: b.version, data: [...b.data, card('X1'), card('X2')] } } });
  await fails(desk.dyed(as('dye'), 'X1', { date: day, split: [{ lineId: L.id, lrib: 120, sj: 0 }] }), 400, /more than the kg/);
  await desk.dyed(as('dye'), 'X1', { date: day, split: [{ lineId: L.id, lrib: 10, sj: 0 }] }); await desk.dyed(as('dye'), 'X2', { date: day });
  let own = (await ver()).ent.data[L.id]; assert.deepEqual([own[0].body, own[0].lrib, own[1].body], [90, 10, undefined]);
  const t = (await ver()).tests, q = (await ver()).fqc, rec = { [`${key}|BC-X1`]: { res: 'Pass', d: day, b: 'BC-X1' } };
  await api.save(as('lab'), { slices: { tests: { version: t.version, data: { ...t.data, ...rec } } } }); await api.save(as('fqc'), { slices: { fqc: { version: q.version, data: { ...q.data, ...rec } } } });
  const send = (n: number, x: object) => desk.sheet(as('dye'), { date: day, ref: `x${n}-${tag}`, rows: [{ lineId: L.id, t: 'dlv', q: 50, ch: 'CH-X', body: 45, lrib: 5, sj: 0, ...x }] });
  await fails(send(1, {}), 400, /Choose the batch: BC-X1, BC-X2/); await fails(send(2, { b: 'BC-X2' }), 400, /BC-X2 needs testing lab pass/); await send(3, { b: 'BC-X1' });
  own = (await ver()).ent.data[L.id]; const last = own[own.length - 1]; assert.deepEqual([last.b, last.body, last.lrib], ['BC-X1', 45, 5]);
  await fails(desk.reverse(as('dye'), own[0].id, { reason: 'wrong card' }), 400, /delivery first/);
});

test('a new report keeps the line ids and does not count entries twice', { skip: !RUN }, async () => {
  const rows = (await db.dyeingLine.findMany({ orderBy: { sourceRow: 'asc' } })).map((l) => l.data), before = await db.dyeingLine.count(), had = Object.values((await ver()).ent.data).flat().length;
  assert.ok(had > 0);
  const i = rows.findIndex((r) => r.c && !r.it && r.rt > 500 && !r.dt), next = rows.map((r, k) => (k === i ? { ...r, dt: 111 } : r)).concat([{ ...rows[i], j: `T-${tag}` }]);
  const r = await desk.importReport(as('plan'), { date: day, file: 'new.xlsx', lines: next });
  assert.deepEqual([r.added, r.updated, r.removed, r.inReport], [1, 1, 0, had]); assert.equal(await db.dyeingLine.count(), before + 1);
  assert.equal(Object.values((await ver()).ent.data).flat().length, 0);
  const again = await desk.importReport(as('plan'), { date: day, file: 'new.xlsx', lines: next }); assert.deepEqual([again.added, again.updated], [0, 0]);
  await fails(desk.importReport(as('plan'), { date: '2026-01-01', file: 'old.xlsx', lines: next }), 400, /newer/); await fails(desk.importReport(as('dye'), { date: day, file: 'x', lines: next }), 403, /Dyeing Planner/);
  await fails(desk.sheet(as('dye'), { date: day, ref: `r3-${tag}`, rows: [{ lineId: lines[0].id, t: 'dye', q: 1 }] }), 400, /up to that day/);
});
