import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { blankLine, changed, copied, extraOf, fromExcel, type Garments, garmentsOf, lineProblem, perColour, requiredOf, toBody, toLine } from './checklist';
import { checklistBook } from './checklist-xlsx';
import { parseChecklists, planChecklists } from './trims-checklist';

const G: Garments = garmentsOf({ quantity: 1000, breakdowns: [{ color: 'Black', qty: 400 }, { color: 'White', qty: 300 }, { color: 'Black', qty: 300 }] });
const need = (over: Parameters<typeof blankLine>[0]) => requiredOf(blankLine(over), G);

test('required is garments x per piece x (1 + extra %)', () => {
  assert.deepEqual(G.colours, [{ name: 'Black', qty: 700 }, { name: 'White', qty: 300 }]);
  assert.equal(need({ perPc: '5', wastePct: '3' }), 5150); // five buttons
  assert.equal(need({ perPc: '1', wastePct: '10' }), 1100); // not 1101
  assert.equal(need({ perPc: '5', wastePct: '3', forColour: 'White' }), 1545);
  assert.equal(need({ perPc: '0.004', wastePct: '5', unit: 'cone' }), 4.2);
  assert.equal(need({ perPc: '', wastePct: '3', typedQty: '84' }), 84); // cartons
  assert.equal(need({ perPc: '1', forColour: 'Red' }), 0);
  assert.match(lineProblem(blankLine({ perPc: '1', forColour: 'Red' }), G), /no colour Red/);
});

test('the usual extra % comes from the factory matrix and gives way to a typed one', () => {
  assert.deepEqual(['Sewing Thread', 'Hang Tag+String', 'Carton', 'Something new'].map((name) => extraOf({ name, forColour: '' }, G)), ['3', '1', '1', '3']);
  assert.equal(extraOf({ name: 'Zipper', forColour: '' }, { qty: 2600, colours: [{ name: 'Black', qty: 1300 }, { name: 'White', qty: 1300 }] }), '2');
  // each colour takes its own %: 3% on 1,000 and 2% on 3,000 pieces
  assert.equal(extraOf({ name: 'Zipper', forColour: '' }, { qty: 4000, colours: [{ name: 'Black', qty: 1000 }, { name: 'White', qty: 3000 }] }), '2.25');
  const l = changed(blankLine({ wastePct: '' }), { name: 'Hang Tag' }, G);
  assert.equal(l.wastePct, '1');
  assert.equal(changed({ ...l, wastePct: '4' }, { name: 'Zipper' }, G).wastePct, '4');
  assert.equal(need({ perPc: '5', wastePct: '3', unit: 'gross' }), 35.76); // 5,150 buttons
});

test('one row per garment colour adds up to the order', () => {
  const rows = perColour(blankLine({ id: 'L1', name: 'Zipper', wastePct: '0', imported: true }), G);
  assert.deepEqual(rows.map((r) => [r.id, r.colour, requiredOf(r, G), r.imported]), [['L1', 'Black', 700, true], [undefined, 'White', 300, true]]);
});

test('a copied list starts new: no ids, no typed quantity, no colour of the other job', () => {
  const [a, b] = copied([{ id: 'X', name: 'Thread', colour: 'Red', forColour: 'Red', perPc: '0', requiredQty: '40', wastePct: 0, unit: 'cone' }, { id: 'Y', name: 'Button', colour: 'Black', forColour: 'Black', perPc: '5.0000', wastePct: '3' }], G);
  assert.deepEqual([a.id, a.colour, a.forColour, a.typedQty, b.forColour, b.perPc], [undefined, '', '', '', 'Black', '5']);
  assert.deepEqual(toBody([a, blankLine()]).lines.length, 1);
  assert.equal(toLine({ name: 'Carton', perPc: '0.0000', requiredQty: '84.00' }).typedQty, '84');
});

test('the downloaded Excel is read back as it was, by the store too', () => {
  const lines = [
    blankLine({ name: 'Button', colour: 'Horn', size: '18L', perPc: '5', wastePct: '3', supplier: 'Button Co', imported: true }), blankLine({ name: 'Care Label', spec: 'NOF' }),
    blankLine({ name: 'Nylon Zipper', colour: 'White', forColour: 'White', wastePct: '5' }), blankLine({ name: 'Sewing Thread', colour: 'Black', size: '210 m', unit: 'cone', perPc: '', typedQty: '40' }), blankLine({ name: 'Carton', perPc: '0.052', wastePct: '1' }),
  ];
  const head = { buyer: 'ONLY', job: '90001 2nd', style: '11112222', styleName: 'TEST TEE', garment: '', po: 'P1', fabric: '', print: '', ship: '', merchandiser: 'Rahim', updated: '2026-12-26' };
  const wb = XLSX.read(XLSX.write(checklistBook(head, lines, G), { type: 'buffer', bookType: 'xlsx' })), { lists } = parseChecklists(wb, XLSX.utils);
  assert.equal(lists.length, 1);
  const [l] = lists;
  assert.deepEqual([l.jobNo, l.buyer, l.styleNo, l.orderQty, l.merchandiser, l.updated], ['90001 2nd', 'ONLY', '11112222', 1000, 'Rahim', '2026-12-26']);
  assert.deepEqual(l.items.map((i) => [i.name, i.colour, i.size, i.unit, i.qty, i.imported, i.supplier]), [
    ['Button', 'Horn', '18L', 'PCS', 5150, true, 'Button Co'], ['Care Label', '', '', 'PCS', 1030, false, ''], ['Nylon Zipper', 'White', '', 'PCS', 315, false, ''], ['Sewing Thread', 'Black', '210 m', 'CONES', 40, false, ''], ['Carton', '', '', 'PCS', 53, false, '']]);
  const [plan] = planChecklists([], lists, '2026-12-26'), store = plan.job.items;
  assert.deepEqual([store[0].imported, store[0].perPiece, store[0].pieces, store[0].totalOrderQty, store[2].pieces, store[3].perPiece], [true, 5, 1000, 5150, 300, undefined]);
  const plain = { ...plan.job, items: store.map((i) => ({ ...i, imported: undefined })) }, [again] = planChecklists([plain], lists, '2026-12-26');
  assert.deepEqual([again.marked.map((i) => i.itemName), again.added.length, again.changed.length], [[store[0].itemName], 0, 0]);
  assert.deepEqual(fromExcel(l, G).map((x) => [x.name, x.perPc, x.forColour, requiredOf(x, G)]), [['Button', '5', '', 5150], ['Care Label', '1', '', 1030], ['Nylon Zipper', '1', 'White', 315], ['Sewing Thread', '', '', 40], ['Carton', '0.052', '', 53]]);
});
