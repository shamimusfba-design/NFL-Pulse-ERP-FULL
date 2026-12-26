import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nowDetail, nowTone, nowWords } from './job-status';

test('present status: words in the order of the work, with how far each step is', () => {
  assert.deepEqual(nowWords([{ orderQty: 1, now: ['Print Run', 'Sewing Running'] }, { orderQty: 1, now: ['File Due'] }, { orderQty: 1, now: ['Cut Run', 'Print Run'] }]), ['File Due', 'Cut Run', 'Print Run', 'Sewing Running']);
  assert.equal(nowDetail('Print Run', 1000, { PRINT_RECEIVE: 450 }), 'Print Run 45%, 450 of 1,000 pcs'); assert.equal(nowDetail('Cut Ok', 1000, { CUT: 990 }), 'Cut Ok');
  assert.deepEqual(['File Due', 'Need Test Cut', 'Cut Run', 'Shipped', 'CAD'].map(nowTone), ['red', 'red', 'amber', 'green', null]);
});
