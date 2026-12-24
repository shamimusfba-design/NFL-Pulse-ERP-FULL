import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldName, problemOf, restOf, rowState, shipOf } from './imports';

test('a row is new, a change or a problem', () => {
  const there = new Set(['48515']);
  assert.deepEqual([rowState({ status: 'VALID', jobNo: '48515' }, there), rowState({ status: 'VALID', jobNo: '48516' }, there), rowState({ status: 'ERROR', jobNo: '48515' }, there)], ['CHANGE', 'NEW', 'PROBLEM']);
  assert.equal(problemOf({ errors: null }), ''); assert.equal(shipOf({ exFactoryDate: '2027-01-01', cargoClosingDate: null }), '2027-01-01');
});
test('field names read like words and empty values are left out', () => {
  assert.deepEqual(['orderQty', 'fabricRequiredKg', 'smv', 'sewingStartDate', 'efficiencyPct'].map(fieldName), ['Order qty', 'Fabric required kg', 'SMV', 'Sewing start date', 'Efficiency %']);
  assert.deepEqual(restOf({ jobNo: '1', __dataset: 'x', smv: 5, gsm: '', aopEnd: null, colours: ['a'] }), [['smv', 5]]);
});
