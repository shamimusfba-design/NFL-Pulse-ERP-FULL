import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { amountOf, inWords, Line, missing, orderQty, Sheet, totals } from './sheet';

const line = (o: Partial<Line> = {}): Line => ({ styleId: 's', job: '1', item: 'Thread', colour: '', size: '', unit: 'cone', count: '', width: '', part: '', qty: 0, extra: 0, finish: 0, rolls: 0, price: 0, remarks: '', ...o });
const sheet = (lines: Line[], o: Partial<Sheet> = {}): Sheet => ({ issueDate: '2026-12-26', closeDate: '2027-01-05', supplier: 'Supplier', address: '', contact: '', payment: '', delivery: '', currency: 'USD', per: 'pcs', item: '', notes: '', terms: [], jobs: [], lines, ...o });

test('trims: whole cones with the extra, never less than the need', () => {
  assert.deepEqual([31, 21, 38, 18].map((qty) => orderQty('TRIMS', line({ qty, extra: 2 }))), [32, 22, 39, 19]);
  assert.equal(orderQty('TRIMS', line({ qty: 1000, extra: 3, unit: 'pcs' })), 1030); // 1030.0000000000001
  assert.equal(orderQty('TRIMS', line({ qty: 10.5, extra: 3, unit: 'kg' })), 10.82);
  assert.equal(amountOf('TRIMS', line({ qty: 31, extra: 2, price: 0.49 })), 15.68);
});
test('dyeing: amount is grey kg by rate, as on the sub-dyeing work order', () => {
  const l = [line({ qty: 609.28, price: 113, finish: 544 }), line({ qty: 21.06, price: 135, finish: 18 })], t = totals('DYEING', sheet(l));
  assert.deepEqual([t.order, t.finish, t.amount], [630.34, 562, 71691.74]);
});
test('printing by the dozen', () => { assert.equal(amountOf('PRINTING', line({ qty: 1200, price: 24 }), 'dz'), 2400); assert.equal(amountOf('PRINTING', line({ qty: 1200, price: 2 }), 'pcs'), 2400); });
test('different units give no total quantity', () => { assert.equal(totals('TRIMS', sheet([line({ qty: 5 }), line({ qty: 5, unit: 'pcs' })])).order, null); });
test('amount in words', () => {
  assert.equal(inWords(408918, 'BDT'), 'Four Lac Eight Thousand Nine Hundred Eighteen Taka Only');
  assert.equal(inWords(69.58, 'USD'), 'US Dollar Sixty Nine and Cents Fifty Eight Only');
  assert.equal(inWords(12345678.5, 'BDT'), 'One Crore Twenty Three Lac Forty Five Thousand Six Hundred Seventy Eight Taka and Fifty Paisa Only');
  assert.equal(inWords(0, 'USD'), 'US Dollar Zero Only');
});
test('what is missing before it is issued', () => {
  assert.match(missing('TRIMS', sheet([line()])), /Line 1 has no quantity/); assert.match(missing('TRIMS', sheet([line({ qty: 1, item: '' })])), /no description/);
  assert.match(missing('TRIMS', sheet([line({ qty: 1 })], { closeDate: '2026-12-01' })), /before the issue date/); assert.equal(missing('TRIMS', sheet([line({ qty: 1 })])), '');
});
test('the web app counts with the same file', () => assert.equal(readFileSync(join(__dirname, 'sheet.ts'), 'utf8'), readFileSync(join(__dirname, '../../../web/lib/work-sheet.ts'), 'utf8')));
