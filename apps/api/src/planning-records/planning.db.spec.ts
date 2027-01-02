// @ts-nocheck -- DB integration test
/** Planning on PostgreSQL. Run: PLANNING_DB_TEST=1 DATABASE_URL=... npx tsx --test src/planning-records/planning.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PlanningController } from '../planning';
import { PlanningBoardController } from './board.controller';
import { ExecutionController } from '../management/execution.controller';
import { PlanningRecordsController } from './planning-records.controller';
import { subcontractRows } from './subcontract';
import { sewingPlaces } from '../production/places';
import { LinePlanController } from './line-plan.controller';
import { OutsideController } from '../production/outside.controller';
import { BulkMerchController } from '../merch/bulk-merch.controller';
import { SECTIONS } from '../management/execution.rules';

const RUN = !!process.env.PLANNING_DB_TEST, skip = !RUN, tag = Date.now().toString(36).toUpperCase(), ahead = (n) => new Date(Date.now() + 6 * 36e5 + n * 864e5).toISOString().slice(0, 10);
let hadLead, db, plan, board, user, buyer, factory, small, big;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const job = async (jobNo, qty) => (await db.order.create({ data: { jobNo, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: qty, styles: { create: { styleNo: `S${jobNo}`, quantity: qty, purchaseOrders: { create: { poNumber: jobNo, totalQty: qty, ccd: new Date(ahead(400)) } } } } }, include: { styles: true } })).styles[0];
const row = async (s) => (await board.board(as('SEWING'))).jobs.find((j) => j.id === s.id);
const dates = (s, more = {}) => ({ styleId: s.id, cuttingStart: ahead(330), cuttingEnd: ahead(333), fileHandoverDate: ahead(320), trimsInhouseDate: ahead(325), sewingStartDate: ahead(335), sewingEnd: ahead(340), ...more });

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); plan = new PlanningController(db); board = new PlanningBoardController(db);
  hadLead = await db.factorySetting.findUnique({ where: { key: 'taLeadTimes' } });
  user = await db.user.create({ data: { email: `pl.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `P${tag}`, name: `Buyer ${tag}` } }); factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test factory' } });
  small = await job(`P${tag}`, 100); big = await job(`Q${tag}`, 90_000_000);
});
after(async () => {
  if (!RUN) return;
  await db.productionEntry.deleteMany({ where: { styleId: { in: [small.id, big.id] } } }); if (hadLead) await db.factorySetting.upsert({ where: { key: 'taLeadTimes' }, update: { value: hadLead.value }, create: { key: 'taLeadTimes', value: hadLead.value } }); else await db.factorySetting.deleteMany({ where: { key: 'taLeadTimes' } }); await db.auditLog.deleteMany({ where: { userId: user.id } });
  await db.planningRecord.deleteMany({ where: { styleId: { in: [small.id, big.id] } } }); await db.task.deleteMany({ where: { orderId: { in: [small.orderId, big.orderId] } } });
  await db.order.deleteMany({ where: { buyerId: buyer.id } }); await db.buyer.delete({ where: { id: buyer.id } }); await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('all staff read the board, only Planning saves a T&A', { skip }, async () => {
  const b = await board.board(as('SEWING')); assert.equal(b.can, false); assert.equal(b.jobs.find((j) => j.id === small.id).ta, 'NONE');
  await refused(plan.saveTa(small.orderId, { approve: false, styles: [dates(small)] }, as('SEWING')), /Planning access/);
  await refused(plan.saveTa(small.orderId, { approve: false, styles: [dates(small, { cuttingEnd: ahead(320) })] }, as('PLANNING')), /finish/i);
});
test('approval needs the signed copy, a changed date needs a reason', { skip }, async () => {
  await refused(plan.saveTa(small.orderId, { approve: true, styles: [dates(small)] }, as('PLANNING')), /signed paper/);
  await plan.saveTa(small.orderId, { approve: true, signedCopy: true, styles: [dates(small)] }, as('PLANNING'));
  assert.equal((await row(small)).ta, 'APPROVED');
  await refused(plan.saveTa(small.orderId, { approve: true, styles: [dates(small, { sewingEnd: ahead(342) })] }, as('PLANNING')), /reason/);
  await plan.saveTa(small.orderId, { approve: true, replanReason: 'Line full', styles: [dates(small, { sewingEnd: ahead(342) })] }, as('PLANNING'));
  const r = await row(small); assert.equal(r.version, 2); assert.equal(r.steps.find((s) => s.key === 'sewing').end, ahead(342));
});
test('a job over capacity is refused with the slots, and approved only with a reason', { skip }, async () => {
  const body = { approve: true, signedCopy: true, styles: [dates(big)] };
  await refused(plan.saveTa(big.orderId, body, as('PLANNING')), /"code":"CAPACITY".*cutting/i);
  await refused(plan.saveTa(big.orderId, { ...body, capacityOverride: true }, as('PLANNING')), /Write why/);
  await plan.saveTa(big.orderId, { ...body, capacityOverride: true, remarks: 'Subcontract' }, as('PLANNING'));
  const load = await board.load(as('SEWING'), ahead(330).slice(0, 7), '2'), mine = load.rows.filter((r) => r.styleId === big.id && r.section === 'cutting');
  assert.equal(Math.round(mine.reduce((a, r) => a + r.part, 0)), 90_000_000); await refused(board.load(as('SEWING'), 'x'), /one to six/);
});
test('cutting entries close the cutting step on the board', { skip }, async () => {
  assert.equal((await row(small)).steps.find((s) => s.key === 'cutting').done, false);
  await db.productionEntry.create({ data: { entryDate: new Date(ahead(0)), process: 'CUT', styleId: small.id, color: 'Black', qty: 98, createdById: user.id } });
  const s = (await row(small)).steps.find((x) => x.key === 'cutting'); assert.equal(s.done, true); assert.equal(s.on, ahead(0));
});
test('a trial shows the new line plan and saves nothing; keeping it saves the same dates', { skip }, async () => {
  const line = { lineCode: `T${tag}`, factoryCode: 'NCL', floorCode: 'S-01' }, saved = async (s) => (await db.style.findUnique({ where: { id: s.id } })).sourceMetadata.ganttPlan, d = (x) => String(x).slice(0, 10);
  const smv = { smv: 10, manpower: 20, efficiencyPct: 65, learningEfficiencyPct: 55 };
  await refused(plan.ganttUpdate(small.id, { remark: 'x', lineCode: 'NOPE', startDate: ahead(336), onOverlap: 'ALLOW' }, as('SEWING')), /Planning access/);
  // The first plan of both jobs, one after the other on one line.
  await plan.ganttUpdate(small.id, { ...line, ...smv, startDate: ahead(350), onOverlap: 'ALLOW' }, as('PLANNING'));
  await plan.ganttUpdate(big.id, { ...line, ...smv, startDate: ahead(360), finishDate: ahead(362), onOverlap: 'ALLOW' }, as('PLANNING'));
  const before = [await saved(small), await saved(big)]; assert.equal(before[0].dayTargets.reduce((a, b) => a + b, 0), 100);
  const logs = await db.auditLog.count({ where: { userId: user.id } });
  const changes = [{ styleId: small.id, startDate: ahead(360), keepWorkingDays: true, onOverlap: 'PUSH' }, { styleId: small.id, delayReason: 'FABRIC' }];
  const trial = await plan.ganttWhatIf({ changes }, as('PLANNING'));
  assert.equal(trial.kept, false); assert.deepEqual(trial.plans.map((p) => p.styleId).sort(), [small.id, big.id].sort());
  assert.deepEqual([await saved(small), await saved(big)], before); assert.equal(await db.auditLog.count({ where: { userId: user.id } }), logs);
  // The T&A of the job starts sewing earlier, so the trims date follows; cutting is already finished.
  const mine = trial.plans.find((p) => p.styleId === small.id); assert.ok(mine.follow.days > 0); assert.deepEqual(mine.follow.steps.map((s) => s.key), ['trims']);
  const kept = await plan.ganttWhatIf({ changes, keep: true }, as('PLANNING')); assert.equal(kept.kept, true);
  for (const s of [small, big]) { const now = await saved(s), tried = trial.plans.find((p) => p.styleId === s.id).ganttPlan; assert.equal(d(now.startDate), d(tried.startDate)); assert.equal(d(now.finishDate), d(tried.finishDate)); }
  assert.equal((await saved(small)).delayReason, 'FABRIC'); assert.equal((await saved(big)).pushedByStyleId, small.id);
  // One refused change takes the whole trial with it.
  await refused(plan.ganttWhatIf({ keep: true, changes: [{ styleId: small.id, remark: 'half' }, { styleId: big.id, startDate: ahead(360), finishDate: ahead(361) }] }, as('PLANNING')), /GANTT_OVERLAP/);
  assert.notEqual((await saved(small)).remark, 'half');
});
test('a job split over two lines is in the way on both of them', { skip }, async () => {
  const line = (n) => ({ lineCode: `T${n}${tag}`, factoryCode: 'NCL', floorCode: 'S-01' }), days = { startDate: ahead(400), finishDate: ahead(405) };
  const split = (n) => JSON.stringify([{ ...line(n), lineId: `t${n}`, pct: 50 }]), put = (s, dto) => plan.ganttUpdate(s.id, dto, as('PLANNING'));
  await put(big, { ...line(2), ...days, splitPlanJson: '[]', onOverlap: 'ALLOW' });
  // Alone on its first line, but the second line is taken; nothing is saved.
  await refused(put(small, { ...line(1), ...days, splitPlanJson: split(2) }), /GANTT_OVERLAP/);
  await put(small, { ...line(1), ...days, splitPlanJson: '[]' });
  await refused(put(small, { splitPlanJson: split(2) }), /GANTT_OVERLAP/);
  // The part on the second line stops another job from landing there, and is not pushed off by it.
  await put(small, { splitPlanJson: split(3) });
  await refused(put(big, { ...line(3), ...days }), /GANTT_OVERLAP/);
  await refused(put(big, { ...line(3), ...days, onOverlap: 'PUSH' }), /also sews on another line/);
  await put(small, { splitPlanJson: '[]' }); await put(big, { ...line(3), ...days });
});
test('a job that is being sewn is forecast from today with the pieces that are left', { skip }, async () => {
  await db.productionEntry.create({ data: { entryDate: new Date(ahead(-1)), process: 'SEW', styleId: big.id, color: 'Black', qty: 89_998_000, createdById: user.id } });
  const today = new Date(Date.now() + 6 * 36e5).toISOString().slice(0, 10), r = await plan.ganttUpdate(big.id, { startDate: ahead(-30), onOverlap: 'ALLOW' }, as('PLANNING'));
  // 20 people x 8 h x 60 / 10 min x 65% = 624 a day, at full speed after 30 days; half of it, because two jobs share the line.
  assert.deepEqual(r.dayTargets, [...Array(6).fill(312), 128]); assert.equal(r.dayTargetsFrom, today); assert.ok(r.finishDate.slice(0, 10) > today);
});
test('the factory ship date, a cancelled order and the follow-up of one day', { skip }, async () => {
  const one = async (roles = ['SEWING'], day) => (await board.followUp(as(...roles), day)).jobs.find((j) => j.id === big.id), sent = { styleId: big.id, date: ahead(410), reason: 'Fabric delay' };
  await refused(board.shipDate(as('SEWING'), sent), /ship date/i); await refused(board.shipDate(as('PLANNING'), { ...sent, reason: '' }), /reason/);
  await board.shipDate(as('SHIPMENT'), sent); let r = await one(); assert.equal(r.shipPlan.date, ahead(410)); assert.equal(r.ccd, ahead(400)); assert.equal(r.shipPlan.changes[0].by, 'Tester');
  await refused(board.shipDate(as('PLANNING'), { styleId: big.id, cancelled: true, reason: 'x' }), /Cancelling/); await board.shipDate(as('MERCH_HEAD'), { styleId: big.id, cancelled: true, reason: 'Buyer cancelled' });
  assert.equal((await board.board(as('SEWING'))).jobs.some((j) => j.id === big.id), false); r = await one(); assert.equal(r.shipPlan.cancelled, true); assert.equal(r.shipPlan.changes.length, 2);
  await board.shipDate(as('PLANNING'), { ...sent, reason: 'Buyer took it back' }); assert.ok(await row(big));
  const s = (await board.followUp(as('SEWING'), ahead(0))).jobs.find((j) => j.id === small.id); assert.equal(s.day.CUT, 98); assert.equal(s.made.CUT, 98); assert.equal((await board.followUp(as('SEWING'), ahead(-1))).jobs.find((j) => j.id === small.id).day.CUT, undefined);
  await new PlanningRecordsController(db).meeting({ styleId: small.id, meetingDate: ahead(0), bottleneck: 'Print late', decision: 'Second shift', revisedCommitmentDate: ahead(405), actionItems: [] }, as('PLANNING'));
  const m = (await board.followUp(as('SEWING'))).jobs.find((j) => j.id === small.id).shipPlan; assert.deepEqual([m.date, m.reason, m.note], [ahead(405), 'Print late', 'Second shift']);
  await db.productionEntry.create({ data: { entryDate: new Date(ahead(0)), process: 'SHIP', styleId: small.id, color: 'Black', qty: 5, createdById: user.id } });
  await refused(board.shipDate(as('MERCH_HEAD'), { styleId: small.id, cancelled: true, reason: 'x' }), /already shipped/);
});
test('the execution summary reads every section', { skip }, async () => {
  const ex = new ExecutionController(db); for (const s of SECTIONS) assert.ok(Array.isArray((await ex.execution(as('SEWING'), s)).rows), s);
  const c = (await ex.execution(as('SEWING'), 'cutting')).rows.find((r) => r.id === small.id); assert.deepEqual([c.due, c.order, c.made, c.done, c.doneOn, c.day], [ahead(333), 100, 98, true, ahead(0), 98]);
  await refused(ex.execution(as('SEWING'), 'x'), /section/);
});
test('Planning makes the T&A of all jobs without dates, reviews it, and changes the lead times', { skip }, async () => {
  const a = await job(`A${tag}`, 5000), pick = { styleIds: [a.id, small.id] };
  await refused(plan.generatePending(pick, as('SEWING')), /Planning access/);
  // Only the job without dates is made; the one with an approved T&A stays as it is.
  const made = await plan.generatePending(pick, as('PLANNING')); assert.equal(made.made, 1); assert.equal((await row(small)).ta, 'APPROVED');
  let r = await row(a); assert.deepEqual([r.ta, r.auto], ['DRAFT', true]); const end = (k) => r.steps.find((s) => s.key === k).end, gap = (x, y) => (Date.parse(y) - Date.parse(x)) / 864e5;
  assert.ok(end('trims') < end('pp')); assert.ok(gap(end('dyeing'), end('pp')) >= 7); assert.ok(end('exFactory') <= r.ccd);
  assert.equal((await plan.generatePending(pick, as('PLANNING'))).made, 0);
  // Planning looks at it and moves a date: it is no longer waiting for a review.
  const p = (await db.style.findUnique({ where: { id: a.id } })).sourceMetadata.planning, moved = new Date(Date.parse(p.sewingEnd) + 864e5).toISOString().slice(0, 10);
  await plan.saveTa(a.orderId, { approve: false, styles: [{ styleId: a.id, sewingEnd: moved }] }, as('PLANNING')); r = await row(a); assert.equal(!!r.auto, false); assert.equal(end('sewing'), moved);
  const lead = await plan.leadTimes(as('SEWING')); assert.equal(lead.can, false); const table = structuredClone(lead.table);
  await refused(plan.saveLeadTimes({ table }, as('SEWING')), /Planning access/);
  table.days.fabricToPp.shortest[0] = 3; await refused(plan.saveLeadTimes({ table }, as('PLANNING')), /at least 7 days/); table.days.fabricToPp.shortest[0] = 7;
  table.days.sewing.normal[1] = 9; const saved = await plan.saveLeadTimes({ table }, as('PLANNING')); assert.equal(saved.table.days.sewing.normal[1], 9); assert.equal(saved.changed.by, 'Tester');
  const span = (x) => gap(x.sewingStartDate, x.sewingEnd); await plan.generateTa(a.orderId, { styleId: a.id }, as('PLANNING'));
  assert.ok(span((await db.style.findUnique({ where: { id: a.id } })).sourceMetadata.planning) > span(p));
});
test('item, print and embroidery by part: Planning saves, the reports only propose', { skip }, async () => {
  await db.styleBreakdown.createMany({ data: [{ styleId: small.id, color: 'Black', size: 'S', qty: 60 }, { styleId: small.id, color: 'White', size: 'S', qty: 40 }] });
  const s = await db.style.findUnique({ where: { id: small.id } });
  await db.style.update({ where: { id: small.id }, data: { printEmbType: 'Print', printEmbDesc: 'black-60 pcs 2 clr rub print', sourceMetadata: { ...(s.sourceMetadata || {}), item: 'TS', factoryFiles: { printPos: 'Chest,Nk' } } } });
  const read = async () => (await board.parts(as('CUTTING'), small.id)).jobs[0], first = await read();
  // Marked by merchandising, not described yet: empty rows for Planning.
  await db.style.update({ where: { id: big.id }, data: { printEmbType: 'Print + Embroidery', printEmbDesc: null } }); assert.deepEqual((await board.parts(as('PLANNING'), big.id)).jobs[0].rows.map((r) => [r.kind, r.part, r.type]), [['PRINT', '', ''], ['EMB', '', '']]);
  assert.equal((await board.parts(as('CUTTING'), small.id)).can, false); assert.equal(first.item, 'T-shirt'); assert.equal(first.saved, false);
  // Planning chooses the processes; the T&A reads them from the job
  await board.setParts(as('PLANNING'), big.id, { item: 'T-shirt', desc: 'Tee', rows: [{ kind: 'PRINT', part: 'Chest', type: 'Rubber', clr: 2, pcs: 40, colors: [] }], processes: ['YD', 'PEACH', 'SINGEING'] } as any);
  const own = (await board.parts(as('PLANNING'), big.id)).jobs[0] as any; assert.deepEqual(own.processes, ['YD', 'PEACH', 'SINGEING']); assert.equal(own.rows[0].pcs, 40);
  assert.deepEqual((await db.style.findUnique({ where: { id: big.id } })).sourceMetadata.planning.applicableProcesses, { yarnDyeing: true, aop: true, stone: false, wash: false, printing: true, embroidery: false });
  assert.deepEqual(first.rows.map((r) => [r.part, r.type, r.clr, r.colors.join()]), [['Chest', 'Rubber', 2, 'Black'], ['Neck', 'Label', null, '']]);
  const row = { kind: 'PRINT', part: 'Chest', type: 'Rubber', clr: 2, colors: ['Black'] }, body = (...rows) => ({ item: 'T-shirt', desc: 'SS o nk TS', rows });
  await refused(board.setParts(as('MERCH_BULK'), small.id, body(row)), /not allowed/);
  await refused(board.setParts(as('PLANNING'), small.id, body({ ...row, part: 'Knee' })), /choose the part/); await refused(board.setParts(as('PLANNING'), small.id, body({ ...row, type: 'Flat' })), /choose the type/);
  await refused(board.setParts(as('PLANNING'), small.id, body({ ...row, colors: ['Red'] })), /no colour Red/); await refused(board.setParts(as('PLANNING'), small.id, { ...body(row), item: '' }), /Choose the item/);
  const done = await board.setParts(as('PLANNING'), small.id, body(row, { kind: 'EMB', part: 'Both sleeves', type: 'Flat', colors: ['Black', 'White'], note: 'logo' }));
  assert.deepEqual(done, { printEmbType: 'Print + Embroidery', printEmbDesc: 'Black: Chest 2 clr Rubber print; Both sleeves Flat (logo) emb' });
  const after = await read(); assert.equal(after.saved, true); assert.equal(after.desc, 'SS o nk TS'); assert.deepEqual(after.rows[1].colors, []);
  // Printing sees its own part only, and merchandising cannot turn it round.
  await db.productionEntry.create({ data: { styleId: small.id, process: 'CUT', color: 'Black', qty: 1, entryDate: new Date(ahead(0)), createdById: user.id } });
  assert.equal((await new OutsideController(db).outside(as('PRINTING'), 'PRINT')).jobs.find((j) => j.styleId === small.id).artwork, 'Black: Chest 2 clr Rubber print');
  assert.equal((await new OutsideController(db).outside(as('EMBROIDERY'), 'EMB')).jobs.find((j) => j.styleId === small.id).artwork, 'Both sleeves Flat (logo) emb');
  await refused(new BulkMerchController(db).fields(small.id, { printEmbType: 'None' }, as('MERCH_HEAD')), /Ask Planning/);
  // Two prints on one part, a third on another part, and two embroideries.
  await board.setParts(as('PLANNING'), small.id, body(row, row, { kind: 'PRINT', part: 'Neck', type: 'Label', colors: [] }, { kind: 'EMB', part: 'Back', type: 'Sequin', colors: [] }, { kind: 'EMB', part: 'Back', type: 'Hand sewing', colors: [] }));
  const many = await read(); assert.equal(many.rows.length, 5); assert.equal((await db.style.findUnique({ where: { id: small.id } })).printEmbDesc, 'Black: Chest 2 clr Rubber, 2 clr Rubber print; Neck Label print; Back Sequin, Hand sewing emb');
  assert.deepEqual(await board.setParts(as('PLANNING'), small.id, body()), { printEmbType: 'None', printEmbDesc: null });
});
test('the capacity plan moves a job inside its ship date, and gives a part outside', { skip }, async () => {
  const j = await job(`M${tag}`, 1000), move = (b, ...r) => plan.capacityMove({ styleId: j.id, section: 'cutting', reason: 'Over capacity', ...b }, as(...(r.length ? r : ['PLANNING']))), read = async () => (await db.style.findUnique({ where: { id: j.id } })).sourceMetadata.planning;
  await plan.saveTa(j.orderId, { approve: true, signedCopy: true, capacityOverride: true, remarks: 'Test', styles: [dates(j)] }, as('PLANNING'));
  await refused(move({ start: ahead(331), end: ahead(334) }, 'CUTTING'), /Planning access/);
  await refused(move({ start: ahead(331), end: ahead(334), reason: ' ' }), /reason/);
  await refused(move({ start: ahead(398), end: ahead(401) }), /after the ship date/);
  await refused(move({ start: ahead(-3), end: ahead(2) }), /already passed/);
  await refused(move({}), /Nothing is changed/);
  await refused(move({ section: 'knitting', start: ahead(331), end: ahead(334) }), /section planner/); await refused(move({ section: 'dyeing', outside: { qty: 10 } }), /section planner/);
  await move({ start: ahead(331), end: ahead(334) });
  let p = await read(); assert.deepEqual([p.cuttingStart.slice(0, 10), p.cuttingEnd.slice(0, 10), p.taStatus, p.taVersion, p.replanHistory[0].reason, p.baselinePlan.cuttingEnd.slice(0, 10)], [ahead(331), ahead(334), 'APPROVED', 2, 'Over capacity', ahead(333)]);
  await refused(move({ outside: { qty: 1001, from: ahead(331), to: ahead(334) } }), /only 1,000 pcs/);
  await refused(move({ outside: { qty: 300 } }), /Give the day/);
  await move({ outside: { qty: 300, vendor: 'Outside Ltd', from: ahead(331), to: ahead(336) } });
  const load = await board.load(as('PLANNING'), ahead(330).slice(0, 7), '2'), part = (out) => Math.round(load.rows.filter((r) => r.styleId === j.id && r.section === 'cutting' && !!r.out === out).reduce((a, r) => a + r.part, 0));
  assert.deepEqual([part(false), part(true)], [700, 300]);
  const asked = async () => (await subcontractRows(db, ahead(0))).filter((r) => r.styleId === j.id).map((r) => [r.processType, r.vendorName, r.orderQty, r.status]), tasks = () => db.task.count({ where: { entityId: j.id, title: { startsWith: 'Work order for outside cutting' }, status: 'PENDING' } });
  assert.deepEqual(await asked(), [['CUTTING', 'Outside Ltd', 300, 'NO_WORK_ORDER']]); assert.equal(await tasks(), 1);
  await move({ outside: { qty: 400, vendor: 'Outside Ltd', from: ahead(331), to: ahead(336) } }); assert.equal(await tasks(), 1);
  await move({ outside: { qty: 0 } }); assert.deepEqual(await asked(), []); assert.equal(await tasks(), 0);
  await db.task.deleteMany({ where: { orderId: j.orderId } });
});
test('a floor never runs more machines than Planning wrote for it', { skip }, async () => {
  const lines = [...(await sewingPlaces(db)).by.values()], one = lines[0], two = lines.find((l) => l.floor === one.floor && l.factory === one.factory && l.key !== one.key), floor = `${one.factory}|${one.floor}`;
  const a = await job(`FA${tag}`, 1000), b = await job(`FB${tag}`, 1000), put = (j, line, n, start = ahead(360)) => plan.ganttUpdate(j.id, { lineId: line.ids[0], lineCode: line.line, factoryCode: line.factory, startDate: start, machineQty: n, smv: 10, manpower: n, efficiencyPct: 60 }, as('PLANNING'));
  for (const j of [a, b]) await plan.saveTa(j.orderId, { approve: true, signedCopy: true, capacityOverride: true, remarks: 'Test', styles: [dates(j)] }, as('PLANNING'));
  await refused(plan.setFloorLimit({ floor, machines: 30 }, as('SEWING')), /Planning access/); await refused(plan.setFloorLimit({ floor: 'NFL|Nowhere', machines: 30 }, as('PLANNING')), /Choose the sewing floor/);
  await put(a, one, 25); await put(b, two, 10); // no figure yet: nothing is refused
  await plan.setFloorLimit({ floor, machines: 30 }, as('PLANNING')); assert.equal((await plan.floorLimits())[floor], 30);
  await put(b, two, 5); await refused(put(b, two, 10), /35 machines on .*, the floor can run 30/); await put(b, two, 10, ahead(380));
  await plan.ganttApprove({ styleIds: [a.id, b.id] }, as('PLANNING'));
});
test('a plan of the sheet gets the days its pieces need, on each line, once; the watch finds the same item beside free days', { skip }, async () => {
  const all = [...(await sewingPlaces(db)).by.values()], lines = all.filter((l) => l.factory === all[0].factory), [l1, l2, l3] = lines, code = (l) => ({ factoryCode: l.factory, lineCode: l.line });
  const sheet = (l, from, to, more = {}) => ({ ...code(l), startDate: ahead(from), finishDate: ahead(to), fromLinePlan: true, smv: 10, manpower: 20, efficiencyPct: 60, totalHours: 10, ...more }), desk = new LinePlanController(db);
  const mk = async (no, g, type) => { const j = await job(`${no}${tag}`, 7200); await db.style.update({ where: { id: j.id }, data: { planningItemDesc: type, sourceMetadata: { ganttPlan: g } } }); return j; }, saved = async (j) => (await db.style.findUnique({ where: { id: j.id } })).sourceMetadata.ganttPlan, d = (x) => String(x).slice(0, 10);
  // 20 people x 10 hours x 60 min x 60% / SMV 10 = 720 pieces a day.
  const one = await mk('W1', sheet(l1, 200, 230), 'T-Shirt'), two = await mk('W2', sheet(l1, 200, 230, { splitPlan: [{ ...code(l2), pct: 50 }], lineDates: { [`${l1.factory}|${l1.line}`]: [ahead(240), ahead(260)], [`${l2.factory}|${l2.line}`]: [ahead(210), ahead(230)] } }), 'Polo Shirt'), hand = await mk('W3', sheet(l3, 200, 230, { reviewedAt: new Date().toISOString() }), 'Polo Shirt');
  await refused(plan.ganttFit(as('SEWING')), /Planning access/); await plan.ganttFit(as('PLANNING'));
  const a = await saved(one), b = await saved(two), run = (from, to) => { let n = 0; for (let i = from; i <= to; i++) if (new Date(ahead(i)).getUTCDay()) n++; return n; }, at = (x) => Math.round((Date.parse(x) - Date.parse(ahead(0))) / 864e5);
  assert.equal(a.dailyTarget, 720); assert.equal(a.sheetFinish, ahead(230)); assert.ok(run(200, at(d(a.finishDate))) >= 10 && at(d(a.finishDate)) <= 214);
  const [s1, e1] = b.lineDates[`${l1.factory}|${l1.line}`.toUpperCase()], [s2, e2] = b.lineDates[`${l2.factory}|${l2.line}`.toUpperCase()]; assert.deepEqual([s1, s2], [ahead(240), ahead(210)]); assert.ok(at(e1) < 250 && at(e2) < 220); assert.deepEqual([d(b.startDate), d(b.finishDate)], [s2, e1]);
  assert.equal(d((await saved(hand)).finishDate), ahead(230)); await plan.ganttFit(as('PLANNING')); assert.deepEqual(await saved(one), a);
  // A job put beside the split one on its second line makes it longer there only.
  const guest = await mk('W5', {}, 'T-Shirt'); await db.style.update({ where: { id: guest.id }, data: { sourceMetadata: { planning: { taStatus: 'APPROVED' } } } }); await plan.ganttUpdate(guest.id, { ...code(l2), smv: 10, manpower: 20, efficiencyPct: 60, startDate: ahead(210), finishDate: ahead(212), onOverlap: 'ALLOW' }, as('PLANNING'));
  const c = await saved(two), k1 = `${l1.factory}|${l1.line}`.toUpperCase(), k2 = `${l2.factory}|${l2.line}`.toUpperCase(); assert.deepEqual(c.lineDates[k1], [s1, e1]); assert.ok(c.lineDates[k2][1] > e2); assert.equal(d(c.finishDate), e1);
  // A T-shirt between two polos: the line with a T-shirt and free days is better.
  const w = async () => (await desk.watch(as('PLANNING'))).better.filter((x) => x.row.jobNo.endsWith(tag));
  await db.style.update({ where: { id: guest.id }, data: { sourceMetadata: {} } });
  const g = (l, from, to) => ({ ...sheet(l, from, to), sheetFinish: ahead(to) });
  for (const [j, p] of [[one, g(l1, 100, 110)], [two, g(l1, 120, 130)], [hand, g(l2, 100, 110)]]) await db.style.update({ where: { id: j.id }, data: { sourceMetadata: { ganttPlan: p } } });
  const tee = await mk('W4', g(l2, 111, 119), 'T-Shirt'); const got = await w(); assert.ok(got.some((x) => x.row.jobNo === `W4${tag}` && x.lineId === l1.ids[0] && x.beside === `W1${tag}`), JSON.stringify(got.map((x) => [x.row.jobNo, x.line, x.start, x.beside])));
  await refused(desk.watch({ user: { id: user.id, name: 'x', roles: [] } }), /./); await db.style.updateMany({ where: { id: { in: [one.id, two.id, hand.id, tee.id, guest.id] } }, data: { sourceMetadata: {} } });
});
