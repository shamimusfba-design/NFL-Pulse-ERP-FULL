import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lateAfter, lateBefore, newTrial, stackBars, withTrial } from './gantt';

test('jobs that share a day on a line go under each other', () => {
  const s = stackBars([{ start: '2027-01-05', finish: '2027-01-08' }, { start: '2027-01-01', finish: '2027-01-05' }, { start: '2027-01-06', finish: '2027-01-06' }, { start: '2027-01-09', finish: '2027-01-10' }]);
  assert.deepEqual(s, { at: [1, 0, 0, 0], rows: 2 }); assert.deepEqual(stackBars([]), { at: [], rows: 1 });
});
test('a trial lies over the saved rows and never changes them', () => {
  const rows = [{ styleId: 'a', ganttPlan: { risk: 'CRITICAL', actualQty: 5 } }, { styleId: 'b', ganttPlan: { risk: 'ON_TRACK' } }], t = newTrial();
  assert.equal(withTrial(rows, t), rows);
  t.saved.set('a', rows[0]); t.saved.set('c', { styleId: 'c', ganttPlan: { risk: 'ON_TRACK' } });
  for (const id of ['a', 'c']) t.plans.set(id, { styleId: id, ganttPlan: { risk: 'ON_TRACK', actualQty: 0 }, follow: { days: 0, steps: [] } });
  const seen = withTrial(rows, t); assert.deepEqual(seen.map((r) => [r.styleId, !!r.trial]), [['a', true], ['b', false], ['c', true]]); assert.equal(seen[0].ganttPlan.actualQty, 5);
  assert.equal(rows[0].ganttPlan.risk, 'CRITICAL'); assert.deepEqual([lateBefore(t), lateAfter(t)], [1, 0]);
});
