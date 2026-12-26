import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraPct, plus } from './extra-cut';
test('extra to cut and to input follow the matrix by the pcs of the colour', () => {
  const p = (qty: number, x = {}) => { const e = extraPct({ qty, print: 'None', ...x }); return [e.cut, e.input]; };
  assert.deepEqual([p(1200), p(1201), p(2400), p(2401)], [[5, 1.12], [3, 0.83], [3, 0.83], [2, 0.67]]);
  assert.deepEqual([p(1000, { print: 'Print' }), p(1000, { print: 'Embroidery' }), p(1000, { print: 'Print + Embroidery' })], [[6, 1.5], [6, 1.5], [7, 1.56]]);
  assert.deepEqual(p(1000, { aop: true, fabricWash: true, garmentWash: true }), [12, 6.62]); assert.deepEqual(p(5000, { print: 'Print', aop: true }), [6, 0.72]);
  assert.equal(plus(1000, 6), 1060); assert.equal(plus(1000, 1.5), 1015); assert.equal(plus(0, 6), 0);
});
