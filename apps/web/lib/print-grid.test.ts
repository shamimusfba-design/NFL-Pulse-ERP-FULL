import assert from 'node:assert/strict';
import test from 'node:test';
import type { PartRow } from './garment-parts';
import { coloursIn, copyTo, nameType, toGrid, toRows } from './print-grid';

const row = (x: Partial<PartRow>): PartRow => ({ kind: 'PRINT', part: 'Chest', type: 'Puff', clr: 3, colors: [], note: '', ...x });
const CHEST = [row({}), row({ type: 'Rubber', clr: 2 }), row({ type: 'Pigment', clr: 1 }), row({ kind: 'EMB', type: 'Flat', clr: null })];
test('chest with 3 puff, 2 rubber, 1 pigment and embroidery is one line of 6 colours, and nothing is lost on the way back', () => {
  const C = ['Black', 'Navy', 'Pink', 'White'], rows = [...CHEST, row({ part: 'Back', colors: ['Black', 'Navy'] }), row({ part: 'Back', type: 'Foil', clr: 1, colors: ['Pink'] })], g = toGrid(rows, C);
  assert.equal(g.White.length, 1); assert.equal(g.Black.length, 2); assert.equal(coloursIn(g.White[0]), 6); assert.equal(g.White[0].emb[0].type, 'Flat');
  assert.deepEqual(toRows(g, C), rows);
  assert.equal(toRows(toGrid([row({}), row({})], C), C).length, 2); // the same print twice on a part stays two
});
test('4 colours with front and back are 8 prints after one copy, and one row each for all colours', () => {
  const C = ['A', 'B', 'C', 'D'], g = copyTo(toGrid([row({ colors: ['A'] }), row({ part: 'Back', colors: ['A'] }), row({ part: 'Neck', colors: ['B'] })], C), 'A');
  assert.equal(Object.values(g).flat().length, 8); assert.deepEqual(toRows(g, C), [row({}), row({ part: 'Back' })]);
});
test('pieces of several colours are shared out and keep their sum', () => {
  const C = ['A', 'B', 'C'], back = toRows(toGrid([row({ pcs: 100 })], C, { A: 500, B: 300, C: 199 }), C);
  assert.equal(back.reduce((a, r) => a + r.pcs!, 0), 100); assert.equal(back.length, 3); assert.deepEqual(toRows(toGrid([row({})], []), []), [row({})]);
});
test('a type chosen for a part that had none counts for that part on every colour, other parts keep theirs open', () => {
  const C = ['A', 'B'], g = nameType(toGrid([row({ type: '', clr: 2 }), row({ part: 'Back', type: '' }), row({ kind: 'EMB', type: '', clr: null })], C), 'print', 'Chest', 'Puff');
  assert.deepEqual(toRows(g, C), [row({ clr: 2 }), row({ kind: 'EMB', type: '', clr: null }), row({ part: 'Back', type: '' })]);
});
