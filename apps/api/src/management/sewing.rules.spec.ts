import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayAfter, sewingFollowUp, workDays } from './sewing.rules';

const closed = new Set(['2026-12-16']);
// 2026-12-13 and 2026-12-20 are Sundays
const job = (more = {}) => ({ orderQty: 5000, sewn: 0, input: 0, ccd: '2026-12-31', start: '2026-12-14', finish: '2026-12-19', dailyTarget: 1000, rate: null, today: '2026-12-18', closed, ...more });

test('Sundays and closed days are not working days', () => {
  assert.equal(workDays('2026-12-12', '2026-12-17', closed), 4);
  assert.equal(dayAfter('2026-12-15', 2, closed), '2026-12-17');
  assert.equal(dayAfter('2026-12-20', 1, closed), '2026-12-21');
});
test('planned pieces count finished days only', () => {
  assert.deepEqual(sewingFollowUp(job({ sewn: 2500, input: 3000 })), { status: 'RUNNING', plannedToDate: 3000, behind: 500, forecast: '2026-12-21' });
  assert.equal(sewingFollowUp(job({ sewn: 1500 })).status, 'BEHIND');
});
test('the forecast follows the real speed and is compared with the closing date', () => {
  const r = sewingFollowUp(job({ sewn: 3000, rate: 200, ccd: '2026-12-25' }));
  assert.equal(r.forecast, '2026-12-29'); assert.equal(r.status, 'LATE');
  assert.equal(sewingFollowUp(job({ sewn: 3000, rate: 200, ccd: null })).status, 'RUNNING');
});
test('jobs that are finished, not planned or not started', () => {
  assert.equal(sewingFollowUp(job({ sewn: 5000 })).status, 'DONE');
  assert.equal(sewingFollowUp(job({ start: null })).status, 'NO_LINE');
  const r = sewingFollowUp(job({ today: '2026-12-10' }));
  assert.equal(r.status, 'TO_START'); assert.equal(r.forecast, '2026-12-19'); // 5 working days from the 14th
  assert.equal(sewingFollowUp(job({ dailyTarget: 0 })).plannedToDate, 3000);
});
