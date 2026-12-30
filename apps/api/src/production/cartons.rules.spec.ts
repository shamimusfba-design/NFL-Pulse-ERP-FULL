import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goodsState, missing, placesOf, ranges, replay, share, Step, windows } from './cartons.rules';

const put = (fromNo: number, toNo: number, block: string, qty = (toNo - fromNo + 1) * 24): Step => ({ kind: 'IN', fromNo, toNo, perCarton: 24, qty, block }), move = (fromNo: number, toNo: number, block: string | null, kind = 'MOVE'): Step => ({ kind, fromNo, toNo, perCarton: 0, qty: 0, block });
test('100 cartons in three blocks, the last one short, then some move and some leave', () => {
  const steps = [put(1, 40, 'A'), put(41, 70, 'C'), put(71, 100, 'B', 710)], r = replay(steps);
  assert.equal(r.problem, null); assert.deepEqual(placesOf(r.store), [{ block: 'A', from: 1, to: 40, cartons: 40, pcs: 960 }, { block: 'B', from: 71, to: 100, cartons: 30, pcs: 710 }, { block: 'C', from: 41, to: 70, cartons: 30, pcs: 720 }]);
  const n = replay([...steps, move(31, 45, 'D'), move(91, 100, null, 'OUT')]);
  assert.deepEqual(placesOf(n.store).map((p) => [p.block, p.from, p.to, p.pcs]), [['A', 1, 30, 720], ['B', 71, 90, 480], ['C', 46, 70, 600], ['D', 31, 45, 360]]);
  assert.equal([...n.out.values()].reduce((a, b) => a + b, 0), 230); assert.equal(n.store.size + n.out.size, 100);
});
test('a number twice, a number that is not there, and wrong rows', () => {
  assert.match(replay([put(1, 10, 'A'), put(8, 12, 'B')]).problem!, /8 to 10 already entered/); assert.match(replay([put(1, 10, 'A'), move(5, 5, null, 'OUT'), put(5, 5, 'A')]).problem!, /Carton 5: 5 already/);
  assert.match(replay([put(1, 10, 'A'), move(9, 14, 'B')]).problem!, /11 to 14 not in the warehouse/); assert.match(replay([put(10, 1, 'A')]).problem!, /before the first/);
  assert.match(replay([put(1, 2, 'A', 24)]).problem!, /hold 25 to 48/); assert.match(replay([put(1, 2, 'A', 49)]).problem!, /hold 25 to 48/); assert.match(replay([put(1, 2, '')]).problem!, /block/); assert.match(replay([put(1, 6000, 'A')]).problem!, /5,000/);
});
test('missing numbers and ranges', () => { assert.deepEqual(missing([1, 2, 5, 6, 9]), [[3, 4], [7, 8]]); assert.deepEqual(missing([]), []); assert.deepEqual(ranges([3, 1, 2, 7]), [[1, 3], [7, 7]]); });
test('the pieces of a job on its orders add up to the job', () => {
  const pos = [{ id: 'a', qty: 100, base: 0 }, { id: 'b', qty: 200, base: 150 }, { id: 'c', qty: 50, base: 0 }], sum = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
  assert.deepEqual([...share(260, pos)], [['a', 100], ['b', 160], ['c', 0]]); assert.deepEqual([...share(120, pos)], [['a', 0], ['b', 120], ['c', 0]]); assert.deepEqual([...share(400, pos)], [['a', 100], ['b', 200], ['c', 100]]);
  for (const n of [0, 1, 99, 260, 351, 1000]) assert.equal(sum(share(n, pos)), n);
});
test('status of an order', () => {
  const p = { qty: 100, sewn: 100, packed: 100, shipped: false, audit: 'NONE' as const }, is = (x: object) => goodsState({ ...p, ...x }, 0.97);
  assert.deepEqual([is({}), is({ audit: 'PASS' }), is({ audit: 'FAILED' }), is({ packed: 50 }), is({ packed: 50, sewn: 60 }), is({ packed: 97 }), is({ shipped: true }), is({ packed: 0, sewn: 0, qty: 0 })], ['READY', 'PASS', 'FAILED', 'PACKING', 'SEWING', 'READY', 'SHIPPED', 'PACKING']);
});
test('this week and the next do not break at New Year', () => {
  assert.deepEqual(windows('2026-12-30'), { week: ['2026-12-27', '2027-01-09'], month: ['2026-12-01', '2026-12-31'] }); assert.deepEqual(windows('2027-02-07'), { week: ['2027-02-07', '2027-02-20'], month: ['2027-02-01', '2027-02-28'] });
});
