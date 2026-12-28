import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanInfo, colourKey, daysProblem, enough, Ledger, needOfSheet, qtyProblem } from './sample-qty.rules';

const l = (x: Partial<Ledger> = {}): Ledger => ({ key: 'k', finishKg: 10, knitKg: 12, knit: 0, grey: 0, dye: 0, deliver: 0, cut: 0, priority: false, ...x });
test('a colour keeps its key from month to month; another round is another sample', () => {
  assert.equal(colourKey('ONLY|A1', 'SMS', 1, ' navy  blue'), colourKey('ONLY|A1', 'SMS', 1, 'Navy Blue')); assert.notEqual(colourKey('ONLY|A1', 'PP', 1, 'Navy'), colourKey('ONLY|A1', 'PP', 2, 'Navy'));
});
test('the kg of the order sheet are shared by the pieces of the colours', () => {
  assert.deepEqual(needOfSheet([['Body', 'S/J', '20 kg', '18'], ['Rib', '1x1', '4', '3']], 5, 20), { knitKg: 6, finishKg: 5.25 }); assert.deepEqual(needOfSheet(null, 5, 20), { knitKg: null, finishKg: null });
});
test('finished: kg by the share that counts as all, pieces one by one, never without a need', () => {
  assert.equal(enough(l({ knit: 11.7 }), 'KNIT', 4, 0.97), true); assert.equal(enough(l({ dye: 9 }), 'DYE', 4, 0.97), false); assert.equal(enough(l({ finishKg: null, dye: 99 }), 'DYE', 4, 0.97), false);
  assert.equal(enough(l({ cut: 99 }), 'CUT', 100, 0.97), false); assert.equal(enough(l({ cut: 100 }), 'CUT', 100, 0.97), true);
});
test('no more can be delivered than was dyed, in either order of the entries', () => {
  assert.equal(qtyProblem('DELIVER', 5, 4, l({ dye: 9 })), ''); assert.match(qtyProblem('DELIVER', 6, 4, l({ dye: 9 })), /delivered than dyed/); assert.match(qtyProblem('DYE', 2, 0, l({ deliver: 3 })), /delivered already/);
  assert.match(qtyProblem('CUT', 1.5, 0, l()), /whole/); assert.match(qtyProblem('KNIT', -1, 0, l()), /not valid/);
});
test('grey fabric: no more to dyeing than knitted; the texts of a section stay when the other one writes', () => {
  assert.match(qtyProblem('GREY', 6, 0, l({ knit: 5 })), /than knitted/); assert.match(qtyProblem('KNIT', 2, 0, l({ grey: 3 })), /delivered already/); assert.equal(qtyProblem('GREY', 5, 0, l({ knit: 5 })), '');
  assert.deepEqual(cleanInfo({ machine: 'S-1', gsm: '160' }, { batch: ' B 7 ', gsm: '', other: 'x' }), { machine: 'S-1', batch: 'B 7' });
});
test('the T&A days of a section: real days, the end not before the start', () => {
  assert.equal(daysProblem({ knitStart: '2027-01-02', knitEnd: '2027-01-02', dyeEnd: '2027-01-05' }), ''); assert.match(daysProblem({ dyeStart: '2027-01-06', dyeEnd: '2027-01-05' }), /before its start/); assert.match(daysProblem({ knitEnd: '2027-02-30' }), /not valid/);
});
