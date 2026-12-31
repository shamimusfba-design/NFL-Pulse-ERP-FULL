// @ts-nocheck -- DB integration test
/** Trims Store on PostgreSQL. It replaces the whole Trims Store, so it refuses to run on a database that has one.
 *  Run: TRIMS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/trims/trims.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { BulkMerchController } from '../merch/bulk-merch.controller';
import { PlanningApprovalsController } from '../planning-approvals/planning-approvals.controller';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangeDto, TrimsController } from './trims.controller';

const skip = !process.env.TRIMS_DB_TEST;
const tag = Date.now().toString(36).toUpperCase();
let db, api, user, rev = 0, seq = 0, mine = false;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const store = () => as('TRIMS_STORE');
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const item = (over = {}) => ({ id: 'A', itemName: 'Zipper - Black', category: 'ZIPPER', unit: 'PCS', consumption: 1, consumptionUnit: 'pc/garment', consumptionSource: 'MERCHANDISER', requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, deliveredQty: 0, rackNo: 'RACK-01A', shelfNo: 'S-01', qualityStatus: 'PASS', supplierName: 'YKK', ...over });
const job = (id, over = {}, items = [item()]) => ({ id, jobNo: `${id}-${tag}`, buyer: 'BUYER', styleNo: 'S', itemDescription: '', orderQty: 100, merchandiser: '', shipmentDate: '2026-12-30', tnaSlot: '', sewingLine: '', requestDate: '', checklistStatus: 'PENDING_REVIEW', items, ...over });
const move = (j, type, qty, over = {}) => ({ id: `m-${tag}-${++seq}`, at: '2020-01-01T00:00:00.000Z', day: '2026-12-01', type, jobId: j.id, itemId: 'A', jobNo: j.jobNo, buyer: j.buyer, itemName: 'Zipper - Black', qty, unit: 'PCS', ref: type === 'RECEIVE' ? 'CH-1' : '', party: '', ...over });
const pass = (j, qty) => { const no = `GP-${tag}-${++seq}`; return { gatePasses: [{ no, jobNo: j.jobNo, buyer: j.buyer, styleNo: 'S', sewingLine: 'L1', issuedAt: '2020-01-01T00:00:00.000Z', lines: [{ itemId: 'A', itemName: 'Zipper - Black', qty, unit: 'PCS', location: '' }] }], movements: [move(j, 'ISSUE', -qty, { ref: no })] }; };
const send = async (over, who = store()) => {
  const r = await api.save({ base: rev, clientRef: `test-${tag}-${++seq}`, kind: 'CHANGE', jobs: [], deletedJobIds: [], racks: [], gatePasses: [], movements: [], ...over }, who);
  rev = r.revision;
  return r;
};
const wipe = async () => { for (const t of ['trimsBuyerItems', 'trimsEdit', 'trimsImport', 'trimsMovement', 'trimsLoan', 'trimsGatePass', 'trimsJob', 'trimsRack', 'trimsChange']) await db[t].deleteMany(); };

before(async () => {
  if (skip) return;
  db = new PrismaClient(); api = new TrimsController(db);
  assert.equal(await db.trimsChange.count(), 0, 'This database already has Trims Store data. Use an empty test database.');
  mine = true;
  user = await db.user.create({ data: { email: `trims.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
});
after(async () => {
  if (skip) return;
  if (mine) { await wipe(); await db.order.deleteMany({ where: { createdById: user.id } }); await db.sampleStyle.deleteMany({ where: { buyer: { code: { contains: tag } } } }); await db.buyer.deleteMany({ where: { code: { contains: tag } } }); await db.factory.deleteMany({ where: { code: { contains: tag } } }); await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.user.delete({ where: { id: user.id } }); }
  await db.$disconnect();
});

test('only the trims store writes; every signed-in user reads', { skip }, async () => {
  await refused(send({ jobs: [job('J1')] }, as('CUTTING')), /not allowed/);
  const r = await api.changes('0', as('CUTTING'));
  assert.deepEqual([r.revision, r.canWrite, r.jobs.length], [0, false, 0]);
});

test('job, receive, issue: another screen gets only what changed', { skip }, async () => {
  const shelf = { rackId: 'RACK-01A', side: 'A', dedicatedBuyer: 'BUYER', zone: 'Z', shelves: [{ shelfNo: 1 }] };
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

test('a changed list of common items reaches every screen and the merchandiser, and a late change is refused', { skip }, async () => {
  const seen = rev, list = (...names) => [{ buyer: 'BUYER', items: names.map((name) => ({ name, unit: 'PCS' })) }];
  await refused(send({ buyerItems: list('Main Label') }, as('MERCHANDISER')), /not allowed/);
  await send({ buyerItems: list('Main Label', 'Carton') });
  assert.deepEqual((await api.changes(String(seen), as('MANAGEMENT'))).buyerItems, list('Main Label', 'Carton'));
  await refused(send({ base: seen, buyerItems: list('Carton') }), /same time/);
  await send({ buyerItems: list('Carton') });
  assert.deepEqual(await api.buyerItems(), list('Carton'));
  assert.deepEqual((await api.changes('0', store())).buyerItems, list('Carton'));
  assert.deepEqual((await api.changes(String(rev), store())).buyerItems, []);
});

test('a fixed place of an item reaches every screen, also when the list is emptied, and a late change is refused', { skip }, async () => {
  const seen = rev, list = (...places) => [{ buyer: 'BUYER', places }], label = { item: 'Main Label', rackNo: 'RACK-01A', shelfNo: 'S-02' };
  await refused(send({ places: list(label) }, as('MERCHANDISER')), /not allowed/);
  await send({ places: [...list(label), { buyer: '', places: [{ ...label, item: 'type:THREAD' }] }] });
  assert.deepEqual((await api.changes(String(seen), as('MANAGEMENT'))).places.map((b) => [b.buyer, b.places.length]).sort(), [['', 1], ['BUYER', 1]]);
  await refused(send({ base: seen, places: list() }), /same time/);
  await send({ places: list() });
  assert.deepEqual((await api.changes('0', store())).places.find((b) => b.buyer === 'BUYER'), { buyer: 'BUYER', places: [] });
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

test('a gate pass is cancelled with its ledger lines, once', { skip }, async () => {
  const j = job('J6', {}, [item({ receivedQty: 50 })]);
  await send({ jobs: [j], movements: [move(j, 'RECEIVE', 50)] });
  const out = job('J6', {}, [item({ receivedQty: 50, deliveredQty: 20 })]), slip = pass(out, 20), no = slip.gatePasses[0].no;
  await send({ jobs: [out], ...slip });
  const undo = () => ({ jobs: [j], cancelledPasses: [{ no, reason: 'Wrong line' }], movements: [move(j, 'CANCEL', 20, { ref: no })] });
  await refused(send({ ...undo(), movements: [move(j, 'CANCEL', 19, { ref: no })], jobs: [job('J6', {}, [item({ receivedQty: 50, deliveredQty: 1 })])] }), /does not match the ledger/);
  const seen = rev;
  await send(undo());
  const r = await api.changes(String(seen), store());
  assert.deepEqual([r.gatePasses[0].no, r.gatePasses[0].cancelReason, r.gatePasses[0].cancelledBy, !!r.gatePasses[0].cancelledAt, r.jobs[0].items[0].deliveredQty], [no, 'Wrong line', 'Tester', true, 0]);
  await refused(send({ cancelledPasses: [{ no, reason: 'Again' }] }), /already cancelled/);
});

test('the trims list goes from merchandising to the store and the receipts come back', { skip }, async () => {
  const merch = new BulkMerchController(db), m = as('MERCH_BULK'), desk = new PlanningApprovalsController(db), p = as('PLANNING');
  const buyer = await db.buyer.create({ data: { name: `Buyer ${tag}`, code: `B${tag}` } }), factory = await db.factory.create({ data: { name: `F ${tag}`, code: `F${tag}` } });
  const no = String(Date.now() % 100000 + 100000);
  const order = await db.order.create({ data: { jobNo: no, factoryId: factory.id, buyerId: buyer.id, totalQty: 1000, createdById: user.id, merchandiserId: user.id, styles: { create: { styleNo: `S-${tag}`, quantity: 1000 } } }, include: { styles: true } });
  const style = order.styles[0].id, tasks = async () => (await db.task.findMany({ where: { orderId: order.id, status: 'PENDING', title: { contains: 'rims ' } } })).map((t) => t.title.split(':')[0]);
  const find = async () => (await api.changes('0', store())).jobs.find((j) => j.jobNo === no);
  const list = (lines) => merch.saveChecklist(style, { lines }, m).then((c) => merch.submitChecklist(style, m).then(() => desk.approveChecklist(style, p)).then(() => c.lines));

  // Planning stands between: the store has nothing before the approval, and a returned list is the merchandiser's again.
  const first = [{ name: 'Main label', spec: 'Woven', unit: 'pcs', perPc: 1, wastePct: 3 }], waits = async () => (await desk.checklists(p)).filter((c) => c.styleId === style).map((c) => c.lines.length), before = (await desk.count(p)).checklist;
  await merch.saveChecklist(style, { lines: first }, m); await refused(desk.approveChecklist(style, p), /No trims checklist/);
  await merch.submitChecklist(style, m); await refused(merch.submitChecklist(style, m), /already with Planning/); await refused(desk.approveChecklist(style, m), /not allowed/);
  assert.deepEqual([await tasks(), await waits(), (await desk.count(p)).checklist - before, await find()], [['Approve trims checklist'], [1], 1, undefined]);
  await desk.returnChecklist(style, { reason: 'Add the poly bag' }, p);
  assert.deepEqual([await tasks(), await waits(), (await merch.detail(style, m)).style.trimsChecklist.returnNote], [['Returned by Planning (trims checklist)'], [], 'Add the poly bag']);
  await merch.submitChecklist(style, m); await merch.saveChecklist(style, { lines: first }, m); // taken back
  assert.deepEqual([await tasks(), await waits()], [[], []]);

  const seen = rev;
  const [label] = await list([{ name: 'Main label', spec: 'Woven', unit: 'pcs', perPc: 1, wastePct: 3 }, { name: 'Poly bag', unit: 'pcs', perPc: 1, wastePct: 0 }]);
  const news = await api.changes(String(seen), store());
  rev = news.revision;
  assert.deepEqual([news.jobs.map((j) => [j.jobNo, j.checklistStatus, j.orderQty]), news.jobs[0].items.map((i) => [i.itemName, i.totalOrderQty])], [[[no, 'PENDING_REVIEW', 1000]], [['Main label - Woven', 1030], ['Poly bag', 1000]]]);
  assert.deepEqual(await tasks(), ['Accept trims list']);

  const save = async (over, moves = []) => { const j = await find(); return send({ jobs: [{ ...j, storeReviewNote: undefined, ...over(j) }], movements: moves }); };
  const wire = (x) => JSON.parse(JSON.stringify(x), (_k, v) => v ?? undefined);
  await save((j) => wire({ ...j, checklistStatus: 'REVIEW_REQUESTED', storeReviewNote: 'Size missing' }));
  assert.deepEqual(await tasks(), ['Trims list sent back']);
  assert.deepEqual([(await merch.detail(style, m)).trimsStore.status, (await merch.detail(style, m)).trimsStore.note], ['REVIEW_REQUESTED', 'Size missing']);
  await refused(send({ deletedJobIds: [(await find()).id] }), /Send the list back/);

  await list([{ id: label.id, name: 'Main label', spec: 'Woven 2 cm', unit: 'pcs', perPc: 1, wastePct: 3 }]);
  rev = (await api.changes('0', store())).revision;
  let j = await find();
  assert.deepEqual([j.checklistStatus, j.items.map((i) => i.itemName)], ['PENDING_REVIEW', ['Main label - Woven 2 cm']]);

  const id = j.items[0].id;
  await save((x) => wire({ ...x, checklistStatus: 'ACCEPTED', items: [{ ...x.items[0], checklistLineId: undefined, receivedQty: 400, qualityStatus: 'PASS' }] }), [move({ ...j, id: j.id }, 'RECEIVE', 400, { itemId: id })]);
  assert.deepEqual(await tasks(), []);
  const seenBy = await merch.detail(style, m), row = (await merch.list(m, no, undefined, undefined, undefined, '1', '1')).rows[0];
  assert.deepEqual([seenBy.style.trimsChecklist.lines.map((l) => [l.receivedQty, l.orderStatus]), row.trims.inHouse, seenBy.trimsStore.inHouse], [[[400, 'ORDERED']], 'PARTLY_RECEIVED', 0]);
  await refused(merch.saveChecklist(style, { lines: [{ name: 'Other', perPc: 1 }] }, m), /already received|already ordered/);
});

test('a checklist keeps colour, measurement, supplier and import mark, and follows the pieces of a colour', { skip }, async () => {
  const merch = new BulkMerchController(db), m = as('MERCH_BULK'), t2 = `C${tag}`;
  const buyer = await db.buyer.create({ data: { name: `Buyer ${t2}`, code: t2 } }), factory = await db.factory.create({ data: { name: `F ${t2}`, code: t2 } }), no = String(Date.now() % 100000 + 300000);
  const row = (color, qty) => ({ color, size: 'M', qty });
  const order = await db.order.create({ data: { jobNo: no, factoryId: factory.id, buyerId: buyer.id, totalQty: 1000, createdById: user.id, merchandiserId: user.id, styles: { create: { styleNo: `S-${t2}`, quantity: 1000, breakdowns: { create: [row('Black', 700), row('White', 300)] } } } }, include: { styles: true } }), style = order.styles[0].id;
  const items = async () => (await api.changes('0', store())).jobs.find((j) => j.jobNo === no).items.map((i) => [i.itemName, i.colour ?? null, i.size ?? null, i.requiredQty, i.totalOrderQty, i.supplierName, i.perPiece ?? null, i.imported]);
  await refused(merch.saveChecklist(style, { lines: [{ name: 'Zipper', perPc: 1, forColour: 'Red' }] }, m), /no colour Red/);
  const { lines } = await merch.saveChecklist(style, { lines: [
    { name: 'Button', colour: 'Horn', size: '18L', supplier: 'Button Co', imported: true, perPc: 5, wastePct: 3 }, { name: 'Zipper', colour: 'White', forColour: 'White', perPc: 1, wastePct: 5 }, { name: 'Carton', perPc: 0, requiredQty: 84 },
  ] }, m);
  assert.deepEqual(lines.map((l) => [l.name, l.colour, l.size, l.supplier, l.imported, Number(l.requiredQty)]), [['Button', 'Horn', '18L', 'Button Co', true, 5150], ['Zipper', 'White', null, null, false, 315], ['Carton', null, null, null, false, 84]]);
  await merch.submitChecklist(style, m); const sent = await new PlanningApprovalsController(db).approveChecklist(style, as('PLANNING')); assert.deepEqual([sent.status, sent.store, sent.list.jobNo, sent.list.lines.map((l) => l.name)], ['READY', true, no, ['Button', 'Zipper', 'Carton']]);
  assert.deepEqual(await items(), [['Button - Horn (18L)', 'Horn', '18L', 5000, 5150, 'Button Co', 5, true], ['Zipper - White', 'White', null, 300, 315, '', 1, false], ['Carton', null, null, 84, 84, '', null, false]]);
  assert.equal((await merch.list(m, no, undefined, undefined, undefined, '1', '1')).rows[0].trims.imported, 1);
  await merch.breakdown(style, { rows: [row('Black', 600), row('White', 400)] }, m);
  assert.deepEqual((await items()).map((i) => i[4]), [5150, 420, 84]);
  rev = (await api.changes('0', store())).revision;
  await db.trimsChecklist.updateMany({ where: { styleId: style }, data: { status: 'DRAFT' } }); // out of the way of the next test
});

test('a store that starts later gets the lists that are waiting', { skip }, async () => {
  await wipe(); rev = 0;
  const row = await db.order.findFirst({ where: { createdById: user.id } });
  const r = await send({ kind: 'RESTORE', jobs: [job('J7', { jobNo: `${row.jobNo} 1st`, buyer: 'X', checklistStatus: 'ACCEPTED' }, [item({ id: 'M', itemName: 'Main Label', receivedQty: 7 })])] });
  assert.deepEqual(r.jobs.map((j) => [j.id, j.checklistStatus, j.items.map((i) => [i.id, i.itemName, i.receivedQty])]), [['J7', 'PENDING_REVIEW', [['M', 'Main label - Woven 2 cm', 7]]]]);
});

test('an issue keeps the receipt it was taken from', { skip }, async () => {
  const stock = (receivedQty, deliveredQty) => job('J20', { checklistStatus: 'ACCEPTED' }, [item({ receivedQty, deliveredQty })]);
  rev = (await api.changes('0', store())).revision;
  await send({ jobs: [stock(0, 0)] });
  const receipt = move(stock(5, 0), 'RECEIVE', 5), slip = pass(stock(5, 5), 5), [line] = slip.movements;
  await send({ jobs: [stock(5, 0)], movements: [receipt] });
  const seen = rev;
  await send({ jobs: [stock(5, 5)], ...slip, movements: [{ ...line, qty: -2, lotId: receipt.id }, { ...line, id: `${line.id}b`, qty: -3 }] });
  assert.deepEqual((await api.changes(String(seen), store())).movements.map((m) => [m.qty, m.lotId ?? null]).sort((a, b) => b[0] - a[0]), [[-2, receipt.id], [-3, null]]);
});

test('the number per piece and the garments of an item are saved, and can be taken away again', { skip }, async () => {
  const j = job('PP', {}, [item({ perPiece: 0.125, pieces: 1200, imported: true, requiredQty: 150, totalOrderQty: 150 })]);
  const got = async () => { const [it] = (await api.changes('0', store())).jobs.find((x) => x.id === 'PP').items; return [it.perPiece, it.pieces, it.imported]; };
  await send({ jobs: [j] });
  assert.deepEqual(await got(), [0.125, 1200, true]);
  await send({ jobs: [job('PP', {}, [item()])] });
  assert.deepEqual(await got(), [undefined, undefined, false]);
});

test('the lots of the workbook stock are saved with the item, and a wrong one is refused', { skip }, async () => {
  const lots = [{ day: '2026-11-02', qty: 30, ref: 'C1' }, { qty: 70 }];
  rev = (await api.changes('0', store())).revision;
  const r = await send({ kind: 'IMPORT', jobs: [job('J21', { checklistStatus: 'ACCEPTED' }, [item({ receivedQty: 100, openingLots: lots })])] });
  assert.deepEqual(r.jobs.find((j) => j.id === 'J21').items[0].openingLots, lots);
  const errors = await validate(plainToInstance(ChangeDto, { base: 0, clientRef: 'x'.repeat(10), kind: 'CHANGE', jobs: [job('J21', {}, [item({ openingLots: [{ day: 'soon', qty: -1 }] })])], deletedJobIds: [], racks: [], gatePasses: [], movements: [] }));
  assert.match(JSON.stringify(errors), /openingLots/);
});

test('one job lends to another: both change in one save, a part comes back, the rest is settled', { skip }, async () => {
  const stock = (receivedQty, loanQty = 0) => [item({ receivedQty, loanQty })], a = job('LA', {}, stock(100)), b = job('LB', { jobNo: `LB-${tag}` }, stock(10));
  await send({ jobs: [a, b], movements: [move(a, 'RECEIVE', 100), move(b, 'RECEIVE', 10)] });
  const loan = { id: `L-${tag}`, day: '2026-12-02', fromJobId: 'LA', fromItemId: 'A', toJobId: 'LB', toItemId: 'A', qty: 20, returnedQty: 0 };
  const both = (x, y) => [{ ...a, items: x }, { ...b, items: y }];
  await refused(send({ jobs: both(stock(100, -20), stock(10, 20)), movements: [move(a, 'LOAN', -20), move(b, 'LOAN', 20)] }), /does not match its loans/);
  await refused(send({ jobs: [both(stock(100, -20))[0]], loans: [loan], movements: [move(a, 'LOAN', -20)] }), /both of its jobs/);
  await send({ jobs: both(stock(100, -20), stock(10, 20)), loans: [loan], movements: [move(a, 'LOAN', -20), move(b, 'LOAN', 20)] });
  const open = await api.loans();
  assert.deepEqual([open.loans.length, open.loans[0].by, open.jobs.length, open.jobs[0].items.length], [1, 'Tester', 2, 1]);
  await send({ jobs: both(stock(100, -15), stock(10, 15)), loans: [{ ...loan, returnedQty: 5, returnedDay: '2026-12-03' }], movements: [move(a, 'LOAN_RETURN', 5), move(b, 'LOAN_RETURN', -5)] });
  await send({ jobs: both(stock(85), stock(25)), loans: [{ ...loan, returnedQty: 5, returnedDay: '2026-12-03', settledDay: '2026-12-04' }] });
  const all = await api.changes('0', store());
  assert.deepEqual([all.loans[0].returnedQty, all.loans[0].settledDay, all.jobs.find((j) => j.id === 'LA').items[0].receivedQty, (await api.loans()).loans.length], [5, '2026-12-04', 85, 0]);
  await refused(send({ deletedJobIds: ['LB'] }), /cannot be deleted/);
});

test('a job is closed with its account; only the head of the store opens it again', { skip }, async () => {
  const j = job('CL', { checklistStatus: 'ACCEPTED' }, [item({ receivedQty: 10 })]);
  await send({ jobs: [j], movements: [move(j, 'RECEIVE', 10)] });
  const lines = [{ itemId: 'A', name: 'Zipper', colour: 'Black', measure: '', unit: 'PCS', required: 100, received: 10, loan: 0, issued: 0, returned: 0, left: 10, counted: 8, rest: 'LEFTOVER', note: 'Lost' }];
  const shut = { ...j, closedAt: '2026-12-05', closing: { lines }, items: [item({ receivedQty: 8, leftoverQty: 8 })] };
  await refused(send({ jobs: [{ ...shut, closing: undefined }], movements: [move(j, 'COUNT', -2, { note: 'Lost' })] }), /not complete/);
  await send({ jobs: [shut], movements: [move(j, 'COUNT', -2, { note: 'Lost' })] });
  const saved = await db.trimsJob.findUnique({ where: { id: 'CL' } });
  assert.deepEqual([saved.closedBy, saved.closing.lines[0].counted], ['Tester', 8]);
  await refused(send({ jobs: [{ ...shut, items: [item({ receivedQty: 9 })] }], movements: [move(j, 'RECEIVE', 1)] }), /is closed/);
  const open = { ...j, items: [item({ receivedQty: 8 })] };
  await refused(send({ jobs: [open] }), /not allowed/);
  await send({ jobs: [open] }, as('TRIMS_HEAD'));
  assert.deepEqual([(await db.trimsJob.findUnique({ where: { id: 'CL' } })).closedAt, await db.auditLog.count({ where: { userId: user.id, action: { startsWith: 'TRIMS_JOB_' }, entityId: 'CL' } })], [null, 2]);
});

test('a wrong receipt is cancelled once, and the old value of a figure is kept', { skip }, async () => {
  const j = (receivedQty, deliveredQty = 0) => job('RV', { checklistStatus: 'ACCEPTED' }, [item({ receivedQty, deliveredQty })]);
  await send({ jobs: [j(0)] });
  const receipt = move(j(0), 'RECEIVE', 50), back = () => move(j(0), 'REVERSAL', -50, { reversesId: receipt.id, note: 'Wrong job' });
  await send({ jobs: [j(50)], movements: [receipt] });
  await refused(send({ jobs: [j(0)], movements: [move(j(0), 'REVERSAL', -50, { reversesId: 'nothing', note: 'x' })] }), /cannot be cancelled/);
  const edit = { id: `e-${tag}`, at: '2020-01-01T00:00:00.000Z', jobId: 'RV', jobNo: j(0).jobNo, buyer: 'BUYER', itemName: '', field: 'Order pcs', from: '100', to: '110', by: 'Somebody else' };
  const r = await send({ jobs: [j(0)], movements: [back()], edits: [edit] });
  assert.deepEqual([r.movements[0].reversesId, r.edits[0].by, r.edits[0].at.toISOString().slice(0, 4) !== '2020'], [receipt.id, 'Tester', true]);
  await refused(send({ jobs: [j(0)], movements: [back()] }), /already cancelled/);
});

test('an import is taken back, the newest first, but no job with entries of its own', { skip }, async () => {
  const imp = (n, id) => send({ kind: 'IMPORT', imported: { file: `${n}.xlsx`, newJobs: 1, changedJobs: 0 }, jobs: [job(id, {}, [item({ receivedQty: 9 })])] });
  const one = (await imp('one', 'I1')).imports[0].id, two = (await imp('two', 'I2')).imports[0];
  assert.deepEqual([two.file, two.jobs, two.by], ['two.xlsx', undefined, 'Tester']);
  const { jobs } = await api.importOf(two.id, store());
  assert.deepEqual([jobs[0].was, jobs[0].now.items[0].receivedQty], [null, 9]);
  await refused(api.importOf(two.id, as('CUTTING')), /not allowed/);
  const takeBack = (id, ids) => send({ kind: 'IMPORT', deletedJobIds: ids, takeBack: { id, reason: 'Wrong file', kept: [] } });
  await refused(takeBack(one, ['I1']), /newer import/);
  await refused(send({ kind: 'IMPORT', deletedJobIds: ['I2'] }), /cannot be deleted/);
  const r = await takeBack(two.id, ['I2']);
  assert.deepEqual([r.deletedJobIds, r.imports[0].reason, r.imports[0].takenBackBy], [['I2'], 'Wrong file', 'Tester']);
  const i1 = (q) => job('I1', {}, [item({ receivedQty: q })]);
  await send({ jobs: [i1(10)], movements: [move(i1(10), 'RECEIVE', 1)] });
  await refused(takeBack(one, ['I1']), /goods were entered/);
});
