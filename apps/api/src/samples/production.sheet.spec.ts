import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthKpi, monthTarget, productionRows } from './production.sheet';
import { addDaysOf, lineDays } from './room.rules';

const head = ['Date', 'Sample Room (PP & Others)', '', '', '', '', 'Sample Room (SMS)', '', '', '', '', 'Salesman (Sample Line A)'];
test('the production report: a sheet is a month, a day that stands twice is added up, footers are left out', () => {
  const rows = productionRows("Nov'26", [['Report'], head, ['', 'Day Prod', 'OP', 'W/Hour'], [new Date(2026, 10, 1), 10, 5, 8, '', '', 100, 4, 10], ['02.11.29', 20, 5, 100, '', '', '', '', '', '', '', 7], ['02.11.26', 5, 5, 8], ['Total', 35], ['31.11.26', 9]]);
  assert.deepEqual(rows, [{ day: '2026-11-01', line: 'ROOM', pcs: 10, manHours: 40 }, { day: '2026-11-01', line: 'SMS', pcs: 100, manHours: 40 }, { day: '2026-11-02', line: 'ROOM', pcs: 25, manHours: 40 }, { day: '2026-11-02', line: 'SMS_A', pcs: 7, manHours: 0 }]); // 100 hours a day is a slip of the pen
  assert.deepEqual(productionRows("Comparison'22 vs 23", [head, ['01.11.26', 10]]), []);
});
test('the KPI report gives the target of its month', () => {
  assert.deepEqual(monthTarget("March'26", [['x'], ['', 'Monthly Production Target (Pcs)', '', '12,345']]), { month: '2026-03', pcs: 12345 }); assert.equal(monthTarget('Summary', [['Monthly Production Target', 5]]), null);
});
test('a newer report replaces its own days only', () => {
  const day = (d: string, pcs: number) => ({ day: d, line: 'SMS', pcs, manHours: 10 }), old = addDaysOf(null, [day('2026-10-01', 1), day('2026-11-01', 2), day('2026-11-02', 3)], '2026-01-01');
  assert.deepEqual(lineDays(addDaysOf(old, [{ ...day('2026-11-01', 9), line: 'NCL' }], '2026-11-01')).map((r) => [r.day, r.line, r.pcs]), [['2026-11-01', 'NCL', 9], ['2026-11-02', 'SMS', 3]]);
});
test('the KPI report gives the results of its month: delivered is on time and delayed together, a word is no figure', () => {
  const sheet = [['Delivery Performance'], ['Monthly Production Target (Pcs)', '', 1000], ['Monthly Achieve Production  (Pcs)', '', '1,800', 'SMS-9'], ['Working Days', '', 20], ['Total Over Time (Hours)', '', '', 'Extra- 5 hrs'], ['Sample Remake (Pcs)', '', 0, 'x'], ['Sample Remake Percentage', '', 7], ['RFT Percentage', '', 95], ['On Time Delivery Style', '', 30], ['On Time Delivery (Pcs)', '', 999], ['Delay  Delivery Style', '', 70]];
  assert.deepEqual(monthKpi("Nov'26", sheet), { month: '2026-11', kpi: { made: 1800, days: 20, remake: 0, rft: 95, onTime: 30, delivered: 100 } }); assert.equal(monthKpi("Nov'26", [['Working Days', 5]]), null);
});
