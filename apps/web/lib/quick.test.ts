import assert from 'node:assert/strict';
import test from 'node:test';
import { fabricDue, fabricIn, isPast, isSoon, Quick, quickCount, quickRows, trimsDue } from './quick';

const T = '2026-12-26';
test('soon starts today and never holds what is late', () => {
  assert.deepEqual(['2026-12-25', T, '2027-01-02', '2027-01-03', null].map((d) => isSoon(d, T, 7)), [false, true, true, false, false]);
  assert.deepEqual(['2026-12-25', T, null].map((d) => isPast(d, T)), [true, false, false]);
});
test('fabric is in at the share a step counts as finished; no quantity is neither', () => {
  assert.deepEqual([null, 0, 96.9, 97, 120].map(fabricIn), [false, false, false, true, true]);
  assert.deepEqual([null, 0, 96.9, 97, 120].map(fabricDue), [false, true, true, false, false]);
});
test('trims are due while an item is not in house', () => {
  assert.deepEqual([null, { items: 0, inHouse: 0 }, { items: 5, inHouse: 4 }, { items: 5, inHouse: 5 }].map(trimsDue), [false, false, true, false]);
});

type R = { jobNo: string; late: boolean; done?: boolean };
const rows: R[] = [{ jobNo: '1', late: true }, { jobNo: '1', late: true }, { jobNo: '2', late: false }, { jobNo: '3', late: false, done: true }];
const quick: Quick<R>[] = [{ key: 'late', label: 'Late', tone: 'red', test: (r) => r.late }, { key: 'done', label: 'Done', tone: 'green', test: (r) => !!r.done }], open = (r: R) => !r.done;

test('the number on a button is the number of rows it leaves', () => {
  for (const q of quick) assert.equal(quickCount(rows, q).rows, quickRows(rows, quick, q.key, open).length);
  assert.deepEqual(quickCount(rows, quick[0]), { rows: 2, jobs: 1 });
});
test('without a button the page shows its own rows; a button that is gone filters nothing', () => {
  assert.equal(quickRows(rows, quick, '', open).length, 3);
  assert.equal(quickRows(rows, quick, 'gone').length, 4);
});
