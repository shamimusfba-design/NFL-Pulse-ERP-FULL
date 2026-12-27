import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fabricRows } from './job-summary.rules';

const rib = (color: string, kg: number) => ({ part: null, fabric: 'Rib 4x2', gsm: '200', dia: '40x18', yarn: '40/1 Viscose', color, kg });
test('one row per cloth with its colours and kg', () => {
  const rows = fabricRows([rib('Red', 100.4), rib('red ', 50), rib('Blue', 20), { ...rib('Red', 10), fabric: 'S/J', gsm: '160' }], []);
  assert.deepEqual(rows.map((r) => [r.fabric, r.gsm, r.yarn, r.colours, r.kg]), [['Rib 4x2', '200', '40/1 Viscose', 2, 170], ['S/J', '160', '40/1 Viscose', 1, 10]]);
});
test('the buyer sheet gives the composition to the cloth of its weight', () => {
  const rows = fabricRows([rib('Red', 100), { ...rib('Red', 10), fabric: 'S/J', gsm: '160' }], [{ part: 'Body', composition: '95% viscose 5% elastane', gsm: 200 }, { part: 'Label', composition: 'Polyester', gsm: 90 }]);
  assert.deepEqual(rows.map((r) => [r.part, r.composition]), [['Body', '95% viscose 5% elastane'], ['', ''], ['Label', 'Polyester']]);
  assert.equal(fabricRows([rib('Red', 1)], [{ part: 'Body', composition: 'Cotton' }])[0].composition, 'Cotton');
});
test('without a knitting order: the sheet, else the dyeing order', () => {
  assert.deepEqual(fabricRows([], [{ part: 'Body', fabric: 'Jersey' }], [rib('Red', 5)]).map((r) => [r.fabric, r.kg]), [['Jersey', 0]]);
  assert.deepEqual(fabricRows([], [], [rib('Red', 5)]).map((r) => [r.fabric, r.kg]), [['Rib 4x2', 5]]); assert.deepEqual(fabricRows([], []), []);
});
