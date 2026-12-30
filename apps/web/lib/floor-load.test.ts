import assert from 'node:assert/strict';
import test from 'node:test';
import { floorLoad, periodCapacity, periods } from './floor-load';
import type { PlanRow } from './planning';

const job = (id: string, ccd: string, orderQty: number, sewn = 0, more = {}) => ({ id, ccd, orderQty, sewn, floor: 'A', factory: 'NFL', ...more }) as unknown as PlanRow;
const none = new Set<string>();

test('periods follow each other without a gap, also over New Year', () => {
  assert.deepEqual(periods('Month', '2026-12-30', 3).map((p) => [p.key, p.from, p.to]), [['2026-12', '2026-12-01', '2026-12-31'], ['2027-01', '2027-01-01', '2027-01-31'], ['2027-02', '2027-02-01', '2027-02-28']]);
  assert.deepEqual(periods('Slot', '2026-12-30', 2).map((p) => [p.from, p.to]), [['2026-12-21', '2026-12-31'], ['2027-01-01', '2027-01-10']]);
  assert.deepEqual(periods('Week', '2026-12-30', 2).map((p) => [p.from, p.to]), [['2026-12-27', '2026-12-31'], ['2027-01-01', '2027-01-02']]);
});
test('pieces of a month are the same by week, slot and month', () => {
  const jobs = [job('a', '2027-02-03', 100), job('b', '2027-02-17', 250, 50), job('c', '2027-02-28', 70), job('d', '2027-02-10', 90, 0, { shipped: true }), job('e', '2027-03-01', 40)];
  const total = (v: 'Week' | 'Slot' | 'Month') => [...floorLoad(jobs, v).values()].reduce((a, b) => a + b, 0);
  assert.equal(floorLoad(jobs, 'Month').get('NFL|A~2027-02'), 370);
  assert.deepEqual([total('Week'), total('Slot'), total('Month')], [410, 410, 410]);
  assert.equal(floorLoad(jobs, 'Month', 'b').get('NFL|A~2027-02'), 170);
});
test('capacity: working days, in the running period from today on', () => {
  const [dec, jan] = periods('Month', '2026-12-30', 2);
  assert.equal(periodCapacity(dec, 100, none, '2026-12-30'), 200);
  assert.equal(periodCapacity(jan, 100, none, '2026-12-30'), 2600); // 31 days, 5 Sundays
  assert.equal(periodCapacity(jan, 100, new Set(['2027-01-04']), '2026-12-30'), 2500);
});
