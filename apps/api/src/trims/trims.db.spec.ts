// @ts-nocheck -- DB integration test
/** Trims Store on PostgreSQL. It replaces the whole Trims Store, so it refuses to run on a database that has one.
 *  Run: TRIMS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/trims/trims.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { TrimsController } from './trims.controller';

const skip = !process.env.TRIMS_DB_TEST;
const tag = Date.now().toString(36).toUpperCase();
let db, api, user, rev = 0, seq = 0, mine = false;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const store = () => as('TRIMS_STORE');
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const item = (over = {}) => ({ id: 'A', itemName: 'Zipper - Black', category: 'ZIPPER', unit: 'PCS', consumption: 1, consumptionUnit: 'pc/garment', consumptionSource: 'MERCHANDISER', requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, deliveredQty: 0, rackNo: 'RACK-01A', shelfNo: 'S-01', qualityStatus: 'PASS', supplierName: 'YKK', ...over });
const job = (id, over = {}, items = [item()]) => ({ id, jobNo: `${id}-${tag}`, buyer: 'BUYER', styleNo: 'S', itemDescription: '', orderQty: 100, merchandiser: '', shipmentDate: '2026-12-30', tnaSlot: '', sewingLine: '', requestDate: '', checklistStatus: 'PENDING_REVIEW', items, ...over });
const move = (j, type, qty, over = {}) => ({ id: `m-${tag}-${++seq}`, at: '2020-01-01T00:00:00.000Z', day: '2026-12-01', type, jobId: j.id, itemId: 'A', jobNo: j.jobNo, buyer: j.buyer, itemName: 'Zipper - Black', qty, unit: 'PCS', ref: '', party: '', ...over });
const pass = (j, qty) => { const no = `GP-${tag}-${++seq}`; return { gatePasses: [{ no, jobNo: j.jobNo, buyer: j.buyer, styleNo: 'S', sewingLine: 'L1', issuedAt: '2020-01-01T00:00:00.000Z', lines: [{ itemId: 'A', itemName: 'Zipper - Black', qty, unit: 'PCS', location: '' }] }], movements: [move(j, 'ISSUE', -qty, { ref: no })] }; };
const send = async (over, who = store()) => {
  const r = await api.save({ base: rev, clientRef: `test-${tag}-${++seq}`, kind: 'CHANGE', jobs: [], deletedJobIds: [], racks: [], gatePasses: [], movements: [], ...over }, who);
  rev = r.revision;
  return r;
};
const wipe = async () => { for (const t of ['trimsMovement', 'trimsGatePass', 'trimsJob', 'trimsRack', 'trimsChange']) await db[t].deleteMany(); };

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new TrimsController(db);
  assert.equal(await db.trimsChange.count(), 0, 'This database already has Trims Store data. Use an empty test database.');
  mine = true;
  user = await db.user.create({ data: { email: `trims.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
});
after(async () => {
  if (skip) return;
  if (mine) { await wipe(); await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.user.delete({ where: { id: user.id } }); }
  await db.$disconnect();
});

test('only the trims store writes; every signed-in user reads', { skip }, async () => {
  await refused(send({ jobs: [job('J1')] }, as('CUTTING')), /not allowed/);
  const r = await api.changes('0', as('CUTTING'));
  assert.deepEqual([r.revision, r.canWrite, r.jobs.length], [0, false, 0]);
});

test('job, receive, issue: another screen gets only what changed', { skip }, async () => {
  const shelf = { rackId: 'RACK-01A', side: 'A', dedicatedBuyer: 'BUYER', zone: 'Z', shelves: [{ shelfNo: 1, assignedCategory: 'ZIPPER', plannedItems: ['Zipper'] }] };
  await send({ jobs: [job('J1'), job('J2')], racks: [shelf] });
  const seen = rev;
  const j = job('J1', { checklistStatus: 'ACCEPTED', acceptedAt: '2026-12-01' }, [item({ receivedQty: 60.5 })]);
  await send({ jobs: [j], movements: [move(j, 'RECEIVE', 60.5)] });
  const tv = await api.changes(String(seen), as('MANAGEMENT'));
  assert.deepEqual([tv.full, tv.jobs.map((x) => x.id), tv.racks.length, tv.movements.length], [false, ['J1'], 0, 1]);
  assert.deepEqual([tv.jobs[0].items[0].receivedQty, tv.jobs[0].shipmentDate, tv.jobs[0].acceptedBy, tv.movements[0].by], [60.5, '2026-12-30', 'Tester', 'Tester']);
  assert.notEqual(tv.movements[0].at.toISOString().slice(0, 4), '2020'); // the server's clock, not the browser's
  const issued = job('J1', { checklistStatus: 'ACCEPTED' }, [item({ receivedQty: 60.5, deliveredQty: 20 })]);
  await send({ jobs: [issued], ...pass(issued, 20) });
  assert.equal((await api.changes(String(rev), store())).jobs.length, 0);
});

test('stock without a ledger line, or below zero, is refused and nothing is saved', { skip }, async () => {
  const at = rev;
  await refused(send({ jobs: [job('J1', {}, [item({ receivedQty: 90, deliveredQty: 20 })])] }), /does not match the ledger/);
  const over = job('J1', {}, [item({ receivedQty: 60.5, deliveredQty: 70 })]);
  await refused(send({ jobs: [over], ...pass(over, 50) }), /more issued than received/);
  await refused(send({ deletedJobIds: ['J1'] }), /cannot be deleted/);
  await refused(send({ jobs: [{ ...job('J9'), jobNo: job('J2').jobNo.toLowerCase() }] }), /already exists/);
  assert.equal((await api.changes(String(at), store())).revision, at);
});

test('two computers cannot use the same stock', { skip }, async () => {
  const base = rev;
  const issue = () => { const j = job('J1', {}, [item({ receivedQty: 60.5, deliveredQty: 50 })]); return api.save({ base, clientRef: `race-${tag}-${++seq}`, kind: 'CHANGE', jobs: [j], deletedJobIds: [], racks: [], ...pass(j, 30) }, store()); };
  const results = await Promise.allSettled([issue(), issue(), issue()]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.getStatus() === 409));
  // Work on another job does not wait for a reload.
  const r = await api.save({ base, clientRef: `other-${tag}`, kind: 'CHANGE', jobs: [job('J2', { sewingLine: 'L5' })], deletedJobIds: [], racks: [], gatePasses: [], movements: [] }, store());
  assert.deepEqual(r.jobs.map((x) => x.id).sort(), ['J1', 'J2']); // and brings the other computer's work along
  rev = r.revision;
});

test('the same save sent twice is stored once', { skip }, async () => {
  const j = job('J2', {}, [item({ receivedQty: 5 })]);
  const dto = { base: rev, clientRef: `twice-${tag}`, kind: 'CHANGE', jobs: [j], deletedJobIds: [], racks: [], gatePasses: [], movements: [move(j, 'RECEIVE', 5)] };
  await api.save(dto, store());
  const again = await api.save(dto, store());
  assert.equal(again.movements.length, 1);
  assert.equal(await db.trimsMovement.count({ where: { jobId: 'J2' } }), 1);
  rev = again.revision;
});

test('a deleted job disappears everywhere and is not brought back by an old screen', { skip }, async () => {
  await send({ jobs: [job('J3')] });
  const old = rev;
  await send({ deletedJobIds: ['J3'] });
  assert.deepEqual((await api.changes(String(old), store())).deletedJobIds, ['J3']);
  await refused(api.save({ base: old, clientRef: `ghost-${tag}`, kind: 'CHANGE', jobs: [job('J3')], deletedJobIds: [], racks: [], gatePasses: [], movements: [] }, store()), /at the same time/);
});

test('restore: only an admin replaces a store in use; open screens reload all of it', { skip }, async () => {
  const old = rev, j = job('J5', {}, [item({ receivedQty: 9 })]);
  const whole = { kind: 'RESTORE', jobs: [j], movements: [move(j, 'RECEIVE', 9, { by: 'Rahim' }), move(job('GONE'), 'RETURN', -1)] };
  await refused(send(whole), /not allowed/);
  await send(whole, as('ADMIN'));
  const r = await api.changes(String(old), store());
  assert.deepEqual([r.full, r.jobs.map((x) => x.id), r.movements.map((m) => m.by), r.movements[0].at.toISOString().slice(0, 4)], [true, ['J5'], ['Rahim', null], '2020']);
  // A screen that has not seen the restore yet cannot add its old jobs to the new store.
  await refused(api.save({ base: old, clientRef: `late-${tag}`, kind: 'CHANGE', jobs: [job('J1')], deletedJobIds: [], racks: [], gatePasses: [], movements: [] }, store()), /at the same time/);
});
