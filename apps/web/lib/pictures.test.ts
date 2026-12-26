import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromFile, newStyle, toOrder, addStyles, styleUsed } from './order-entry';
import { dueText, picturesDue } from './pictures';

test('the front picture is always needed, the back only with a print on it', () => {
  assert.deepEqual(picturesDue(), ['front']); assert.deepEqual(picturesDue({ front: 'x' }), []);
  assert.deepEqual(picturesDue({ front: 'x', backPrint: true }), ['back']); assert.deepEqual(picturesDue({ front: 'x', back: 'y', backPrint: true }), []);
  assert.deepEqual(picturesDue({ backPrint: true }), ['front', 'back']);
  assert.equal(dueText([{ styleNo: 'S1' }]), 'Front picture due'); assert.equal(dueText([{ styleNo: 'S1', pictures: { front: 'x' } }]), '');
  assert.equal(dueText([{ styleNo: 'S1' }, { styleNo: 'S2', pictures: { front: 'x', backPrint: true } }]), 'S1: front picture due · S2: back picture due');
});
test('the picture of the file is the front, and goes with the order', () => {
  const file = { styles: [{ styleNo: 'S1', picture: 'data:x', orderReferences: [{ reference: 'P1', totalQty: 5, ccd: '2030-01-02' }] }] }, [s] = fromFile(file);
  assert.deepEqual(s.pictures, { front: 'data:x', fromFile: true });
  const out = toOrder([{ ...s, pictures: { front: '/api/uploads/items/a.jpg', back: '/api/uploads/items/b.jpg', backPrint: true, fromFile: true } }])[0];
  assert.deepEqual([out.itemImageUrl, out.backImageUrl, out.backPrint], ['/api/uploads/items/a.jpg', '/api/uploads/items/b.jpg', true]);
  assert.equal('itemImageUrl' in toOrder([{ ...s, pictures: undefined }])[0], false);
});
test('a second file of the same style brings a picture only when there is none', () => {
  const one = (ref: string, picture?: string) => fromFile({ styles: [{ styleNo: 'S1', picture, orderReferences: [{ reference: ref, totalQty: 5, ccd: '2030-01-02' }] }] });
  assert.equal(addStyles(one('P1', 'mine'), one('P2', 'new')).styles[0].pictures?.front, 'mine');
  assert.equal(addStyles(one('P1'), one('P2', 'new')).styles[0].pictures?.front, 'new');
  assert.equal(styleUsed({ ...newStyle(), pictures: { front: 'x' } }), true);
});
