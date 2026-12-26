import assert from 'node:assert/strict';
import test from 'node:test';
import { linesOf } from './dyeing';
import { batchSizes, dyedBatches, slotSummary } from './dyeing-summary';
import { dyeingRows } from '../components/fabric/desk';

const raw = [
  { id: 'a', b: 'OVS', j: '1', c: 'Red', m: '2026-12', sl: '1', rb: 900, db: 900, dt: 900, dd: '2026-12-03', bn: '10 11', vb: 800, vt: 800 },
  { id: 'b', b: 'OVS', j: '2', c: 'Red', m: '2026-12', sl: '2', rb: 100, db: 100, dt: 100, dd: '2026-12-03', bn: '11', vb: 120, vt: 120 },
];
const lines = linesOf(dyeingRows(raw, {}, {}, '2026-12-26'), {}, {}, '2026-12-26');
test('buyer by slot: more in one slot does not cover another', () => {
  const [r] = slotSummary(lines, '2026-12');
  assert.deepEqual([r.slots['1'], r.slots['2'], r.all.balance], [{ required: 900, delivered: 800, balance: -100 }, { required: 100, delivered: 120, balance: 0 }, -100]);
});
test('batch sizes: two numbers in one cell are two batches, one number on two jobs is a combined batch', () => {
  const l = dyedBatches(lines, '2026-12-01', '2026-12-31');
  assert.deepEqual(l.map((x) => [x.b, x.kg, x.jobs.length]), [['10', 450, 1], ['11', 550, 2]]);
  assert.deepEqual(batchSizes(l, 'buyer').map((x) => [x.batches, x.combined, x.size]), [[2, 1, { Small: 0, Medium: 2, Large: 0 }]]);
});
