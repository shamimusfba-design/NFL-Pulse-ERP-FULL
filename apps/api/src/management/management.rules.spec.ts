import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAct } from '../merch/merch.rules';
import { daysTo, jobKey, jobStage, MANAGEMENT_ROLES } from './management.rules';

test('one job is found under every way the departments write it', () => {
  for (const x of ['46804 3rd', 'BS-ONS 46804 3RD', 'BSONS 46804 3rd', ' 46804  3rd ']) assert.equal(jobKey(x), '46804#3');
  for (const x of ['47584', '47584 1st', 'BS-NMT 47584']) assert.equal(jobKey(x), '47584');
  assert.notEqual(jobKey('46804 3rd'), jobKey('46804 13th'));
  assert.notEqual(jobKey('46804'), jobKey('46804 2nd'));
  assert.equal(jobKey('Advance-309'), 'advance-309');
  assert.equal(jobKey('BS-NMT MY0DRJ15'), 'bs-nmt my0drj15');
  assert.equal(jobKey(null), '');
});
test('the stage is the furthest step with an entry', () => {
  const base = { orderQty: 1000, fabricRequired: 200, fabricDelivered: 0, fabricDyed: 0 };
  assert.equal(jobStage(base), 'NOT_STARTED');
  assert.equal(jobStage({ ...base, fabricDyed: 50 }), 'DYEING');
  assert.equal(jobStage({ ...base, fabricDelivered: 197 }), 'FABRIC_READY');
  assert.equal(jobStage({ ...base, CUT: 10 }), 'CUTTING');
  assert.equal(jobStage({ ...base, CUT: 1000, INPUT: 500 }), 'SEWING');
  assert.equal(jobStage({ ...base, SEW: 10, PACK: 5 }), 'PACKING');
  assert.equal(jobStage({ ...base, SHIP: 999 }), 'PART_SHIPPED');
  assert.equal(jobStage({ ...base, SHIP: 1000 }), 'SHIPPED');
});
test('days to the closing date', () => {
  assert.equal(daysTo('2026-12-30', '2026-12-23'), 7); assert.equal(daysTo('2026-12-20', '2026-12-23'), -3); assert.equal(daysTo(null, '2026-12-23'), null);
});
test('the company-wide dashboard is for management only', () => {
  for (const r of ['ADMIN', 'MANAGEMENT']) assert.equal(canAct([r], MANAGEMENT_ROLES), true);
  for (const r of ['CAD', 'PLANNING', 'MERCH_BULK', 'SHIPMENT']) assert.equal(canAct([r], MANAGEMENT_ROLES), false);
  assert.equal(canAct([], MANAGEMENT_ROLES), false);
});
