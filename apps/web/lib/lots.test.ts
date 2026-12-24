import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocations, lotRows, Ref, typeCell } from './lots';

const b = (color: string, size: string, remainingQty: number) => ({ color, size, qty: 100, remainingQty });
const refs: Ref[] = [{ id: 'a', reference: 'PO1', market: null, shipmentDate: null, remainingQty: 70, breakdown: [b('Black', 'M', 40), b('Black', 'L', 30), b('Navy', 'M', 0)] }, { id: 'b', reference: 'PO2', market: null, shipmentDate: null, remainingQty: 10, breakdown: [b('Navy', 'S', 10)] }];
test('a lot takes what is left unless a cell is typed', () => {
  const { sizes, rows } = lotRows(refs, ['a', 'b']); assert.deepEqual([sizes, rows.map((r) => [r.reference, r.color])], [['M', 'L', 'S'], [['PO1', 'Black'], ['PO2', 'Navy']]]);
  assert.equal(allocations(rows, {}).total, 80); const typed = typeCell({}, rows[0], 'M', '15'); assert.deepEqual([allocations(rows, typed).total, allocations(rows, typeCell(typed, rows[0], 'L', '')).total], [55, 25]);
  assert.match(allocations(rows, typeCell({}, rows[0], 'M', '41')).problem, /only 40 left/); assert.match(allocations(rows, typeCell({}, rows[0], 'M', '1.5')).problem, /whole/);
});
