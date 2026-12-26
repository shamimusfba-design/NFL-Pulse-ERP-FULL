import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromFile, newStyle, toOrder, addStyles, styleUsed } from './order-entry';
import { dueText, isSet, jobPictures, picturesDue, setTicked, unitOf } from './pictures';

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
test('a top and bottom set needs a picture of the top and one of the bottom', () => {
  assert.deepEqual(picturesDue({ set: true }), ['front', 'bottom']); assert.deepEqual(picturesDue({ set: true, front: 'x', bottom: 'y', bottomBackPrint: true }), ['bottomBack']);
  assert.deepEqual(picturesDue({ front: 'x', bottomBackPrint: true }), []);
  assert.equal(dueText([{ styleNo: 'S1', pictures: { set: true, front: 'x' } }]), 'Bottom front picture due');
});
test('one picture for all styles of a job', () => {
  const l = [{ pictures: undefined }, { pictures: { front: 'two', fromFile: true } }];
  assert.equal(jobPictures(l).front, 'two'); assert.equal(jobPictures([{ pictures: { front: undefined } }, l[1]]).front, undefined); assert.deepEqual(jobPictures([{}]), {});
  // The bottom of a set is often the second style of the job.
  assert.deepEqual(setTicked({ front: 'one' }, true, [{ pictures: { front: 'one' } }, l[1]]), { front: 'one', set: true, bottom: 'two' });
  assert.deepEqual(setTicked({ front: 'one', set: true, bottom: 'two' }, false, []), { front: 'one', set: false, bottom: 'two' });
});
test('a set is known by its name', () => {
  for (const t of ['PJA SHORT+ PRINT PYJAMAS', 'SHORT SET', 'LS tee and pants', 'SS TS w lace & Shorts', 'Top & BTM', 'SL frock Dress w lace & Legging', 'AOP LS nightwear shirt w collar and Plazoo']) assert.equal(isSet(t), true, t);
  for (const t of ['Tank Top w waist knot', 'Waist belt shorts w side pocket and drawstring', 'L/S TOP JRS NOOS', 'Set in sleeve tee', 'LS hoodie w cuff & btm rib', 'LS body w shlder and btm snap btn', '', undefined]) assert.equal(isSet(t), false, String(t));
});
test('the pictures of a set go with the order', () => {
  const s = fromFile({ styles: [{ styleNo: 'S1', picture: 'data:x', styleDescription: 'SHORT SET', orderReferences: [{ reference: 'P1', totalQty: 5, ccd: '2030-01-02' }] }] })[0]; assert.equal(s.pictures?.set, true);
  const out = toOrder([{ ...s, pictures: { front: 'a', set: true, bottom: 'b', bottomBack: 'c', bottomBackPrint: true } }])[0]; assert.deepEqual([out.topBottom, out.bottomImageUrl, out.bottomBackImageUrl, out.bottomBackPrint], [true, 'b', 'c', true]);
  assert.equal('bottomImageUrl' in toOrder([{ ...s, pictures: { front: 'a', set: false, bottom: 'b' } }])[0], false);
});
test('the sheet of the buyer names a set', () => {
  const one = (set?: boolean) => fromFile({ styles: [{ styleNo: 'S1', styleDescription: 'X', metadata: { sheet: { set } }, orderReferences: [] }] })[0].pictures?.set;
  assert.equal(one(true), true); assert.equal(one(), undefined);
});
test('one style of a set counts sets, two styles count pcs', () => {
  const set = { pictures: { front: 'x', set: true } }; assert.deepEqual([unitOf([set]), unitOf([set, {}]), unitOf([{}])], ['sets', 'pcs', 'pcs']);
});
