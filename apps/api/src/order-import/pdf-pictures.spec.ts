import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawn, smaller, stylePictures, toBmp } from './pdf-pictures';
import { pictureOf, PICTURE } from '../order.rules';

test('the largest picture is the garment; logos, strips and small marks are not', () => {
  const at = (w: number, h: number, name: string) => [[10, null], [12, [w, 0, 0, h, 50, 50]], [85, [name, 1, 1]], [11, null]] as [number, any][];
  const ops = [...at(200, 40, 'strip'), ...at(35, 35, 'logo'), ...at(100, 130, 'garment'), ...at(60, 60, 'label')];
  assert.deepEqual(drawn({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) }), ['garment', 'label']);
  // Inside a scaled frame it is as large as it looks on the paper.
  assert.deepEqual(drawn({ fnArray: [10, 12, 12, 82, 11], argsArray: [null, [0.1, 0, 0, 0.1, 0, 0], [300, 0, 0, 300, 0, 0], ['small', 1, 1], null] }), []);
});
test('a picture becomes a BMP: bottom row first, blue first, see-through is white', () => {
  const b = toBmp({ width: 1, height: 2, data: [255, 0, 0, 255, 9, 9, 9, 0] });
  assert.equal(b.toString('latin1', 0, 2), 'BM'); assert.equal(b.length, 54 + 8); assert.deepEqual([...b.subarray(54, 57)], [255, 255, 255]); assert.deepEqual([...b.subarray(58, 61)], [0, 0, 255]);
  assert.deepEqual([smaller({ width: 2000, height: 1000, data: new Uint8Array(6e6) }, 900)].map((x) => [x.width, x.height, x.data.length]), [[666, 333, 666 * 333 * 3]]);
});
test('a file without a readable picture is no error', async () => { assert.equal((await stylePictures(Buffer.from('no pdf'), ['S1'])).size, 0); });
test('which picture is still due', () => {
  assert.equal(pictureOf({}, true), 'FRONT_DUE'); assert.equal(pictureOf({}, false), null); assert.equal(pictureOf({ imageUrl: 'x' }, true), 'ADDED');
  assert.equal(pictureOf({ imageUrl: 'x', topBottom: true }, true), 'BOTTOM_DUE'); assert.equal(pictureOf({ imageUrl: 'x', topBottom: true, bottomImageUrl: 'y', bottomBackPrint: true }, true), 'BACK_DUE'); assert.equal(pictureOf({ imageUrl: 'x', topBottom: true, bottomImageUrl: 'y' }, true), 'ADDED'); assert.equal(pictureOf({ imageUrl: 'x', bottomBackPrint: true }, true), 'ADDED');
  assert.equal(pictureOf({ imageUrl: 'x', backPrint: true }, true), 'BACK_DUE'); assert.equal(pictureOf({ imageUrl: 'x', backPrint: true, backImageUrl: 'y' }, true), 'ADDED');
  assert.ok(PICTURE.test('/api/uploads/items/0a-1b.jpg')); assert.ok(!PICTURE.test('https://example.com/a.jpg')); assert.ok(!PICTURE.test('javascript:alert(1)'));
});
