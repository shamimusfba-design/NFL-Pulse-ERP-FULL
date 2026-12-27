import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barsBy } from './bars';

const r = (jobNo: string, floor: string | null, late: number, ok: number) => ({ jobNo, floor, late, ok });
const rows = [r('1', 'A', 5, 5), r('1', 'A', 0, 2), r('2', 'B', 0, 30), r('3', 'C', 1, 0), r('4', 'D', 1, 1), r('5', null, 0, 4), r('6', 'E', 0, 0)];
const bars = (o = {}) => barsBy(rows, (x) => x.floor, [['blue', (x) => x.ok], ['red', (x) => x.late]], { none: 'No floor', ...o });
test('bars: the longest first, nothing without work, what has no name at the end', () => {
  assert.deepEqual(bars().map((b) => [b.id, b.name, b.value, b.sub]), [['B', 'B', '30 pcs', '1 job'], ['A', 'A', '12 pcs', '1 job'], ['D', 'D', '2 pcs', '1 job'], ['C', 'C', '1 pcs', '1 job'], ['', 'No floor', '4 pcs', '1 job']]);
  assert.deepEqual(bars()[1].parts, [[7, 'blue'], [5, 'red']]);
});
test('bars: the rest stands together, so the bars add up; the picked one stays in sight', () => {
  const total = (l: ReturnType<typeof bars>) => l.reduce((n, b) => n + b.parts.reduce((m, [v]) => m + v, 0), 0);
  assert.deepEqual(bars({ top: 1 }).map((b) => b.name), ['B', '3 others', 'No floor']); assert.equal(total(bars({ top: 1 })), total(bars()));
  assert.deepEqual(bars({ top: 1, keep: 'C' }).map((b) => b.name), ['B', 'C', '2 others', 'No floor']); assert.equal(total(bars({ top: 1, keep: 'C' })), total(bars()));
});
