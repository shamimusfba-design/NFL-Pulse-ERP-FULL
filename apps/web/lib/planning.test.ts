import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byStep, byWeek, CapacityData, cells, nextStep, PlanRow, slotDays, stateOf, Step, stepTone, withStep } from './planning';

const today = '2027-01-10'; // a Sunday
const step = (key: string, end: string, more: Partial<Step> = {}): Step => ({ key, start: end, end, done: false, on: null, days: 0, ...more });
const job = (id: string, more: Partial<PlanRow> = {}): PlanRow => ({
  id, orderId: id, jobNo: id, buyer: 'ONLY', styleNo: 'S', item: null, merchandiser: null, ccd: '2027-02-10', orderQty: 1000, stage: 'NOT_STARTED', now: ['File Due'], shipped: false, ta: 'APPROVED', version: 1, slip: 0, exFactory: null, floor: null, lineId: null, lineName: null, planState: null, start: null, finish: null, forecast: null, sewingStatus: 'NO_LINE',
  fabricRequired: 0, fabricDelivered: 0, fabricPct: null, trims: null, cut: 0, input: 0, sewn: 0, packed: 0, ship: 0, steps: [], ...more,
});

test('the state of a job is its worst news', () => {
  const late = [step('knitting', '2027-01-05', { days: 5 })];
  assert.deepEqual([job('a', { ccd: '2027-01-01', slip: 9 }), job('b', { slip: 2, steps: late }), job('c', { steps: late }), job('d', { ta: 'DRAFT' }), job('e', { ta: 'NONE' }), job('f'), job('g', { shipped: true, ccd: '2027-01-01' })].map((j) => stateOf(j, today)), ['PASSED', 'MISS', 'LATE', 'APPROVE', 'NONE', 'OK', 'SHIPPED']);
});

test('late, due and finished steps of every department; jobs past their ship date are left out', () => {
  const jobs = [job('a', { steps: [step('knitting', '2027-01-05', { days: 5 }), step('dyeing', '2027-01-15')] }), job('b', { steps: [step('knitting', '2027-01-08', { done: true, on: '2027-01-09', days: 1 }), step('dyeing', '2027-01-30')] }), job('old', { ccd: '2027-01-02', steps: [step('knitting', '2026-12-01', { days: 40 })] })];
  const [knit, dye] = byStep(jobs, today);
  assert.deepEqual([knit.late, knit.due, knit.worst, knit.tone, knit.dept], [1, 0, 5, 'due', 'Knitting']);
  assert.deepEqual([dye.late, dye.due, dye.open, dye.next, dye.tone], [0, 1, 2, '2027-01-15', 'mid']);
  assert.deepEqual(withStep(jobs, 'dyeing', today).map((x) => x.j.id), ['a', 'b']);
  assert.equal(nextStep(jobs[1])?.key, 'dyeing');
  assert.equal(stepTone(jobs[1].steps[0], today), 'mid'); // done, but late
});

test('shipment weeks start on Monday and show the pieces that are left', () => {
  const rows = byWeek([job('a', { ccd: '2027-01-11', ship: 400, sewn: 1200 }), job('b', { ccd: '2027-01-16', slip: 3 }), job('c', { ccd: '2027-01-18' }), job('old', { ccd: '2027-01-03' })], today);
  assert.deepEqual(rows.map((r) => [r.week, r.jobs, r.left, r.sewn, r.tone]), [['2027-01-10', 2, 1600, 50, 'due'], ['2027-01-17', 1, 1000, 0, 'done']]);
});

test('capacity: all jobs give the load, the filter gives its own part', () => {
  const d = { thresholds: { greenMax: 85, amberMax: 100 }, sections: [{ section: 'sewing', label: 'Sewing', unit: 'PCS', daily: 100, sundayFactor: 0, undated: 0, slots: [{ slot: '2027-02-3', days: 7, capacity: 700 }] }], rows: [{ styleId: 'a', section: 'sewing', slot: '2027-02-3', part: 500 }, { styleId: 'b', section: 'sewing', slot: '2027-02-3', part: 270 }] } as unknown as CapacityData;
  const c = cells(d, new Set(['b'])).get('sewing|2027-02-3')!;
  assert.deepEqual([c.demand, c.pct, c.tone, c.mine, c.jobs], [770, 110, 'due', 270, 1]);
  assert.deepEqual(slotDays('2027-02-3'), { from: '2027-02-21', to: '2027-02-28' });
});
