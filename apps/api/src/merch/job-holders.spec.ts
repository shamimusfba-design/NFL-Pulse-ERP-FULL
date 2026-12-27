import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holderFor, holdersOf } from './job-holders';

test('leaders, the head and a shared login hold no job', () => {
  const u = (id: string, name: string, head = false) => ({ id, name, head });
  assert.deepEqual(holdersOf([u('1', 'Asha Rahman'), u('2', 'Biplob Khan'), u('3', 'Bulk Merchandising User'), u('4', 'Chandan', true), u('5', 'Dina')], ['Biplob']).map((p) => p.id), ['1', '5']);
});
test('a job goes to the merchandiser of its sub-brand', () => {
  const line = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  assert.equal(holderFor(line), 'a'); assert.equal(holderFor(line, 'b'), 'b'); assert.equal(holderFor(line, 'x'), 'a'); // entered by another merchandiser
  assert.equal(holderFor([], 'x'), 'x'); assert.equal(holderFor(undefined, 'x'), 'x'); assert.equal(holderFor(undefined), undefined);
});
