import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryState, scheduleLines } from './schedule.rules';

const row = { category: 'sms', buyer: ' ONL  JRSY', styleNo: '15400558', types: ['SMS', 'SMS'], color: 'White', qty: 72, stage: 'Fabric due', sewClose: '2026-09-30', deliveredQty: 90, deliveredOn: '2026-10-01' };
test('lines get a key that survives a second import, also when the same line is written twice', () => {
  const a = scheduleLines([row, row]), b = scheduleLines([{ ...row, stage: 'Sewing ok' }]);
  assert.equal(a.errors.length, 0); assert.notEqual(a.lines[0].rowKey, a.lines[1].rowKey); assert.equal(a.lines[0].rowKey, b.lines[0].rowKey);
  assert.equal(a.lines[0].buyer, 'ONL JRSY'); assert.deepEqual(a.lines[0].types, ['SMS']); assert.equal(a.lines[0].deliveredQty, 72); assert.equal(a.lines[0].dueOn?.toISOString().slice(0, 10), '2026-09-30');
});
test('bad lines are named', () => {
  assert.deepEqual(scheduleLines([{ ...row, qty: 0 }, { ...row, stage: 'x' }, { ...row, styleNo: '' }]).errors, ['Line 1: quantity is missing', 'Line 2: status "x" is not known', 'Line 3: style is missing']);
});
test('delivery state', () => {
  const s = (more: any) => deliveryState({ stage: 'Sewing ok', qty: 10, deliveredQty: 0, dueOn: '2026-10-10', ...more }, '2026-10-10');
  assert.equal(s({}), 'PENDING'); assert.equal(s({ deliveredQty: 4 }), 'PARTLY'); assert.equal(s({ dueOn: '2026-10-09', deliveredQty: 4 }), 'LATE'); assert.equal(s({ deliveredQty: 10, dueOn: '2026-10-01' }), 'DELIVERED'); assert.equal(s({ stage: 'Cancelled' }), 'CANCELLED');
});
