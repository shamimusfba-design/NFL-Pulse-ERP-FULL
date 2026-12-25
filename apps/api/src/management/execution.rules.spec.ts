import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progress } from './execution.rules';

test('the day a job was complete, and what the asked day and the week before it made', () => {
  const m = [{ date: '2026-12-10', qty: 500 }, { date: '2026-12-01', qty: 300 }, { date: '2026-12-12', qty: 180 }, { date: '2026-12-15', qty: 40 }];
  assert.deepEqual(progress(m, 1000, 0, '2026-12-12'), { made: 1020, doneOn: '2026-12-12', done: true, day: 180, week: 500 });
  assert.deepEqual(progress([], 100, 100), { made: 100, doneOn: null, done: true, day: 0, week: 0 }); // counted before the ERP: the day is not known
});
test('a correction opens a job again; no order is never complete', () => {
  assert.deepEqual(progress([{ date: '2026-12-01', qty: 100 }, { date: '2026-12-03', qty: -50 }], 100), { made: 50, doneOn: null, done: false, day: 0, week: 0 }); assert.equal(progress([], 0).done, false);
});
