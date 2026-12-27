import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byDay, bySewingLine, byTable, CuttingData, fabricUse, filterLines, handTone, infoOf, inHand, Job, join, lateJobs, stateOf } from './cutting';
import { NO_FILTER } from './quality';

const job = (o: Partial<Job>): Job => ({ id: 'a|Black', styleId: 'a', jobNo: '100', buyer: 'Only', merchandiser: 'Rana', styleNo: 'S1', item: null, print: false, emb: false, ccd: '2026-12-30', floor: 'Sewing-01', line: 'A1', lineKey: 'NFL|A1', on: [], sewingStart: '2026-12-20', ppMeeting: 'HELD', fabricPct: 100, layPlan: null, kgDz: 2.4, color: 'Black', orderQty: 1000, toCut: 1080, cutPct: 8, cut: 0, input: 0, inCutting: 0, atPrint: 0, atEmb: 0, ready: 0, wip: 0, outSince: null, planned: 0, relaxed: 0, balance: 1080, ...o });
const line = (o = {}) => ({ id: '1', kind: 'CUT' as const, date: '2026-12-24', table: 'T1', styleId: 'a', jobNo: '100', buyer: 'Only', styleNo: 'S1', color: 'Black', qty: 500, fabricIn: false, cut: 0, sewingStart: null, ...o });
const TODAY = '2026-12-24', tables = [{ code: 'T1', floor: 'Sewing-01' }, { code: 'T2', floor: 'Sewing-02' }];

test('a table is late only for a day that has passed', () => {
  const tone = (o: object) => byTable(tables, [line(o)], [], TODAY)[0].tone;
  assert.deepEqual([tone({}), tone({ cut: 100 }), tone({ cut: 500 }), tone({ date: '2026-12-23', cut: 100 })], ['', 'mid', 'done', 'due']);
});
test('pieces cut without a plan or without a table are shown, and do not raise the percentage', () => {
  const t = byTable(tables, [line({ cut: 700 }), line({ id: '2', cut: 0 })], [{ date: TODAY, table: 'T2', styleId: 'a', color: 'Black', qty: 40 }, { date: TODAY, table: null, styleId: 'a', color: 'Black', qty: 60 }], TODAY);
  assert.deepEqual(t.map((x) => [x.code, x.planned, x.cut, x.reached]), [['T1', 1000, 700, 50], ['T2', 0, 40, null], ['', 0, 60, null]]);
});
test('input in hand: under half a day red, under one day amber, no target no colour', () => {
  assert.deepEqual([499, 500, 999, 1000].map((q) => handTone(q, 1000)), ['due', 'mid', 'mid', 'done']); assert.equal(handTone(0, null), ''); assert.equal(inHand(1250, 1000), 1.2); assert.equal(inHand(460, 1000), 0.4); assert.equal(inHand(-5, 1000), 0);
});
test('a sewing line shows what can go in next and is found by its next job too', () => {
  const jobs = [job({ sewingStart: '2026-12-10' }), job({ id: 'b|Navy', styleId: 'b', jobNo: '200', buyer: 'Name It', ready: 300 })];
  const d = { sewing: [{ key: 'NFL|A1', line: 'A1', floor: 'Sewing-01', jobs: [{ styleId: 'c', wip: 400, input: null }, { styleId: 'd', wip: -20, input: null }], target: 1000, targetFrom: 'IE' as const }], jobs, others: {} } as unknown as CuttingData, rows = bySewingLine(d.sewing, jobs), info = infoOf(d);
  assert.deepEqual([rows[0].pieces, rows[0].tone, rows[0].ready, rows[0].next[0].jobNo], [400, 'due', 300, '200']);
  assert.equal(filterLines(rows, info, { ...NO_FILTER, buyer: 'Name It' }).length, 1); assert.equal(filterLines(rows, info, { ...NO_FILTER, buyer: 'Sainsbury' }).length, 0); assert.equal(filterLines(rows, info, { ...NO_FILTER, q: 'a1' }).length, 1);
});
test('late jobs and the state of a job', () => {
  assert.equal(lateJobs([job({}), job({ id: 'x', styleId: 'x', sewingStart: '2026-12-28' }), job({ id: 'y', styleId: 'y', balance: 0 })], TODAY).length, 1);
  assert.deepEqual([job({}), job({ sewingStart: null }), job({ sewingStart: null, cut: 5 }), job({ balance: 0, atPrint: 5 }), job({ balance: 0, inCutting: 5 }), job({ balance: 0 })].map((j) => stateOf(j, TODAY)), ['LATE', 'OPEN', 'PART', 'OUT', 'READY', 'SEWING']);
});
test('fabric used is compared only on pieces that have a weight and a CAD consumption', () => {
  const info = infoOf({ sewing: [], jobs: [job({})], others: {} } as unknown as CuttingData), flow = (o = {}) => ({ date: TODAY, process: 'CUT' as const, styleId: 'a', color: 'Black', sewLine: null, table: 'T2', qty: 600, reject: 0, kg: 126, kgPcs: 600, ...o });
  const rows = byDay(join([flow(), flow({ qty: 100, kg: 0, kgPcs: 0, color: 'BLACK' })], info), join([line()], info));
  assert.deepEqual([rows.length, rows[0].CUT, rows[0].planned, rows[0].tables], [1, 700, 500, ['T2', 'T1']]); assert.equal(byDay(join([flow()], info), join([line({ color: 'ALL' })], info)).length, 1); assert.deepEqual(fabricUse(rows), { kg: 126, perDz: 2.52, over: 5 }); assert.deepEqual(fabricUse([]), { kg: 0, perDz: null, over: null });
});
