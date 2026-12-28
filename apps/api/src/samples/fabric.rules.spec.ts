import assert from 'node:assert/strict';
import { LISTS } from '../settings/lists';
import { SAMPLE_TYPE_NAMES, typeText } from './schedule.sheet';
import { test } from 'node:test';
import { clothOf, clothSteps, ClothLine, FabricFigures, fabricLines, fabricProblem, fabricState, matchKey, sampleGroup, sheetLines } from './fabric.rules';

const l = (x: Partial<FabricFigures> = {}): FabricFigures => ({ orderKg: 25, knitKg: 0, deliveredKg: 0, batch: null, dyedOn: null, knitClosedOn: null, deliveredOn: null, remarks: null, ...x });
test('balances as in the sheet: order less production, order less delivery', () => {
  const s = fabricState(l({ knitKg: 20, deliveredKg: 5 })); assert.deepEqual([s.knitLeft, s.dyed, s.dyeLeft, s.deliverLeft, s.knitDone, s.delivered], [5, 5, 20, 20, false, false]);
  assert.deepEqual([fabricState(l({ knitKg: 25, dyedOn: '2026-09-01' })).dyed, fabricState(l({ knitKg: 25, batch: 'Stock' })).dyed, fabricState(l({ knitKg: 25, texts: { dyedOn: 'Outside' } })).dyed, fabricState(l({ knitKg: 25, batch: '65841' })).dyed], [25, 25, 25, 0]); // a batch no. alone is a plan
  assert.equal(fabricState(l({ knitKg: 25, deliveredKg: 25 })).delivered, true);
});
test('a cancelled line has no balance; "Brush cancel" is no cancelled line', () => {
  assert.deepEqual([fabricState(l({ batch: 'Cancel' })).knitLeft, fabricState(l({ remarks: 'Cancel-05.09' })).deliverLeft, fabricState(l({ remarks: 'All Brush Cancel' })).knitLeft], [0, 0, 25]);
});
test('tapes and collars have no kg: their dates finish them', () => {
  const none = fabricState(l({ orderKg: null })); assert.deepEqual([none.knitDone, none.delivered, none.knitLeft], [false, false, 0]); assert.equal(fabricState(l({ orderKg: null, deliveredOn: '2026-09-01' })).delivered, true);
});
test('a line keeps its key from import to import; body and rib are lines of their own, and so is the same line twice', () => {
  const r = { buyer: 'B', sampleType: 'SMS', styleNo: ' 100 ', colour: 'Cloud  Cream', fabric: 'S/J', gsm: '160', orderKg: 25, knitKg: 0 }, a = fabricLines([r, { ...r, fabric: 'Rib' }, r, { ...r, styleNo: '' }]), b = fabricLines([{ ...r, knitKg: 25, remarks: 'late' }]);
  assert.equal(new Set(a.lines.map((x) => x.rowKey)).size, 4); assert.equal(a.lines[0].rowKey, b.lines[0].rowKey); assert.deepEqual(a.errors, ['Line 4: style is missing']); assert.equal(a.lines[0].matchKey, matchKey('100', 'SMS', 'cloud cream'));
});
test('the kinds of sample of the sheet', () => { assert.deepEqual(['SMS', 'PPS', 'Fit+PPS', 'Dev', 'Seal', null].map(sampleGroup), ['SMS', 'PP', 'PP', 'OTHER', 'OTHER', 'OTHER']); });
test('what cannot be right is refused', () => {
  const p = (x: object) => fabricProblem({ ...l({ knitKg: 10 }), ...x }, '2026-09-10');
  assert.equal(p({ deliveredKg: 10, knitStart: '2026-09-01', knitEnd: '2026-09-20' }), ''); assert.match(p({ deliveredKg: 11 }), /than knitted/); assert.match(p({ dyedOn: '2026-09-11' }), /future/); assert.match(p({ dyeStart: '2026-09-05', dyeEnd: '2026-09-04' }), /before its start/); assert.match(p({ knitEnd: '2026-02-30' }), /not valid/);
});
test('all fabrics of a colour together: the step is finished with the last of them', () => {
  const c = (x: Partial<ClothLine>): ClothLine => ({ ...l(), fabric: 'S/J', matchKey: 'k', month: '2026-09', changed: '2026-09-30', ...x }), one = clothOf([c({ knitKg: 25, knitClosedOn: '2026-09-03' }), c({ fabric: 'Rib', orderKg: 5, knitKg: 2 })], 0.97)!;
  assert.deepEqual([one.orderKg, one.knitKg, one.knitLeft, one.knit, one.fabrics], [30, 27, 3, null, 'S/J, Rib']);
  const two = clothOf([c({ knitKg: 24.5, knitClosedOn: '2026-09-03' }), c({ orderKg: 5, knitKg: 5 }), c({ batch: 'Cancel' })], 0.97)!; assert.deepEqual([two.knit, two.fabric], ['2026-09-30', null]); assert.equal(clothOf([c({ batch: 'Cancel' })], 1), undefined); assert.equal(clothOf([c({ knitKg: 25, knitClosedOn: '2026-09-03' }), c({ orderKg: null })], 1)!.knit, '2026-09-03');
  assert.deepEqual([clothSteps([two]), clothSteps([two, one]), clothSteps([two, undefined]), clothSteps([])], [{ knit: '2026-09-30' }, {}, {}, {}]);
});
test('a sample order sheet gives a line per fabric and colour, the kg by the pieces', () => {
  const s = sheetLines({ id: 's', styleNo: '7', buyer: 'B', type: 'SMS', group: 'SMS', round: 2, coll: null, created: '2026-09-02', merchandiser: null, fabric: [['Body', 'S/J', '12', '10 kg'], ['Neck', 'Rib', '1.2', '']], tna: { Knitting: { s: '2026-09-05', e: '2026-09-08' } }, colors: [{ id: 'a', color: 'Navy', qty: 3 }, { id: 'b', color: 'Red', qty: 1 }] });
  assert.deepEqual(s.map((x) => [x.colour, x.fabric, x.orderKg]), [['Navy', 'Body, S/J', 7.5], ['Navy', 'Neck, Rib', 0.9], ['Red', 'Body, S/J', 2.5], ['Red', 'Neck, Rib', 0.3]]); assert.equal(s[0].matchKey, '7|SMS|NAVY|R2'); assert.equal(s[0].knitEnd, '2026-09-08');
});
test('every spelling of a sample type becomes one name, in the order they are made', () => {
  assert.deepEqual(['PPS', 'Fit+PPS', 'PPS + Fitting', 'Dev', 'fit+Fitting', 'Strike Off', 'Own name', ''].map(typeText), ['PP', 'Fit + PP', 'Fit + PP', 'Development', 'Fit', 'Strike off', 'Own name', '']);
  assert.equal(sampleGroup('Fit + PP'), 'PP'); assert.deepEqual(LISTS.SAMPLE_TYPE.start, SAMPLE_TYPE_NAMES);
});
