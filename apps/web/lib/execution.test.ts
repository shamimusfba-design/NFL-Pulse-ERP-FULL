import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutExec, execChoices, ExecRow, leftOf, NO_EXEC, pace, slotOf, slotText, summaries, summary, taState } from './execution';

const T = '2026-12-25';
const row = (x: Partial<ExecRow> = {}): ExecRow => ({ id: 'a', jobNo: '48001', buyer: 'ONLY', merchandiser: 'Rahim', styleNo: 'S1', color: 'Black', item: 'S/J', factory: 'In-house', due: '2026-12-20', order: 100, made: 0, doneOn: null, done: false, day: 0, week: 0, ...x });
test('slots are day 1 to 10, 11 to 20 and the rest of the month', () => {
  assert.deepEqual(['2026-12-01', '2026-12-10', '2026-12-11', '2026-12-20', '2026-12-31', null].map(slotOf), ['2026-12-1', '2026-12-1', '2026-12-2', '2026-12-2', '2026-12-3', 'none']);
  assert.equal(slotText('2026-12-2'), "Dec-2nd'26");
});
test('T&A: complete by the date passes, the date itself is still in time', () => {
  assert.deepEqual([row({ done: true, doneOn: '2026-12-20' }), row({ done: true, doneOn: '2026-12-21' }), row(), row({ due: T }), row({ done: true }), row({ due: null })].map((r) => taState(r, T)), ['PASS', 'LATE_DONE', 'LATE', 'OPEN', 'DONE', 'OPEN']);
});
test('more than ordered on one job does not hide the balance of another', () => {
  const [s] = summaries([row({ made: 150, done: true, doneOn: '2026-12-18' }), row({ id: 'b', made: 40 })], 'slot', T);
  assert.deepEqual([s.id, s.jobs, s.complete, s.open, s.order, s.made, s.left, s.achieved, s.pass, s.late, s.passPct], ['2026-12-2', 2, 1, 1, 200, 190, 60, 70, 1, 1, 50]);
  assert.equal(leftOf(row({ made: 98, done: true })), 0);
});
test('needed a day: all that is due up to the end of this slot, over the days that are left', () => {
  const p = pace([row({ made: 30, week: 70 }), row({ due: '2026-12-31', order: 210 }), row({ due: '2027-01-05', order: 9999 })], T);
  assert.deepEqual([p.end, p.days, p.due, p.need, p.now], ['2026-12-31', 7, 280, 40, 10]);
  assert.equal(pace([row({ due: '2027-01-05', order: 170 })], T, '2027-01-1').need, 10);
});
test('the first view has this month and older open work; the choices follow each other', () => {
  const rows = [row({ due: '2026-10-05', done: true }), row({ due: '2026-10-05', buyer: 'OVS' }), row({ due: '2027-01-02', done: true })];
  assert.equal(cutExec(rows, NO_EXEC, T).length, 2); assert.equal(cutExec(rows, { ...NO_EXEC, period: '2026-10' }, T).length, 2); assert.equal(cutExec(rows, { ...NO_EXEC, period: 'all' }, T).length, 3);
  assert.deepEqual(execChoices(rows, { ...NO_EXEC, period: 'all', slot: '2027-01-1' }, T, 'buyer'), ['ONLY']);
});

test('finished work without a day gives no share in time', () => {
  const line = (id: string, done: boolean, doneOn: string | null) => ({ id, jobNo: id, buyer: 'B', merchandiser: null, styleNo: null, color: null, item: null, factory: null, due: '2026-12-10', order: 100, made: done ? 100 : 0, doneOn, done, day: 0, week: 0 });
  assert.equal(summary('all', [line('a', true, null), line('b', true, null), line('c', false, null)], '2026-12-28').passPct, null);
  assert.equal(summary('all', [line('a', true, '2026-12-09'), line('c', false, null)], '2026-12-28').passPct, 50);
});
