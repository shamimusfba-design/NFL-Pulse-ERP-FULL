import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRows, taRows } from './job-history.rules';

test('plan against what happened', () => {
  const plan = {
    yarnInhouseDate: '2026-11-01', knittingStart: '2026-11-02', knittingEnd: '2026-11-10T00:00:00.000Z', cuttingStart: '2026-12-01', cuttingEnd: '2026-12-05', sewingStartDate: '2026-12-06', sewingEnd: '2026-12-20', finishingEnd: '2026-12-30', printingEnd: '2026-12-04',
    applicableProcesses: { printing: false }, baselinePlan: { sewingEnd: '2026-12-15', cuttingEnd: '2026-12-05' }, activityTracking: { cutting: { actualFinish: '2026-12-07', delayReason: 'Fabric late' } }, outsideProcesses: { knitting: { outside: true, vendor: 'Mill A' } },
  };
  const rows = taRows(plan, { knitting: { done: true }, cutting: { start: '2026-12-02', finish: '2026-12-09', done: true }, sewing: { start: '2026-12-08', done: false }, exFactory: { start: '2026-12-22', done: false } }, '2026-12-25'), of = (k: string) => rows.find((r) => r.key === k)!;
  assert.deepEqual([of('knitting').done, of('knitting').late, of('knitting').outside], [true, 0, 'Mill A']);
  assert.deepEqual([of('cutting').actualEnd, of('cutting').late, of('cutting').reason, of('cutting').first], ['2026-12-07', 2, 'Fabric late', null]); // the typed date wins
  assert.deepEqual([of('sewing').done, of('sewing').late, of('sewing').first], [false, 5, '2026-12-15']);
  assert.equal(of('finishing').late, 0); assert.equal(of('printing'), undefined); assert.equal(of('exFactory').end, null); assert.equal(of('trims'), undefined);
});
test('early is a minus, nothing planned is an empty list', () => {
  assert.equal(taRows({ cuttingEnd: '2026-12-05' }, { cutting: { start: '2026-12-01', finish: '2026-12-03', done: true } }, '2026-12-25')[0].late, -2);
  assert.deepEqual(taRows(null, {}, '2026-12-25'), []);
});
test('days add up per process, and a reversed day disappears', () => {
  const rows = dayRows([{ date: '2026-12-02', process: 'SEW', qty: 100, reject: 2 }, { date: '2026-12-01', process: 'CUT', qty: 50, reject: 0 }, { date: '2026-12-02', process: 'SEW', qty: 20, reject: 0 }, { date: '2026-12-03', process: 'CUT', qty: 5, reject: 0 }, { date: '2026-12-03', process: 'CUT', qty: -5, reject: 0 }]);
  assert.deepEqual(rows, [{ date: '2026-12-01', reject: 0, CUT: 50 }, { date: '2026-12-02', reject: 2, SEW: 120 }]);
});
