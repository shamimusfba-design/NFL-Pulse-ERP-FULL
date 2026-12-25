import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAct } from '../merch/merch.rules';
import { daysTo, jobKey, jobStage, MANAGEMENT_ROLES, presentStatus } from './management.rules';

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
test('the present status comes from the entries, and steps that run together stand side by side', () => {
  const at = (made: any, more: any = {}) => presentStatus({ orderQty: 1000, made, needs: { print: true, emb: false }, ...more });
  assert.deepEqual(at({ CUT: 600, PRINT_SEND: 400, INPUT: 100 }), ['Cut Run', 'Print Run', 'Sewing Running']);
  assert.deepEqual(at({ CUT: 1000, PRINT_SEND: 1000, PRINT_RECEIVE: 300 }), ['Print Run']);
  assert.deepEqual([at({ CUT: 970 }), at({ CUT: 969 }), at({ CUT: 1000, PRINT_SEND: 1000, PRINT_RECEIVE: 1000 })], [['Cut Ok'], ['Cut Run'], ['Print Ok']]);
  assert.deepEqual(at({ CUT: 500, INPUT: 1000, SEW: 400 }), ['Sewing Running'], 'all pieces are on the line: cutting and print are behind them');
  assert.deepEqual([at({ SEW: 980 }), at({ SEW: 980, SHIP: 200 }), at({ SHIP: 1000 }), at({}, { shipped: true })], [['Sewing Completed'], ['Sewing Completed', 'Part Shipped'], ['Shipped'], ['Shipped']]);
});
test('before cutting the T&A report speaks, until the steps in the ERP are further', () => {
  const at = (text: string | null, steps: any = {}) => presentStatus({ orderQty: 1000, made: {}, needs: { print: false, emb: false }, text, steps })[0];
  assert.deepEqual([at('Po Sheet Due'), at('Ready Test Cut', { file: true }), at('Report ok,ppm done', { file: true, sizeSet: true, meeting: true }), at('Cut Ok'), at('Cut Run')], ['Po Sheet Due', 'Ready Test Cut', 'Report ok,ppm done', 'Cut Ok', 'Cut Run']);
  assert.deepEqual([at('File Due', { file: true }), at('Need Test Cut', { file: true, sizeSet: true }), at('PPM Due', { meeting: true })], ['Need Test Cut', 'PPM Due', 'Need Cut']);
  assert.deepEqual([at(''), at('0'), at(null, { meeting: true })], ['File Due', 'File Due', 'Need Cut']);
});
