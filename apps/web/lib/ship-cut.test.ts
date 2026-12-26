import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byDate, colourPcs, cutOf, CutStyle, shipParts } from './ship-cut';

const r = (color: string, size: string, qty: number) => ({ color, colorCode: `${color[0]}1`, size, qty });
const style = (x: Partial<CutStyle> = {}): CutStyle => ({ key: 's', jobNo: '50001', buyer: 'ONLY', styleNo: 'S1', item: 'Tee', rows: [], pos: [
  { key: 'a', poNumber: 'A', qty: 30, ccd: '2027-01-10', rows: [r('Red', 'S', 10), r('Red', 'M', 20)] }, { key: 'b', poNumber: 'B', qty: 15, ccd: '2027-01-10', rows: [r('red', 'S', 5), r('Blue', 'M', 10)] }, { key: 'c', poNumber: 'C', qty: 7, ccd: '2027-02-01', rows: [r('Blue', 'S', 7)] }], ...x });

test('the POs of one shipment date are added together, colour by size', () => {
  const p = shipParts(style()), first = byDate(p)[0]; assert.deepEqual(byDate(p).map((d) => [d.ccd, d.parts.map((x) => x.poNumber), d.qty]), [['2027-01-10', ['A', 'B'], 45], ['2027-02-01', ['C'], 7]]);
  const c = cutOf(first.parts); assert.deepEqual(c.sizes, ['S', 'M']); assert.deepEqual(c.rows.map((x) => [x.color, x.qty, x.total]), [['Red', [15, 20], 35], ['Blue', [0, 10], 10]]); assert.deepEqual([c.totals, c.total, c.missing], [[15, 30], 45, []]);
});
test('the pcs of a colour are those of the whole style', () => { assert.deepEqual([...colourPcs(style())], [['red', 35], ['blue', 17]]); });
test('one PO takes the table of the style; several POs without their own table are named', () => {
  const one = style({ rows: [r('Red', 'S', 30)], pos: [{ key: 'a', poNumber: 'A', qty: 30, ccd: '2027-01-10', rows: [] }] }); assert.equal(cutOf(shipParts(one)).total, 30);
  const two = style({ rows: [r('Red', 'S', 45)], pos: style().pos.slice(0, 2).map((p, i) => (i ? { ...p, rows: [] } : p)) }), c = cutOf(shipParts(two)); assert.equal(c.total, 30); assert.deepEqual(c.missing, ['B']);
});
test('a PO whose destinations ship on different days is divided by day', () => {
  const d = (ccd: string, qty: number) => ({ destination: 'X', qty, ccd, cells: [{ color: 'Red', size: 'S', qty }] }), s = (deliveries: any[]) => style({ pos: [{ key: 'a', poNumber: 'A', qty: 30, ccd: '2027-01-10', rows: [r('Red', 'S', 30)], deliveries }] });
  assert.deepEqual(byDate(shipParts(s([d('2027-01-10', 10), d('2027-01-24T00:00:00.000Z', 20)]))).map((x) => [x.ccd, x.qty, cutOf(x.parts).rows[0].code]), [['2027-01-10', 10, 'R1'], ['2027-01-24', 20, 'R1']]);
  assert.equal(shipParts(s([d('2027-01-10', 10), { ...d('2027-01-24', 20), cells: [] }])).length, 1, 'without colour and size of every destination it stays one PO');
});
