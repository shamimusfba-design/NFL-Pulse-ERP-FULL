import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shipChange, ShipPlan } from './ship-plan';

const T = '2026-12-25', CCD = '2027-01-10', plan = (x: Partial<ShipPlan>): ShipPlan => ({ date: null, reason: 'x', note: '', cancelled: false, by: null, on: T, changes: [], ...x });
test('a new ship date needs a reason and a day that is still to come', () => {
  assert.deepEqual(shipChange({ date: '2027-01-20', reason: ' Fabric delay ' }, null, CCD, T), { date: '2027-01-20', reason: 'Fabric delay', note: '', cancelled: false });
  assert.throws(() => shipChange({ date: '2027-01-20' }, null, CCD, T), /reason/); assert.throws(() => shipChange({ date: '2026-12-24', reason: 'x' }, null, CCD, T), /passed/); assert.throws(() => shipChange({ date: '2027-02-30', reason: 'x' }, null, CCD, T), /valid/);
  assert.throws(() => shipChange({ date: '2027-01-20', reason: 'x' }, plan({ date: '2027-01-20' }), CCD, T), /not changed/); assert.throws(() => shipChange({ date: CCD, reason: 'x' }, null, CCD, T), /not changed/);
});
test('the buyer date takes the factory date away; a cancelled order can be opened again', () => {
  assert.equal(shipChange({ date: CCD, reason: 'x' }, plan({ date: '2027-01-20' }), CCD, T).date, null);
  const off = shipChange({ cancelled: true, reason: 'Buyer cancelled' }, plan({ date: '2027-01-20' }), CCD, T); assert.deepEqual([off.cancelled, off.date], [true, '2027-01-20']);
  assert.throws(() => shipChange({ cancelled: true, reason: 'x' }, plan({ cancelled: true }), CCD, T), /already/); assert.equal(shipChange({ date: CCD, reason: 'x' }, plan({ cancelled: true }), CCD, T).cancelled, false);
});
