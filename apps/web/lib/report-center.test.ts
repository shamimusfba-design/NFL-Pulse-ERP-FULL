import assert from 'node:assert/strict';
import { test } from 'node:test';
import { before, change, isOver, per, Report, roll, share, show, slotsOf, spanOf, step, sum, totalOf, valueOf, workingDays } from './report-center';
import { reportBook } from './report-xlsx';

test('a week runs from Monday to Sunday, a month is the calendar month', () => {
  assert.deepEqual(spanOf('week', '2026-12-25'), { from: '2026-12-21', to: '2026-12-27' }); assert.deepEqual(spanOf('week', '2026-12-27'), { from: '2026-12-21', to: '2026-12-27' });
  assert.deepEqual(spanOf('month', '2028-02-10'), { from: '2028-02-01', to: '2028-02-29' }); assert.equal(step('month', '2026-03-31', -1), '2026-02-01'); assert.equal(step('month', '2026-12-05', 1), '2027-01-01'); assert.equal(step('week', '2026-12-25', 1), '2026-12-28');
});
test('a period that still runs is compared with the same days of the one before', () => {
  assert.deepEqual(before('month', '2026-12-25', '2026-12-25'), { from: '2026-11-01', to: '2026-11-25' }); assert.deepEqual(before('month', '2026-03-31', '2026-03-30'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(before('month', '2026-11-05', '2026-12-25'), { from: '2026-10-01', to: '2026-10-31' }); assert.deepEqual(before('day', '2026-12-25', '2026-12-25'), { from: '2026-12-24', to: '2026-12-24' });
});
test('a year is the calendar year, compared with the same part of the year before and drawn by month', () => {
  assert.deepEqual(spanOf('year', '2026-12-25'), { from: '2026-01-01', to: '2026-12-31' }); assert.equal(step('year', '2026-12-25', -1), '2025-01-01'); assert.equal(step('year', '2026-12-25', 1), '2027-01-01');
  assert.deepEqual(before('year', '2026-03-31', '2026-03-31'), { from: '2025-01-01', to: '2025-03-31' }); assert.deepEqual(before('year', '2025-05-01', '2026-03-31'), { from: '2024-01-01', to: '2024-12-31' });
  const y = slotsOf(spanOf('year', '2026-12-25')), m = slotsOf(spanOf('month', '2026-12-25')); assert.equal(y.keys.length, 12); assert.equal(y.name(y.of('2026-02-09')), 'Feb 26'); assert.equal(m.keys.length, 31); assert.equal(m.name('2026-12-09'), '09-Dec');
});
test('Sunday is not a working day', () => assert.equal(workingDays({ from: '2026-12-21', to: '2026-12-27' }), 6));
test('a percentage of the total comes from the sums, never from the percentages', () => {
  const c = share('dhu', 'DHU', 'd', 'c', { max: 4 }), rows = [{ id: '1', d: 10, c: 100 }, { id: '2', d: 0, c: 900 }]; assert.equal(valueOf(c, rows[0]), 10); assert.equal(totalOf(c, rows), 1); assert.equal(totalOf(c, []), null); assert.equal(show(c, null), '—'); assert.equal(isOver(c, 4), false); assert.equal(isOver(c, 4.01), true);
  assert.equal(totalOf(per('smv', 'SMV', 'd', 'c'), rows), 0.01);
});
test('rows of one key are added up and their names listed once', () => assert.deepEqual(roll([{ k: 'a', job: '2', q: 1 }, { k: 'a', job: '10', q: 2 }, { k: 'a', job: '2', q: 3 }], (r) => r.k, (r) => ({ job: r.job }), (r) => ({ q: r.q })), [{ job: '2, 10', q: 6, id: 'a' }]));
test('a fall is good only where less is better', () => { assert.deepEqual(change({ label: '', tone: 'ink', value: 3, prev: 4.25, dec: 1, unit: '%', better: 'down' }), { text: '▼ 1.3%', good: true }); assert.equal(change({ label: '', tone: 'ink', value: 3, prev: null }), null); });
test('the Excel file has the head, the table and a worked out total', () => {
  const report: Report = { kpis: [{ label: 'DHU', value: 1, tone: 'ink', dec: 1, unit: '%' }], charts: [], columns: [sum('c', 'Checked'), share('dhu', 'DHU %', 'd', 'c')], rows: [{ id: '1', d: 10, c: 100 }, { id: '2', d: 0, c: 900 }], total: true };
  const ws = Object.values(reportBook({ title: 'Daily End Line / Inspection', period: '25.12.26', filters: '', report, signs: ['A', 'B'] }).Sheets)[0]; assert.equal(ws.A2.v, 'Daily End Line / Inspection'); assert.equal(ws.B8.v, 'DHU %'); assert.equal(ws.B9.v, 10); assert.equal(ws.A11.v, 'Total'); assert.equal(ws.B11.v, 1);
});
