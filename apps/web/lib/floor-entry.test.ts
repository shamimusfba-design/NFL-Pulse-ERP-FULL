import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENTRY_GROUPS, ENTRY_NAME, formOf, Forms, myGroups, mostFor, rateOf } from './floor-entry';

const f = { garmentDefects: ['Skip stitch'], stages: [{ id: 'CUT_PANEL', name: 'Cut panel check', unit: 'pcs', line: false, limit: false, defects: ['Hole'], can: true }, { id: 'FABRIC', name: 'Fabric', unit: 'kg', line: false, limit: false, defects: ['Hole'], can: false }, { id: 'LINE_AUDIT', name: 'Audit', unit: 'pcs', line: true, limit: true, defects: [], can: false }], can: { knit: false, line: true, final: false, needle: true, stop: false, change: false, output: false } } as unknown as Forms;
test('a user sees only the forms of the own section', () => assert.deepEqual(myGroups(f).map((g) => g.ids), [['CUT_PANEL'], ['IN_LINE', 'END_LINE', 'NEEDLE']]));
test('every entry has one place and a name', () => { const ids = ENTRY_GROUPS.flatMap((g) => g.ids); assert.equal(new Set(ids).size, ids.length); assert.deepEqual([...ids].sort(), Object.keys(ENTRY_NAME).sort()); });
test('audits are measured in defective pieces, running checks in defects', () => {
  assert.deepEqual(rateOf(formOf(f, 'LINE_AUDIT'), 80, 4, 9), { name: 'OQL', value: 11.3 }); assert.deepEqual(rateOf(formOf(f, 'END_LINE'), 200, 4, 9), { name: 'DHU', value: 4.5 }); assert.deepEqual(rateOf(formOf(f, 'FABRIC'), 0, 0, 0), { name: 'Defect', value: null });
  assert.deepEqual([[ 'LINE_AUDIT', 80], ['PRE_FINAL', 200], ['FINAL', 125]].map(([id, n]) => mostFor(id as 'FINAL', n as number)), [3, 10, 7]);
});
