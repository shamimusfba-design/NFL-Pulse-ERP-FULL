import assert from 'node:assert/strict';
import test from 'node:test';
import { Box, nextBox } from './keys';

const at = (col: number, row: number, w = 80): Box => ({ left: col * 100, right: col * 100 + w, top: row * 40, bottom: row * 40 + 30 });
test('a sheet: one box right, left, down and up, and nowhere past the edge', () => {
  const sheet = [at(0, 0), at(1, 0), at(2, 0), at(0, 1), at(1, 1), at(2, 1)], go = (i: number, way: any) => { const rest = sheet.filter((_, k) => k !== i), n = nextBox(sheet[i], rest, way); return n < 0 ? -1 : sheet.indexOf(rest[n]); };
  assert.deepEqual([go(0, 'right'), go(1, 'left'), go(1, 'down'), go(4, 'up')], [1, 0, 4, 1]);
  assert.deepEqual([go(2, 'right'), go(3, 'left'), go(4, 'down'), go(0, 'up')], [-1, -1, -1, -1]);
});
test('down skips a row whose box in this column is closed', () => assert.equal(nextBox(at(1, 0), [at(0, 1), at(1, 2)], 'down'), 1));
test('down from the last column of a form goes to the nearest box of the next line', () => assert.equal(nextBox(at(3, 0), [at(0, 1), at(1, 1)], 'down'), 1));
