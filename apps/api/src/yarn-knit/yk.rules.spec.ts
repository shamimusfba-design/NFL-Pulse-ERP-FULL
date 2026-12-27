import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerCode, jobCode, parseCount, countStatus, countOf, yarnNeed, notOrdered, lineIssueCheck, sheetRowCheck, idleClass, requisitionState, receiveCheck, issueCheck, finalKgCheck, productionCheck, schedule, moveInQueue, dayLoad, sameDia, inspectionCheck, qualitySummary } from './yk.rules';

test('codes', () => {
  assert.equal(buyerCode('BS ONS'), 'BS-ONS'); assert.equal(buyerCode('BS- NMT'), 'BS-NMT'); assert.equal(buyerCode('BS ONLY'), 'BS-ONL'); assert.equal(buyerCode('OVS SPA'), 'OVS'); assert.equal(buyerCode('TM LEWIN'), 'TML');
  assert.equal(jobCode('BS ONS', '48283 5TH'), 'BS-ONS 48283 5TH'); assert.equal(jobCode('UTG', 'UT 48906'), 'UT 48906');
  assert.deepEqual(parseCount('34/1 BCI C'), { cnt: '34/1', composition: 'BCI cotton', shade: 'Colour' });
  assert.equal(parseCount('20D').composition, 'Spandex');
});

test('MOQ, pipeline low and urgent need', () => {
  const z = { stock: 0, moq: 0, pipeJob: 0, pipeBase: 0, overdueJob: 0, overdueBase: 0, need: 0 };
  // the minimum is kept twice: 10 t in the store and 10 t on order
  const a = countStatus({ ...z, stock: 4000, moq: 10000, pipeBase: 3000 });
  assert.equal(a.status, 'PIPELINE_LOW'); assert.deepEqual([a.storeGap, a.pipeGap, a.baseShort, a.jobShort], [6000, 7000, 13000, 0]);
  const b = countStatus({ ...z, stock: 4000, moq: 10000, pipeBase: 8000, overdueBase: 5000, need: 2000 });
  assert.deepEqual([b.reserved, b.free, b.jobShort, b.baseShort], [2000, 2000, 0, 10000]); // a late delivery is not bought a second time
  assert.equal(countStatus({ ...z, stock: 4000, moq: 10000, pipeBase: 8000, need: 2000 }).status, 'BELOW_MOQ_COVERED');
  assert.equal(countStatus({ ...z, stock: 12000, moq: 10000 }).status, 'OK'); assert.equal(countStatus({ ...z, stock: 5 }).status, 'NO_MOQ');
  // more than the minimum in the store does not take the place of the pipeline
  assert.deepEqual([12000, 30000].map((stock) => countStatus({ ...z, stock, moq: 10000 }).baseShort), [10000, 10000]); assert.equal(countStatus({ ...z, stock: 12000, moq: 10000, pipeMin: 4000 }).baseShort, 4000);
  // yarn on order for the safety stock does not cover a job, and yarn on order for a job does not fill the safety stock
  const c = countStatus({ ...z, stock: 1000, moq: 500, need: 3000, pipeBase: 5000 }); assert.deepEqual([c.jobShort, c.storeGap], [2000, 500]);
  const d = countStatus({ ...z, stock: 1000, moq: 500, need: 3000, pipeJob: 5000 }); assert.deepEqual([d.jobShort, d.storeGap], [0, 500]);
  // an order with its own requisition does not touch the minimum: its yarn is still to come, or it lies in the store besides
  const order = { ...z, moq: 1000, pipeBase: 1000, need: 400 };
  assert.equal(countStatus({ ...order, stock: 1000, coming: 400 }).baseShort, 0); assert.equal(countStatus({ ...order, stock: 1400, pipeJob: 0 }).baseShort, 0); assert.equal(countStatus({ ...order, stock: 1000 }).baseShort, 400);
  assert.equal(countStatus({ ...order, need: 0, stock: 1400, early: 400 }).baseStock, 1000); // received before the knitting program is made
  assert.equal(idleClass(200), 'DEAD'); assert.equal(idleClass(120), 'SLOW'); assert.equal(idleClass(null), 'NO_DATE');
});

test('yarn count and yarn need of a knitting line', () => {
  const codes = ['30/1 BCI W', '30/1 BCI C', '30/1 ORG W', '20D', '26/1 W'];
  assert.equal(countOf(codes, '30/1 ORG W', 'x'), '30/1 ORG W'); assert.equal(countOf(codes, null, '30/1 bci c'), '30/1 BCI C'); assert.equal(countOf(codes, null, '30S Organic'), '30/1 ORG W');
  assert.equal(countOf(codes, null, '26/1 combed'), '26/1 W'); assert.equal(countOf(codes, null, '20D Lycra'), '20D');
  assert.equal(countOf(codes, null, '30/1 combed'), null); assert.equal(countOf(codes, null, '30/1 BCI'), null); assert.equal(countOf(codes, null, ''), null); // more than one choice: nothing is guessed
  assert.equal(yarnNeed(1000, 200, 300, 0), 500); assert.equal(yarnNeed(1000, 200, 300, 800), 0); assert.equal(yarnNeed(1000, 0, 0, 1050), 0);
  assert.equal(lineIssueCheck(1000, 0, 900, 200), null); assert.match(lineIssueCheck(1000, 0, 900, 250)!, /100 kg more/);
});

test('what is still to order of a requisition', () => {
  const lines = [{ countCode: 'A', kg: 100 }, { countCode: 'B', kg: 50 }];
  assert.deepEqual([...notOrdered(lines, [])], [['A', 100], ['B', 50]]); assert.deepEqual([...notOrdered(lines, [{ countCode: 'A', orderedKg: 60 }, { countCode: 'B', orderedKg: 50, status: 'CANCELLED' }])], [['A', 40], ['B', 50]]);
  assert.deepEqual([...notOrdered(lines, [{ countCode: 'C', orderedKg: 150 }])], []);
});

test('requisition state follows purchase lines', () => {
  assert.equal(requisitionState('WITH_PURCHASE', []), 'WITH_PURCHASE');
  assert.equal(requisitionState('WITH_PURCHASE', [{ orderedKg: 1000, receivedKg: 0 }]), 'ORDERED');
  assert.equal(requisitionState('WITH_PURCHASE', [{ orderedKg: 1000, receivedKg: 400 }]), 'PARTLY_RECEIVED');
  assert.equal(requisitionState('WITH_PURCHASE', [{ orderedKg: 1000, receivedKg: 1000 }]), 'RECEIVED');
  assert.equal(requisitionState('PENDING_STORE', [{ orderedKg: 1, receivedKg: 1 }]), 'PENDING_STORE');
});

test('receive and issue checks', () => {
  assert.equal(receiveCheck(1000, 0, 400), null);
  assert.equal(receiveCheck(1000, 400, 600), null);
  assert.match(receiveCheck(1000, 400, 700)!, /5% over/);
  assert.match(receiveCheck(1000, 1000, 1)!, /fully received/);
  assert.match(issueCheck(300, 'PASSED', 500)!, /Only 300 kg/);
  assert.match(issueCheck(3000, 'HOLD', 500)!, /QC HOLD/);
  assert.equal(issueCheck(3000, 'PASSED', 500), null);
});

test('knitting quantity and production checks', () => {
  assert.match(finalKgCheck(900, 1000)!, /less than finish/); assert.match(finalKgCheck(1600, 1000)!, /50%/); assert.equal(finalKgCheck(1120, 1000), null);
  assert.match(productionCheck(1000, 950, 900, 200, 0)!, /10% over/);
  assert.match(productionCheck(1000, 500, 500, 0, 10)!, /Only 0 kg/);
  assert.equal(productionCheck(1000, 500, 300, 100, 200), null);
});

test('day sheet: rejected fabric is not delivered', () => {
  const none = { knitted: 0, delivered: 0, rejected: 0 };
  assert.equal(sheetRowCheck(1000, none, { knitted: 400, delivered: 380, rejected: 20 }), null);
  assert.match(sheetRowCheck(1000, none, { knitted: 400, delivered: 390, rejected: 20 })!, /Only 380 kg/);
  assert.match(sheetRowCheck(1000, none, { knitted: 10, delivered: 0, rejected: 20 })!, /more than knitted/);
  assert.match(sheetRowCheck(1000, none, { knitted: 1200, delivered: 0, rejected: 0 })!, /10% over/);
});

test('one shift on Sunday', () => {
  const m = [{ id: 'M', capKgDay: 400 }], s = schedule(m, { M: [{ id: 'a', balKg: 800 }, { id: 'b', balKg: 5200 }] }, '2026-10-03'); // a Saturday
  assert.equal(s.a.e, 2.5); assert.equal(s.a.finish, '2026-10-05'); // 400 on Saturday, 200 on Sunday, 200 on Monday
  assert.equal(s.b.e, 16.5); // 13 working days are exactly two weeks
  assert.deepEqual(dayLoad(s, { M: 400 }, '2026-10-04', '2026-10-03').map((x) => x.kg), [200]);
});

test('machine queue schedule, move and day load', () => {
  const machines = [{ id: 'M-01', capKgDay: 400 }, { id: 'M-02', capKgDay: 400 }];
  const q = { 'M-01': [{ id: 'a', balKg: 600 }, { id: 'b', balKg: 400 }], 'M-02': [{ id: 'c', balKg: 200, notBefore: '2026-10-02' }] };
  const s = schedule(machines, q, '2026-09-29');
  assert.equal(s.a.position, 'RUN'); assert.equal(s.b.position, '2'); assert.equal(s.a.e, 1.5); assert.equal(s.b.s, 1.5); assert.equal(s.b.finish, '2026-10-01'); // starts noon 30 Sep, runs one full day
  assert.equal(s.c.start, '2026-10-02');
  const d0 = dayLoad(s, { 'M-01': 400, 'M-02': 400 }, '2026-09-30', '2026-09-29');
  assert.deepEqual(d0.map((x) => [x.id, x.kg]), [['a', 200], ['b', 200]]);
  const moved = moveInQueue(q, s, 'b', 'M-02', { date: '2026-09-29', today: '2026-09-29' });
  assert.deepEqual(moved['M-01'].map((x) => x.id), ['a']); assert.deepEqual(moved['M-02'].map((x) => x.id), ['b', 'c']);
  const end = moveInQueue(q, s, 'a', 'M-02', { date: '2026-10-10', today: '2026-09-29' });
  assert.equal(end['M-02'].find((x) => x.id === 'a')!.notBefore, '2026-10-10');
  assert.throws(() => moveInQueue(q, s, 'zz', 'M-01', { today: '2026-09-29' }));
  assert.equal(sameDia('36X24', '36"24G'), true); assert.equal(sameDia('36X24', '34"24G'), false);
});

test('quality checks and summary', () => {
  assert.match(inspectionCheck(100, 120, 0, 'Hole', 'HOLD')!, /cannot be more/);
  assert.match(inspectionCheck(100, 0, 0, 'Hole', 'HOLD')!, /defect kg/);
  assert.equal(inspectionCheck(100, 5, 0, 'Hole', 'PASS'), null);
  const q = qualitySummary([{ inspectedKg: 1000, defectKg: 10, rejectedKg: 10, decision: 'REJECT', defect: 'Hole' }, { inspectedKg: 500, defectKg: 0, rejectedKg: 0, decision: 'HOLD', defect: 'No defect' }]);
  assert.equal(q.inspectedKg, 1500); assert.equal(q.holdKg, 500); assert.equal(q.rejectionPct, 0.67); assert.deepEqual(q.topDefect, { defect: 'Hole', kg: 10 });
});
