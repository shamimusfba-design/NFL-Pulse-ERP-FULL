import assert from 'node:assert/strict';
import { test } from 'node:test';
import { complete, hoursNeeded, isInHouse, placesOf, printState, targetPerHour, toPrint } from './print.rules';

const setup = { screens: 4, strokes: 2, cycles: 1, bodySize: 1, workers: 6, sizeSets: 3 };
test('the target follows the formula of the print sheet', () => {
  assert.equal(targetPerHour(setup), 200); // 6 × 3600 ÷ (8 × 1.25 + 20 + 40 + 38)
  assert.equal(targetPerHour({ ...setup, bodySize: 3, cycles: 2 }), 152); // 21,600 ÷ (16 × 1.75 + 36 + 40 + 38)
  assert.equal(targetPerHour(setup, 3), 100); assert.equal(targetPerHour({ ...setup, screens: null }), null);
  assert.equal(hoursNeeded(setup, 2000), 10.6); // 10 hours and 3 minutes for 4 screens of 3 size sets
  assert.equal(hoursNeeded(setup, 0), 0); assert.equal(hoursNeeded({ ...setup, workers: null }, 100), null);
});
test('a garment is complete with its last part', () => { assert.equal(complete([{ perGarment: 1, printed: 900 }, { perGarment: 2, printed: 1001 }]), 500); assert.equal(complete([]), 0); });
test('what a part waits for', () => {
  const p = { panels: 1000, came: 0, printed: 0, reject: 0, bulkOk: null as string | null, buyerOk: null as string | null, washPassed: null as boolean | null }, ok = { ...p, bulkOk: '2026-12-20' };
  assert.deepEqual([p, ok, { ...ok, came: 500 }, { ...p, came: 500, printed: 10 }, { ...ok, came: 1000, printed: 970, reject: 10 }].map(printState), ['APPROVAL', 'PANELS', 'READY', 'RUN', 'DONE']);
  const buyer = { ...p, buyerOk: '2026-12-18' }, out = { ...ok, places: ['Outside'] };
  assert.deepEqual([buyer, { ...buyer, washPassed: true }, { ...ok, washPassed: false }, out, { ...out, came: 100 }].map(printState), ['WASH', 'APPROVAL', 'WASH_FAILED', 'PANELS', 'RUN']);
  assert.equal(toPrint({ came: 500, printed: 300, reject: 20 }), 180); assert.equal(toPrint({ came: 0, printed: 300, reject: 0 }), 0);
});
test('names of the factory report', () => { assert.deepEqual(placesOf('M/C-2+1'), ['M/C-2', 'M/C-1']); assert.deepEqual(placesOf('M/C-1+Table'), ['M/C-1', 'Table']); assert.deepEqual(placesOf(null), []); assert.deepEqual(['In house', null, 'Sky Print'].map(isInHouse), [true, true, false]); });
