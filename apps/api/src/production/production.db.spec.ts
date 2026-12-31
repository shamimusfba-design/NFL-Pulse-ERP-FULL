// @ts-nocheck -- DB integration test
/** Floor ledger on PostgreSQL. Run: PRODUCTION_DB_TEST=1 DATABASE_URL=... npx tsx --test src/production/production.db.spec.ts */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ProductionController } from './production.controller';
import { QualityController } from './quality.controller';

const RUN = !!process.env.PRODUCTION_DB_TEST;
const skip = !RUN;
const tag = Date.now().toString(36).toUpperCase();
const date = '2026-01-05';
let db, api, qc, style, line, order, user, buyer, factory;
const as = (...roles) => ({ user: { id: user.id, name: 'Tester', roles } });
const save = (roles, ...entries) => api.create({ entries: entries.map((e) => ({ date, color: 'Black', styleId: style.id, ...e })) }, as(...roles));
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(JSON.stringify(e.response ?? e.message), re); return true; });
const row = async () => (await api.summary(style.id)).find((r) => r.color === 'Black');

before(async () => {
  if (!RUN) return;
  db = new PrismaClient(); api = new ProductionController(db); qc = new QualityController(db);
  user = await db.user.create({ data: { email: `prod.${tag}@test`, name: 'Tester', passwordHash: 'x' } });
  buyer = await db.buyer.create({ data: { code: `B${tag}`, name: `Buyer ${tag}` } });
  factory = await db.factory.create({ data: { code: `F${tag}`, name: 'Test factory', sections: { create: { code: 'SEW', name: 'Sewing', floors: { create: { code: 'F1', name: 'F1', lines: { create: { code: `L${tag}`, name: `L${tag}` } } } } } } }, include: { sections: { include: { floors: { include: { lines: true } } } } } });
  line = factory.sections[0].floors[0].lines[0];
  order = await db.order.create({ data: { jobNo: `P${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 1000, styles: { create: { styleNo: `S${tag}`, quantity: 1000, breakdowns: { create: [{ color: 'Black', size: 'S', qty: 400 }, { color: 'Black', size: 'M', qty: 600 }] } } } }, include: { styles: true } });
  style = order.styles[0];
});
after(async () => {
  if (!RUN) return;
  await db.productionEntry.deleteMany({ where: { styleId: style.id } }); await db.qualityCheck.deleteMany({ where: { styleId: style.id } });
  await db.auditLog.deleteMany({ where: { userId: user.id } }); await db.order.delete({ where: { id: order.id } }); await db.buyer.delete({ where: { id: buyer.id } });
  await db.factory.delete({ where: { id: factory.id } }); await db.user.delete({ where: { id: user.id } }); await db.$disconnect();
});

test('cut → input → sew → finish → pack → ship, with every balance from the ledger', { skip }, async () => {
  const cut = await save(['CUTTING'], { process: 'CUT', color: 'black', qty: 1090, sizes: { S: 490, M: 600 } });
  assert.match(cut.warnings.join(), /10 pcs over the limit of 1,080 pcs/);
  await save(['CUTTING'], { process: 'INPUT', qty: 500, lineId: line.id });
  await save(['SEWING'], { process: 'SEW', qty: 300, rejectQty: 5, lineId: line.id, hour: 1 });
  await save(['FINISHING'], { process: 'FINISH', qty: 200 }, { process: 'PACK', qty: 150 });
  await save(['SHIPMENT'], { process: 'SHIP', qty: 100, challanNo: 'INV-1' });
  const r = await row();
  assert.deepEqual([r.readyForInput, r.sewingWip, r.packingWip, r.packedStock, r.SHIP, r.orderQty], [590, 195, 150, 50, 100, 1000]);
});

test('impossible entries are refused and nothing is saved', { skip }, async () => {
  const count = await db.productionEntry.count({ where: { styleId: style.id } });
  await refused(save(['SHIPMENT'], { process: 'SHIP', qty: 51, challanNo: 'X' }), /only 50 pcs packed/);
  await refused(save(['CUTTING'], { process: 'SHIP', qty: 1, challanNo: 'X' }), /not allowed/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, color: 'Pink' }), /Colour Pink/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, sizes: { S: 9 } }), /Sizes add up to 9/);
  await refused(save(['CUTTING'], { process: 'CUT', qty: 10, date: '2099-01-01' }), /future/);
  await refused(save(['ADMIN'], { process: 'CUT', qty: 10 }, { process: 'SHIP', qty: 999, challanNo: 'X' }), /Row 2/); // one bad row stops the whole file
  assert.equal(await db.productionEntry.count({ where: { styleId: style.id } }), count);
});

test('two people cannot use the same pieces', { skip }, async () => {
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => save(['SHIPMENT'], { process: 'SHIP', qty: 40, challanNo: 'INV-2' })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1); // 50 packed: only one 40 fits
  assert.equal((await row()).packedStock, 10);
});

test('a reversal keeps the history, and is refused when later steps used the pieces', { skip }, async () => {
  const entries = await api.entries(undefined, undefined, undefined, style.id);
  const find = (p) => entries.find((e) => e.process === p);
  await refused(api.reverse(find('CUT').id, { reason: 'wrong' }, as('CUTTING')), /Later steps/);
  const ship = entries.find((e) => e.process === 'SHIP' && e.qty === 40);
  await api.reverse(ship.id, { reason: 'wrong invoice' }, as('SHIPMENT'));
  await refused(api.reverse(ship.id, { reason: 'again' }, as('SHIPMENT')), /already reversed/);
  assert.equal((await row()).packedStock, 50);
  assert.equal((await api.entries('SHIP', undefined, undefined, style.id)).length, 3);
});

test('a whole challan is reversed together, or not at all', { skip }, async () => {
  const ship = async (challanNo, ...qty) => { await save(['SHIPMENT'], ...qty.map((q) => ({ process: 'SHIP', qty: q, challanNo }))); return (await db.productionEntry.findMany({ where: { styleId: style.id, challanNo, reversalOfId: null } })).map((e) => e.id); };
  const [a, b] = await ship('CH-7', 20, 10), [other] = await ship('CH-8', 5), undo = (id, alsoIds) => api.reverse(id, { reason: 'wrong truck', alsoIds }, as('SHIPMENT'));
  assert.equal((await row()).packedStock, 15);
  await refused(undo(a, [a, b, other]), /one challan/); assert.equal((await row()).packedStock, 15);
  await undo(other); await undo(a, [a, b]); assert.equal((await row()).packedStock, 50);
  const [c, d] = await ship('CH-9', 20, 10); await undo(d); await refused(undo(c, [c, d]), /already reversed/); assert.equal((await row()).packedStock, 30);
  await undo(c); assert.equal((await row()).packedStock, 50);
});

test('import rows find the style by job no., and dry run saves nothing', { skip }, async () => {
  const count = await db.productionEntry.count({ where: { styleId: style.id } });
  const r = await api.create({ dryRun: true, entries: [{ date, process: 'CUT', jobNo: order.jobNo, color: 'Black', qty: 5 }, { date, process: 'CUT', jobNo: 'NOPE', color: 'Black', qty: 5 }] }, as('CUTTING'));
  assert.equal(r.valid, 1); assert.match(r.errors[0], /Row 2: Job NOPE not found/);
  assert.equal(await db.productionEntry.count({ where: { styleId: style.id } }), count);
});

test('DHU and OQL come from their own checks; a voided check leaves both', { skip }, async () => {
  const check = (x) => qc.addCheck({ date, styleId: style.id, lineId: line.id, checkType: 'END_LINE', ...x }, as('QUALITY'));
  await check({ checkedQty: 200, defectiveQty: 8, defects: [{ name: 'Broken stitch', qty: 7 }, { name: 'Oil spot', qty: 3 }] });
  await check({ checkType: 'AUDIT', result: 'PASS', checkedQty: 80, defectiveQty: 2, defects: [{ name: 'Oil spot', qty: 2 }] });
  const wrong = await check({ checkedQty: 10, defectiveQty: 10, defects: [{ name: 'Skip stitch', qty: 10 }] });
  await qc.voidCheck(wrong.id, { reason: 'typed twice' }, as('QUALITY'));
  const q = await qc.quality(date, date);
  assert.deepEqual([q.dhu, q.oql], [5, 2.5]);
  await refused(check({ checkedQty: 5, defectiveQty: 6, defects: [{ name: 'x', qty: 6 }] }), /more than checked/);
  const o = await api.overview(date);
  assert.equal(o.lines.find((l) => l.lineId === line.id).hours[1], 300);
});

test('goods with a failed audit do not ship before a re-audit or a written release', { skip }, async () => {
  const audit = (x) => qc.addCheck({ date, styleId: style.id, checkType: 'AUDIT', color: 'black', checkedQty: 50, ...x }, as('QUALITY'));
  const ship = () => api.create({ dryRun: true, entries: [{ date, process: 'SHIP', styleId: style.id, color: 'Black', qty: 1, challanNo: 'INV-9' }] }, as('SHIPMENT'));
  const state = async () => (await qc.audits()).find((r) => r.styleId === style.id && r.color === 'Black');
  await refused(audit({ result: 'PASS', defectiveQty: 5, defects: [{ name: 'Hole', qty: 5 }] }), /cannot pass/);
  const bad = await audit({ defectiveQty: 5, defects: [{ name: 'Hole', qty: 5 }] });
  assert.deepEqual([bad.result, bad.color], ['FAIL', 'Black']);
  assert.match((await ship()).errors[0], /final audit failed/);
  assert.deepEqual([(await state()).state, (await state()).oql, (await state()).stock], ['FAILED', 10, 50]);

  const refKey = `AUDIT|${bad.id}`, plan = { refKey, cause: 'Old needle', action: 'Change needles, check again', owner: 'Rahim', dueDate: date };
  await qc.saveAction(plan, as('QUALITY'));
  assert.equal((await qc.quality('2026-03-01', '2026-03-01')).actions.filter((x) => x.refKey === refKey).length, 1); // open: shown whatever the dates are
  await qc.saveAction({ ...plan, done: true, doneNote: 'Done' }, as('QUALITY'));
  assert.equal((await qc.quality('2026-03-01', '2026-03-01')).actions.filter((x) => x.refKey === refKey).length, 0);
  await refused(qc.saveAction({ ...plan, refKey: `LINE|2026-02-02|${line.id}` }, as('QUALITY')), /no quality check/);

  await qc.release(bad.id, { reason: 'Buyer QC accepted by mail' }, as('QUALITY'));
  assert.equal((await ship()).errors.length, 0);
  const again = await audit({ defectiveQty: 4, defects: [{ name: 'Hole', qty: 4 }] });
  assert.equal((await ship()).errors.length, 1);
  await audit({ defectiveQty: 0, defects: [] });
  assert.equal((await ship()).errors.length, 0); assert.equal((await state()).state, 'PASSED');
  await refused(qc.release(again.id, { reason: 'x' }, as('SHIPMENT')), /not allowed/);
});

test('an hourly sheet is saved as a whole, and the same hour is not taken twice', { skip }, async () => {
  const r = (x) => ({ date, jobNo: order.jobNo, line: line.code.toLowerCase(), color: 'BLACK', checkType: 'END_LINE', hour: 2, checkedQty: 100, defectiveQty: 2, defects: [{ name: 'Hole', qty: 2 }], ...x });
  const bad = await qc.importChecks({ dryRun: true, checks: [r({}), r({ line: 'nope' }), r({ jobNo: 'nope' }), r({ hour: 2 })] }, as('QUALITY'));
  assert.equal(bad.valid, 1); assert.deepEqual(bad.errors.map((e) => e.slice(0, 6)), ['Row 2:', 'Row 3:', 'Row 4:']);
  assert.equal((await qc.importChecks({ checks: [r({}), r({ hour: 3 })] }, as('QUALITY'))).saved, 2);
  await refused(qc.importChecks({ checks: [r({ hour: 3 })] }, as('QUALITY')), /already entered/);
  const one = await qc.addCheck({ ...r({ hour: 3 }), styleId: style.id, lineId: line.id }, as('QUALITY')); // typed by hand: allowed, with a warning
  assert.match(one.warning, /already entered/);
});

test('limits are changed by the management, the defect list by Quality', { skip }, async () => {
  const old = await db.qualitySetting.findUnique({ where: { id: 'NFL' } });
  try {
    await refused(qc.saveSetting({ dhuLimit: 5 }, as('QUALITY')), /not allowed/);
    await qc.saveSetting({ defects: ['Hole', ' hole ', 'Needle mark'] }, as('QUALITY'));
    await qc.saveSetting({ dhuLimit: 3 }, as('MANAGEMENT'));
    const q = await qc.quality(date, date);
    assert.deepEqual([q.limits, q.defects], [{ dhu: 3, oql: 4.5 }, ['Hole', 'Needle mark']]);
  } finally { await db.qualitySetting.deleteMany({}); if (old) await db.qualitySetting.create({ data: old }); }
});

test('print: goods come back only from the supplier that has them, and the desk shows who holds what', { skip }, async () => {
  const { OutsideController } = await import('./outside.controller'); const out = new OutsideController(db);
  const o = await db.order.create({ data: { jobNo: `PR${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 600, styles: { create: { styleNo: `PR${tag}`, quantity: 600, printEmbType: 'Print', breakdowns: { create: [{ color: 'Red', size: 'S', qty: 600 }] } } } }, include: { styles: true } }), id = o.styles[0].id;
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), P = `Sky ${tag}`, Q = `Star ${tag}`;
  const send = (e) => api.create({ entries: [{ date: today, styleId: id, color: 'Red', ...e }] }, as('PRINTING', 'CUTTING')), read = async (roles = ['PRINTING']) => { const d = await out.outside(as(...roles), 'PRINT', today, today); return { ...d, jobs: d.jobs.filter((j) => j.styleId === id), holding: d.holding.filter((h) => h.styleId === id), flow: d.flow.filter((f) => f.styleId === id) }; };
  try {
    await send({ process: 'CUT', qty: 500 });
    let d = await read(); assert.deepEqual([d.jobs[0].cut, d.jobs[0].toSend, d.jobs[0].needed], [500, 500, true]);
    await send({ process: 'PRINT_SEND', qty: 300, party: P, challanNo: '1', date: '2026-12-01' }); const star = await send({ process: 'PRINT_SEND', qty: 100, party: Q, challanNo: '2' }); assert.deepEqual(star.warnings, []);
    assert.match((await send({ process: 'PRINT_SEND', qty: 10, party: P.toUpperCase(), challanNo: '1' })).warnings.join(), /already entered/);
    await refused(send({ process: 'PRINT_RECEIVE', qty: 150, party: Q, challanNo: '9' }), /Star .* has 100 pcs/);
    await send({ process: 'PRINT_RECEIVE', qty: 200, rejectQty: 5, party: P, challanNo: '8' }); await send({ process: 'PRINT_RECEIVE', qty: 100, party: Q, challanNo: '9' });
    await db.planningRecord.create({ data: { kind: 'SUBCONTRACT', recordKey: `WO${tag}`, styleId: id, updatedById: user.id, data: { workOrderNo: `WO${tag}`, vendorName: P, processType: 'PRINTING', orderQty: 400, sentDate: '2026-12-01', expectedReturnDate: '2026-12-20' } } });
    d = await read(); const sky = d.holding.find((h) => h.party === P);
    assert.deepEqual([sky.out, sky.since, sky.due, sky.workOrderNo], [105, '2026-12-01', '2026-12-20', `WO${tag}`]); assert.equal(d.holding.find((h) => h.party === Q).out, 0); assert.deepEqual([d.jobs[0].toSend, d.jobs[0].out, d.jobs[0].reject], [90, 105, 5]);
    assert.equal(d.flow.reduce((a, f) => a + f.back, 0), 300); assert.deepEqual([d.canSend, d.canReceive, d.canOrder], [true, true, true]); assert.equal((await read(['SEWING'])).canSend, false);
    const pick = (await api.styles(`PR${tag}`, 'PRINT_RECEIVE'))[0]; assert.deepEqual(pick.colors[0].holders.map((h) => h.qty), [105]);
    const sent = await db.productionEntry.findFirst({ where: { styleId: id, party: Q, process: 'PRINT_SEND' } }); await refused(api.reverse(sent.id, { reason: 'x' }, as('CUTTING')), /already returned/);
  } finally { await db.planningRecord.deleteMany({ where: { styleId: id } }); await db.productionEntry.deleteMany({ where: { styleId: id } }); await db.order.delete({ where: { id: o.id } }); }
});

test('a section writes and corrects only its own entries, so it cannot change the status of another one', { skip }, async () => {
  const S = ['CUTTING', 'PRINTING', 'EMBROIDERY', 'SEWING', 'FINISHING', 'SHIPMENT', 'QUALITY', 'PLANNING', 'IE', 'SAMPLE', 'CAD', 'MERCH_BULK', 'MERCH_HEAD', 'MANAGEMENT'], today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const own = { CUT: ['CUTTING'], INPUT: ['CUTTING'], PRINT_SEND: ['CUTTING', 'PRINTING'], PRINT_RECEIVE: ['PRINTING'], EMB_SEND: ['CUTTING', 'EMBROIDERY'], EMB_RECEIVE: ['EMBROIDERY'], SEW: ['SEWING'], FINISH: ['FINISHING'], PACK: ['FINISHING'], SHIP: ['SHIPMENT'] };
  for (const [process, may] of Object.entries(own)) for (const role of S.filter((r) => !may.includes(r))) await refused(api.create({ entries: [{ process, date: today, styleId: style.id, color: 'Black', qty: 1 }], dryRun: true }, as(role)), /not allowed/);
  // The sending has two sections; each corrects only what it sent itself.
  const people = {};
  try {
    for (const code of ['CUTTING', 'PRINTING']) { const role = await db.role.upsert({ where: { code }, update: {}, create: { code, name: code } }); const u = await db.user.create({ data: { email: `${code}.${tag}@own.test`, name: code, passwordHash: 'x', roles: { create: { roleId: role.id } } } }); people[code] = { user: { id: u.id, name: u.name, roles: [code] } }; }
    const o = await db.order.create({ data: { jobNo: `OW${tag}`, buyerId: buyer.id, factoryId: factory.id, createdById: user.id, totalQty: 100, styles: { create: { styleNo: `OW${tag}`, quantity: 100, printEmbType: 'Print', breakdowns: { create: [{ color: 'Red', size: 'S', qty: 100 }] } } } }, include: { styles: true } }), id = o.styles[0].id;
    const add = (who, e) => api.create({ entries: [{ date: today, styleId: id, color: 'Red', party: 'Sky', challanNo: String(e.qty), ...e }] }, people[who]), last = (process) => db.productionEntry.findFirst({ where: { styleId: id, process, reversalOfId: null }, orderBy: { createdAt: 'desc' } });
    try {
      await add('CUTTING', { process: 'CUT', qty: 100, party: undefined }); await refused(api.reverse((await last('CUT')).id, { reason: 'x' }, people.PRINTING), /not allowed/);
      await add('CUTTING', { process: 'PRINT_SEND', qty: 40 }); const cutSent = await last('PRINT_SEND');
      await refused(api.reverse(cutSent.id, { reason: 'x' }, people.PRINTING), /CUTTING entered this/);
      await add('PRINTING', { process: 'PRINT_SEND', qty: 30 }); const printSent = await db.productionEntry.findFirst({ where: { styleId: id, process: 'PRINT_SEND', qty: 30 } });
      await refused(api.reverse(printSent.id, { reason: 'x' }, people.CUTTING), /PRINTING entered this/); await api.reverse(printSent.id, { reason: 'x' }, people.PRINTING); await api.reverse(cutSent.id, { reason: 'x' }, people.CUTTING);
    } finally { await db.productionEntry.deleteMany({ where: { styleId: id } }); await db.order.delete({ where: { id: o.id } }); }
  } finally { for (const p of Object.values(people)) { await db.auditLog.deleteMany({ where: { userId: p.user.id } }); await db.user.delete({ where: { id: p.user.id } }); } }
});
