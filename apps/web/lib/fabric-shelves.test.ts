import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRacks, leftOvers, readShelves, shelfName } from '../components/fabric/shelves';

const racks = defaultRacks('finished'), read = (rack: string, loc = 'F.ST') => readShelves(rack, loc, racks).map(shelfName).join(' ');

test('shelves are read the way the store writes them', () => {
  assert.equal(read('10.3'), '10.3');
  assert.equal(read('2.1+2'), '2.1 2.2');
  assert.equal(read('11.2/8.1/3.2/13B3'), '11.2 8.1 3.2 13B3');
  assert.equal(read('13d3'), '13D3');
  assert.equal(read('13 A3'), '13A3');
  assert.equal(read('13.D3/9.2'), '13D3 9.2');
  assert.equal(read('13/E3/A2'), '13E3 13A2');
  assert.equal(read('13E/2'), '13E2');
  assert.equal(read('13 I/1'), '13I1');
  assert.equal(read('13G2/C1/6.2+3/9.3/6.3'), '13G2 13C1 6.2 6.3 9.3');
  assert.equal(read('8.2//F3'), '8.2 13F3');
  assert.equal(read('', '13C3'), '13C3');
  assert.equal(read('1.3', '.NCL ST/F.ST'), 'NCL ST 1.3');
  assert.equal(read('13F3', '.NCL ST/F.ST/T.S'), 'NCL ST Tin Shed 13F3');
});

test('a part that is not clear is left out', () => {
  assert.equal(read('13.3'), ''); // which bay of rack 13?
  assert.equal(read('1.3/2/4.3'), '1.3 4.3');
  assert.equal(read('A7 UP/7 L3'), '');
  assert.equal(read('mahabub', 'NCL ST'), 'NCL ST');
  assert.equal(read('A2', 'NCL ST'), 'NCL ST'); // racks are in F.ST only
});

test('left-over fabric gets the buyer code of its job', () => {
  const [r] = leftOvers([{ b: 'Besrseller (Name It)', j: 'BSNMT 46014', c: 'Cream', f: 'Rib', ex: 110, rack: '12.2', loc: 'F.ST' }], racks);
  assert.deepEqual([r.b, r.j, r.kg, r.shelf], ['BS-NMT', '46014', 110, '12.2']);
});
