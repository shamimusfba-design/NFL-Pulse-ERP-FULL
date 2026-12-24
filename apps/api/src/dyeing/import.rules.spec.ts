import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeReport, splitEntries } from './import.rules';

const l = (p: object = {}) => ({ m: '2026-06', b: 'OVS', j: '48104', c: 'Black', f: 'S/J', gsm: '160', sl: '1', rt: 100, ...p });
const old = (id: string, p: object = {}, source = 'IMPORT') => ({ id, source, data: l(p) });

test('a line that is in both keeps its id and what only the ERP knows', () => {
  const m = mergeReport([old('a', { ol: 'x', ship: '2026-12-01' }), old('b', { c: 'White' }), old('c', { c: 'Red' }), old('z', { m: '2026-05' })], [l({ dt: 50 }), l({ c: 'White' }), l({ c: 'Blue' })]);
  assert.deepEqual([m.update.map((u) => [u.id, u.data.dt, u.data.ol, u.data.ship]), m.same, m.add.map((x) => x.c), m.gone], [[['a', 50, 'x', '2026-12-01']], ['b'], ['Blue'], ['c']]); // June only: May is not in the file
});
test('changed GSM or slot is still the same line; two equal lines stay two', () => {
  assert.deepEqual(mergeReport([old('a')], [l({ gsm: '180', sl: '2' })]).update.map((u) => u.id), ['a']);
  const m = mergeReport([old('a'), old('b')], [l(), l(), l()]); assert.deepEqual([m.same.length, m.add.length], [2, 1]);
});
test('a line made from an order is taken over by the report and never counted as gone', () => {
  assert.deepEqual(mergeReport([old('o', { m: '2026-08' }, 'ORDER')], [l()]).update.map((u) => u.id), ['o']); assert.deepEqual(mergeReport([old('o', { j: '1' }, 'ORDER')], [l()]).gone, []);
});
test('entries up to the report date are in its figures', () => {
  const s = splitEntries({ a: [{ d: '2026-06-01' }, { d: '2026-06-03' }], b: [{ d: '2026-06-01' }] }, (id) => id === 'a', '2026-06-02');
  assert.deepEqual(s, { stay: { a: [{ d: '2026-06-03' }], b: [{ d: '2026-06-01' }] }, covered: { a: [{ d: '2026-06-01' }] } });
});
