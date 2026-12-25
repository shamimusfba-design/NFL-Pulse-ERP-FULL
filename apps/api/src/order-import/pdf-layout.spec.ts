import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutText } from './pdf-layout';

const at = (str: string, x: number, y: number, width = str.length * 5) => ({ str, width, transform: [9, 0, 0, 9, x, y] });
const up = (str: string, x: number, y: number) => str.split('').map((c, i) => ({ str: c, width: 5, transform: [0, 9, -9, 0, x, y + i * 5] }));

test('columns are kept apart by a tab, words of one text by a space', () => {
  assert.equal(layoutText([at('Total', 300, 700), at('Black', 30, 690), at('NOOS', 60, 690), at('12', 300, 690)]), '\tTotal\nBlack NOOS\t12');
});
test('upright size names become one line, in the order of the columns', () => {
  assert.equal(layoutText([at('Business', 30, 710), at('Model', 30, 690), ...up('XL', 330, 700), ...up('Size', 200, 700), ...up('S', 300, 700)]), 'Business\nSize | S | XL\nModel');
});
