import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lateAfter, lateBefore, newTrial, placeBars, withTrial } from './gantt';

test('jobs of a line stay in one row and the days with two jobs are marked', () => {
  const bar = (id: string, start: number, finish: number) => ({ id, start: `2027-01-0${start}`, finish: `2027-01-0${finish}` }), place = (...b: ReturnType<typeof bar>[]) => { const p = placeBars(b, (x) => x); return [p.bars.map((x) => [x.row.id, x.at, x.of].join()).join(' '), p.clashes.map((c) => `${c.start.slice(-1)}-${c.finish.slice(-1)}`).join(' ')]; };
  assert.deepEqual(place(bar('b', 5, 8), bar('a', 1, 5), bar('c', 9, 9)), ['a,0,1 b,0,1 c,0,1', '5-5']);
  assert.deepEqual(place(bar('short', 1, 3), bar('long', 1, 6), bar('in', 4, 5)), ['long,0,2 short,1,2 in,0,1', '1-3 4-5']);
  assert.deepEqual(place(bar('a', 1, 4), bar('b', 3, 7), bar('c', 4, 9)), ['a,0,1 b,0,1 c,0,1', '3-7']);
  assert.deepEqual(place(bar('a', 1, 2), bar('b', 3, 4)), ['a,0,1 b,0,1', '']); assert.deepEqual(place(), ['', '']);
});
test('a trial lies over the saved rows and never changes them', () => {
  const rows = [{ styleId: 'a', ganttPlan: { risk: 'CRITICAL', actualQty: 5 } }, { styleId: 'b', ganttPlan: { risk: 'ON_TRACK' } }], t = newTrial();
  assert.equal(withTrial(rows, t), rows);
  t.saved.set('a', rows[0]); t.saved.set('c', { styleId: 'c', ganttPlan: { risk: 'ON_TRACK' } });
  for (const id of ['a', 'c']) t.plans.set(id, { styleId: id, ganttPlan: { risk: 'ON_TRACK', actualQty: 0 }, follow: { days: 0, steps: [] } });
  const seen = withTrial(rows, t); assert.deepEqual(seen.map((r) => [r.styleId, !!r.trial]), [['a', true], ['b', false], ['c', true]]); assert.equal(seen[0].ganttPlan.actualQty, 5);
  assert.equal(rows[0].ganttPlan.risk, 'CRITICAL'); assert.deepEqual([lateBefore(t), lateAfter(t)], [1, 0]);
});
