import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutDone, cutNeed, cutPlan, extraPct, leftToCut, plus } from './extra-cut.rules';

const p = (qty: number, x = {}) => { const e = extraPct({ qty, print: 'None', ...x }); return [e.cut, e.input]; };
test('extra to cut and to input follow the matrix by the pcs of the colour', () => {
  assert.deepEqual([p(1200), p(1201), p(2400), p(2401)], [[8, 5], [6, 3], [6, 3], [5, 2]]);
  assert.deepEqual([p(1000, { print: 'Print' }), p(1000, { print: 'EMBROIDERY' }), p(1000, { print: 'Print + Embroidery' }), p(1000, { print: 'BOTH' }), p(1000, { print: null })], [[9, 6], [9, 6], [10, 7], [10, 7], [8, 5]]);
  assert.deepEqual([p(1000, { aop: true, fabricWash: true }), p(2000, { aop: true, fabricWash: true }), p(5000, { print: 'Print', aop: true, fabricWash: true })], [[15, 12], [12, 9], [10, 7]]);
  assert.deepEqual([plus(1200, 9), plus(1200, 6), plus(0, 6)], [1308, 1272, 0]);
});
test('every colour has its own %, AOP is read from the item and a tick in the lay plan wins', () => {
  const s = { quantity: 4200, printEmbType: 'PRINT', itemDescription: 'Tee', breakdowns: [{ color: 'Black', qty: 700 }, { color: 'Black', qty: 500 }, { color: 'White', qty: 3000 }] };
  assert.deepEqual(cutPlan(s), [{ color: 'Black', qty: 1200, pct: 9, cut: 1308, input: 1272 }, { color: 'White', qty: 3000, pct: 6, cut: 3180, input: 3090 }]);
  assert.equal(cutNeed(s), 4362); assert.equal(cutNeed({ ...s, quantity: 8400 }), 8724); // colours of half the order only
  assert.deepEqual(cutPlan({ ...s, itemDescription: 'AOP tee' }).map((x) => x.pct), [14, 9]);
  assert.deepEqual(cutPlan({ ...s, itemDescription: 'AOP tee', layPlan: { data: { allowance: { mode: 'matrix', work: { print: 'None', aop: false, fabricWash: true } } } } }).map((x) => x.pct), [11, 7]);
  assert.deepEqual(cutPlan({ quantity: 1000, breakdowns: [] }), [{ color: 'ALL', qty: 1000, pct: 8, cut: 1080, input: 1050 }]);
});
test('left to cut goes up to the matrix and closes when sewing has enough; a job past cutting never opens again', () => {
  const c = { qty: 1200, cut: 1308, input: 1272, given: 0 };
  assert.deepEqual([0, 1200, 1258, 1260, 1308].map((made) => leftToCut({ ...c, made })), [1308, 108, 50, 0, 0]);
  assert.equal(cutDone({ ...c, made: 1200 }), false);
  assert.equal(leftToCut({ ...c, made: 1200, given: 1170 }), 0); assert.equal(leftToCut({ ...c, made: 1190, ok: true }), 10); // as before: up to the order
});
