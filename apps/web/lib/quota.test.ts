import test from 'node:test';
import assert from 'node:assert/strict';
import { leftOf, levelOf, orderMonths, usedPct } from './quota';

test('the colour of a quota', () => { assert.deepEqual([levelOf(5, null), levelOf(8, 10), levelOf(9, 10), levelOf(10, 10), levelOf(11, 10), levelOf(1, 0), levelOf(0, 0)], ['none', 'free', 'near', 'full', 'over', 'over', 'none']); assert.equal(usedPct(5, 0), null); assert.equal(leftOf(12, 10), -2); });
test('an order counts in the months of its POs', () => assert.deepEqual(orderMonths([{ ccd: '2027-02-03', qty: '10' }, { ccd: '2027-01-30', qty: 5 }, { ccd: '2027-02-20', qty: '7' }, { ccd: '', qty: 9 }]), [['2027-01', 5], ['2027-02', 17]]));
