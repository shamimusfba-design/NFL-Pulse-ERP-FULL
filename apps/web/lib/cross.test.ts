import test from 'node:test';
import assert from 'node:assert/strict';
import { crossRows, Dims } from './cross';
import { Quick } from './quick';

type R = { id: number; day: string; late: boolean; why: string[] };
const ROWS: R[] = [{ id: 1, day: 'a', late: true, why: ['x', 'y'] }, { id: 2, day: 'a', late: false, why: ['y'] }, { id: 3, day: 'b', late: true, why: [] }];
const quick: Quick<R>[] = [{ key: 'late', label: 'Late', tone: 'red', test: (r) => r.late }], dims: Dims<R> = { day: { of: (r) => r.day }, why: { of: (r) => r.why } };
const ids = (c: Partial<Parameters<typeof crossRows<R>>[1]>, skip?: string) => crossRows(ROWS, { quick, pick: '', dims, picked: {}, test: null, ...c }, skip).map((r) => r.id);

test('nothing chosen: the same rows, not a copy', () => assert.equal(crossRows(ROWS, { quick, pick: '', dims, picked: { day: '' }, test: null }), ROWS));
test('a card, a chart and a heading narrow the page together', () => {
  assert.deepEqual(ids({ pick: 'late' }), [1, 3]); assert.deepEqual(ids({ pick: 'late', picked: { day: 'a' } }), [1]);
  assert.deepEqual(ids({ picked: { why: 'y' } }), [1, 2]); assert.deepEqual(ids({ picked: { day: 'a' }, test: (r) => r.id > 1 }), [2]);
});
test('a chart and the cards are added up without their own choice', () => {
  assert.deepEqual(ids({ pick: 'late', picked: { day: 'a' } }, 'day'), [1, 3]); assert.deepEqual(ids({ pick: 'late', picked: { day: 'a' } }, 'cards'), [1, 2]);
});
