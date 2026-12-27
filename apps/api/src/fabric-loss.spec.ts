import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fabricLoss, greigeKg, LossInput } from './fabric-loss';

const f = (fabric: string, x: Partial<LossInput> = {}) => { const l = fabricLoss({ fabric, colour: 'Navy', ...x }); return [l.row, l.pct]; };
test('greige is the finished fabric divided by what is left after the loss', () => { assert.equal(greigeKg(90, 10), 100); assert.equal(greigeKg(1000, 12), 1137); assert.equal(greigeKg(1000, 0), 1000); assert.throws(() => greigeKg(10, 100)); });
test('each fabric finds its line of the matrix', () => {
  assert.deepEqual([f('S/J'), f('S/J 100% Cotton', { colour: 'Black' }), f('1x1 Rib'), f('S/J', { count: '16/1 CD' }), f('Terry', { count: '34/1 CB+16/1 CD' })], [['COMBED', 12], ['COMBED', 8], ['RIB', 9], ['CARDED', 12], ['COMBED', 12]]);
  assert.deepEqual([f('Top Ctn, CVC Terry'), f('60/40 CVC S/J'), f('PC S/J'), f('CM S/J'), f('Vis H/J'), f('S/J', { composition: '60% cotton 40% polyester' }), f('S/J', { composition: '35% cotton 65% polyester' })], [['BINDING', 8], ['CVC', 6], ['PC', 6], ['COTTON_MODAL', 11], ['VISCOSE', 10], ['CVC', 6], ['PC', 6]]);
  assert.deepEqual([f('S/J', { composition: '100% polyester' }), f('S/J', { composition: '100% Modal' }), f('S/J', { colour: 'Grey Melange' }), f('Flat knit collar', { colourKg: 50 }), f('S/J', { colour: 'RFD Blue' })], [['POLYESTER', 3], ['MODAL', 6], ['GREY_MELANGE', 11], ['COLLAR', 2], ['GARMENT_DYE', 4]]);
});
test('spandex, peach, brush and the quantity of the colour are added', () => {
  assert.deepEqual([f('L/S/J'), f('2x2 L/Rib'), f('FFL 2X1 RIB'), f('S/J', { composition: '95% Cotton 5% Elastane' })], [['COMBED', 13], ['RIB', 10], ['RIB', 10], ['COMBED', 13]]);
  assert.deepEqual([f('Fleece', { finishing: 'Brush' }), f('S/J', { finishing: ['Peach Finish'] }), f('S/J', { finishing: 'Brush & Peach' })], [['COMBED', 16], ['COMBED', 15], ['COMBED', 18]]);
  assert.deepEqual([199, 200, 1499, 1500, 3000, 3001].map((colourKg) => f('S/J', { colourKg })[1]), [15, 12, 12, 11, 11, 10.5]);
  assert.deepEqual([f('L/S/J', { finishing: 'Y/D & Mild Peach', colourKg: 100 }), f('Vis S/J', { yarnDyed: true })], [['YARN_DYED', 4], ['YARN_DYED_VISCOSE', 7]]);
});
test('what is taken for granted is said, and an unknown fabric too', () => {
  assert.deepEqual(fabricLoss({ fabric: 'S/J' }).assumed, ['100% cotton', 'combed', 'with enzyme']); assert.deepEqual(fabricLoss({ fabric: 'S/J 100% combed cotton' }).assumed, ['with enzyme']);
  assert.equal(fabricLoss({ fabric: 'S/J' }).known, true); assert.equal(fabricLoss({ fabric: 'Imported' }).known, false); assert.equal(fabricLoss({ fabric: '' }).known, false);
});
test('a figure the factory changed is used', () => { assert.equal(fabricLoss({ fabric: 'L/S/J', colour: 'Navy' }, { 'COMBED:1': 11, SPANDEX: 2 }).pct, 13); assert.equal(fabricLoss({ fabric: 'L/S/J', colour: 'Black' }, { 'COMBED:1': 11 }).pct, 9); });
