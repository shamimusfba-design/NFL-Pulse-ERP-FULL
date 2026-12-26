import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paperLines, scaleOf, taState, TaRow, totalDays, wordOf } from './tna-view';

const row = (key: string, start: string | null, end: string | null, more: Partial<TaRow> = {}): TaRow => ({ key, label: key, start, end, first: null, actualStart: null, actualEnd: null, done: false, pct: null, late: 0, reason: null, outside: null, ...more });
const T = '2026-12-26';

test('the lines of the paper, in its order, with days, slack and total', () => {
  const rows = [row('dyeing', '2026-12-01', '2026-12-10'), row('testCutting', null, '2026-12-14'), row('cutting', '2026-12-16', '2026-12-17'), row('exFactory', null, '2027-01-10')], l = paperLines(rows), of = (k: string) => l.find((x) => x.key === k)!;
  assert.equal(l.length, 19); // 18 of the paper and the size set the ERP planned
  assert.deepEqual([of('dyeing').days, of('slack').days, of('cutting').days, of('printing').days, of('exFactory').days], [10, 5, 2, null, null]);
  assert.equal(l.findIndex((x) => x.key === 'testCutting') + 1, l.findIndex((x) => x.key === 'pp'));
  assert.equal(totalDays(rows), 41); assert.equal(totalDays([]), null);
});
test('the colour follows the work', () => {
  assert.equal(taState(row('sewing', '2026-12-01', '2026-12-20', { done: true, pct: 100 }), T), 'done');
  assert.equal(taState(row('sewing', '2026-12-01', '2026-12-25', { pct: 90 }), T), 'late');
  assert.equal(taState(row('sewing', '2026-12-20', '2026-12-29', { actualStart: '2026-12-20', pct: 80 }), T), 'run');
  assert.equal(taState(row('sewing', '2026-12-20', '2026-12-29', { actualStart: '2026-12-20', pct: 40 }), T), 'behind');
  assert.equal(taState(row('sewing', '2026-12-20', '2027-01-29'), T), 'behind'); // should have started
  assert.equal(taState(row('sewing', '2026-12-26', '2027-01-29'), T), 'plan');
  assert.equal(taState(row('pp', null, '2026-12-30'), T), 'behind'); assert.equal(taState(row('pp', null, '2027-01-30'), T), 'plan');
});
test('the graph holds every day, and today only while the job is open', () => {
  const s = scaleOf([row('cutting', '2026-12-01', '2026-12-05', { actualStart: '2026-11-29' })], T)!;
  assert.equal(s.from, '2026-11-27'); assert.ok(s.today! > 90 && s.today! < 100); assert.equal(s.months.length, 2); assert.ok(Math.abs(s.months.reduce((a, m) => a + m.width, 0) - 100) < 0.01);
  assert.equal(scaleOf([row('cutting', '2026-12-01', '2026-12-05', { done: true })], T)!.today, null); assert.equal(scaleOf([row('pp', null, null)], T), null);
});
test('the status speaks in the words of the factory', () => {
  assert.equal(wordOf(row('file', null, T)), 'File Due'); assert.equal(wordOf(row('file', null, T, { note: 'Po Sheet Due' })), 'Po Sheet Due'); assert.equal(wordOf(row('trims', null, T, { note: 'Care label due' })), 'Care label due');
  assert.equal(wordOf(row('trims', null, T, { done: true, note: 'Care label due' })), 'Trims In House'); assert.equal(wordOf(row('cutting', null, T, { pct: 4 })), 'Cut Run'); assert.equal(wordOf(row('exFactory', null, T, { done: true })), 'Shipped');
});
