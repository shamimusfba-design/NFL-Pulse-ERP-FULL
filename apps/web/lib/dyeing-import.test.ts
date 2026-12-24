import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dates, monthOf, readBook } from './dyeing-import';

const groups = ['', '', '', '', '', '', '', 'Order Qty', '', '', '', 'Dyeing Details', '', '', '', 'AOP', '', '', '', 'T&A Plan', '', 'Delivered', ''];
const heads = ['Buyer', 'Job', 'Style', 'Additional', 'GSM', 'Dia', 'Colour', 'Fabric', 'Body', 'L.Rib', 'Total', 'Factory', 'Batch', 'Dyeing Date', 'Total', 'Factory', 'Send Date', 'Send Qty', 'Rec Qty', 'Start', 'End', 'Challan', 'Total'];
const row = (o: Record<number, unknown>) => heads.map((_, i) => o[i] ?? '');
const sheets: Record<string, unknown[][]> = {
  Summary: [['', 'Update', '29.09.26']],
  "June'26": [['Finish Fabric Plan'], groups, heads, row({ 0: 'OVS', 1: 48104, 6: 'Navy', 7: 'S/J', 8: '226+15', 10: 241, 11: 'NFL', 12: 7, 13: '03.09.26', 14: 200, 15: 'Prime', 16: '05.09.26', 17: 100, 18: 90, 20: '10.09.26', 21: 'C1', 22: 50 }), row({ 0: 'OVS', 1: 48105, 6: 'Collar', 7: 500, 8: 'PCS' }), row({ 0: 'OVS' }), row({ 0: 'Dyeing Factory', 1: 'x', 6: 'NFL' }), row({ 0: 'OVS', 1: 9, 6: 'Black' })],
  Notes: [['anything']],
};
test('the month sheets become lines, items stay items, the totals of the factory are left out', () => {
  const b = readBook({ names: Object.keys(sheets), rows: (n) => sheets[n] });
  assert.deepEqual([b.date, b.months, b.lines.length], ['2026-09-29', ['2026-06'], 2]);
  const [a, c] = b.lines; assert.deepEqual([a.j, a.c, a.f, a.rb, a.rt, a.df, a.bn, a.dd, a.dt, a.aop, a.tpe, a.ch, a.vt], ['48104', 'Navy', 'S/J', 241, 241, 'NFL', '7', '2026-09-03', 200, ['Prime', '2026-09-05', '', 100, '', '', 90, 0], '2026-09-10', 'C1', 50]);
  assert.deepEqual([c.it, c.iq, c.iu, c.c], ['Collar', 500, 'PCS', undefined]);
});
test('dates and months as they are typed', () => {
  assert.deepEqual([monthOf("June'26"), monthOf('Summary'), dates('12-09-2026+14.09')[0], dates('TBA')[0]], ['2026-06', null, '2026-09-12', '']);
  assert.throws(() => readBook({ names: ['Sheet1'], rows: () => [] }), /month sheets/);
});
