import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settle } from './line.load';

const r = (key: string, color: string, wip: number, styleId = 'a') => ({ key, styleId, color, wip });
const got = (...l: ReturnType<typeof r>[]) => settle(l).map((x) => [x.key, x.color, x.wip]);
test('a job that moved to another line leaves nothing on the first one', () => {
  assert.deepEqual(got(r('L2', 'Black', 4572), r('D1', 'BLACK ', -4572)), [['L2', 'Black', 0], ['D1', 'BLACK ', 0]]);
  assert.deepEqual(got(r('Q2', 'Black', 1693), r('M1', 'Black', -967), r('Q1', 'Black', -700)), [['Q2', 'Black', 26], ['M1', 'Black', 0], ['Q1', 'Black', 0]]);
});
test('the fullest line first, the same colour before the others, never from another job', () => {
  assert.deepEqual(got(r('A', 'Red', 100), r('B', 'Red', 300), r('C', 'Red', -350)), [['A', 'Red', 50], ['B', 'Red', 0], ['C', 'Red', 0]]);
  assert.deepEqual(got(r('A', 'Red', 100), r('B', 'Blue', 40), r('C', 'All colours', -120)), [['A', 'Red', 0], ['B', 'Blue', 20], ['C', 'All colours', 0]]);
  assert.deepEqual(got(r('A', 'Red', 100, 'b'), r('C', 'Red', -30)), [['A', 'Red', 100], ['C', 'Red', -30]]);
});
