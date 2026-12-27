import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addStyles, cellTotal, emptyCells, formTotal, fromFile, newPo, newStyle, pasteCells, pastePos, problems, readDate, setPerPo, StyleForm, toCells, toOrder, toRows, hasPrint, withPrint, withSizes } from './order-entry';
import { LISTS, sizeSet } from './lists';

const filled = (): StyleForm => ({ ...newStyle(), styleNo: 'S1', fob: '3.5', pos: [{ ...newPo(), poNumber: 'P1', qty: '300', ccd: '2027-01-10' }] });

test('an empty form has nothing in it, and says what is missing', () => {
  const s = newStyle(); assert.equal([s.styleNo, s.item, s.fob, s.pos[0].poNumber, s.pos[0].qty, s.pos[0].ccd].join(''), '');
  assert.deepEqual(problems([s]), ['Enter a style']);
  assert.deepEqual(problems([{ ...s, styleNo: 'S1' }]), ['S1: PO']);
  assert.deepEqual(problems([{ ...s, styleNo: 'S1', pos: [{ ...newPo(), destination: 'DE' }] }]), ['S1: PO 1: PO number, pcs, CCD']);
  assert.deepEqual(problems([filled()]), []);
});
test('colour and size must be the PO total, or empty', () => {
  const s = { ...filled(), cells: toCells([{ color: 'Red', size: 'M', qty: 290 }]) };
  assert.deepEqual(problems([s]), ['S1: colour and size 290 of 300 pcs']);
  s.cells.rows[0].qty[0] = '300'; assert.deepEqual(problems([s]), []);
  assert.deepEqual(toOrder([s])[0], { styleNo: 'S1', itemDescription: undefined, fobPrice: 3.5, quantity: 300, breakdowns: [{ color: 'Red', colorCode: '', size: 'M', qty: 300 }], pos: [{ poNumber: 'P1', totalQty: 300, ccd: '2027-01-10' }] });
});
test('a table from Excel: sizes from the heading, code column, no totals', () => {
  const c = pasteCells(emptyCells(), 0, -1, 'Colour\tCode\t110\t116\tTotal\nRed\t19-1\t1,000\t20\t1020\nBlue\t19-2\t5\t\t5\nTotal\t\t1005\t20\t1025')!;
  assert.deepEqual(c.sizes, ['110', '116']); assert.equal(cellTotal(c), 1025); assert.deepEqual(c.rows.map((r) => [r.color, r.code]), [['Red', '19-1'], ['Blue', '19-2']]);
  assert.deepEqual(toRows(pasteCells(emptyCells(['S', 'M']), 0, -1, 'Red\t5\t6')!).map((r) => [r.color, r.size, r.qty]), [['Red', 'S', 5], ['Red', 'M', 6]]);
  assert.equal(pasteCells(emptyCells(), 0, 0, '5'), null, 'one value is a normal paste');
});
test('POs from Excel, with the dates people write', () => {
  assert.deepEqual(['2026-11-02', '02-11-26', '2/11/2026', '2-Nov-26', '02 November 2026', '31-02-26', 'x'].map(readDate), ['2026-11-02', '2026-11-02', '2026-11-02', '2026-11-02', '2026-11-02', '', '']);
  const p = pastePos([newPo()], 0, 'poNumber', 'PO No\tQty\tCCD\tCountry\nA1\t1,200\t02-11-26\tDE\nA2\t300\t2-Dec-26\tFR\nTotal\t1500', newPo)!;
  assert.deepEqual(p.map((x) => [x.poNumber, x.qty, x.ccd, x.destination]), [['A1', '1200', '2026-11-02', 'DE'], ['A2', '300', '2026-12-02', 'FR']]);
});
test('files of the same style come together, and a PO is not taken twice', () => {
  const file = (po: string, qty: number) => ({ styles: [{ styleNo: 'S9', totalQty: qty, metadata: { pricePerItem: 2.9, currency: 'USD' }, colors: [{ color: 'Red', colorCode: 'C', sizes: [{ size: 'm', qty, ean: '57' }] }], orderReferences: [{ reference: po, referenceType: 'PO', totalQty: qty, ccd: '2026-11-02T00:00:00.000Z', destination: 'CANADA', colors: [{ color: 'Red', colorCode: 'C', sizes: [{ size: 'm', qty, ean: '57' }] }] }] }] });
  const one = addStyles([newStyle()], fromFile(file('A', 48))).styles; assert.equal(one.length, 1); assert.equal(one[0].fob, '2.9'); assert.deepEqual(problems(one), []); assert.equal(toOrder(one)[0].breakdowns[0].ean, '57');
  const two = addStyles(one, fromFile(file('B', 12))); assert.equal(formTotal(two.styles), 60); assert.equal(two.styles[0].perPo, true); assert.deepEqual(problems(two.styles), []);
  assert.deepEqual(toOrder(two.styles)[0].pos.map((p: any) => [p.poNumber, p.breakdowns[0].qty, p.referenceType]), [['A', 48, 'PO'], ['B', 12, 'PO']]);
  assert.deepEqual(addStyles(two.styles, fromFile(file('a', 48))).twice, ['a']);
});
test('a file without a PO number or date stays empty there', () => {
  const s = fromFile({ styles: [{ styleNo: '', colors: [], orderReferences: [{ reference: '', totalQty: 10, colors: [] }] }] });
  assert.deepEqual(problems(s), ['Style 1: style number', 'Style 1: PO 1: PO number, CCD']);
});
test('one table or one per PO: nothing typed is lost', () => {
  const s = { ...filled(), pos: [filled().pos[0], newPo()], cells: toCells([{ color: 'Red', size: 'M', qty: 300 }]) }, split = setPerPo(s, true);
  assert.equal(cellTotal(split.pos[0].cells), 300); split.pos[1].cells = toCells([{ color: 'red', size: 'M', qty: 20 }]); assert.deepEqual(toRows(setPerPo(split, false).cells).map((r) => [r.color, r.qty]), [['Red', 320]]);
});
test('print and embroidery are ticked apart', () => {
  assert.equal(withPrint('', 'Embroidery', true), 'Embroidery'); assert.equal(withPrint('Embroidery', 'Print', true), 'Print + Embroidery'); assert.equal(withPrint('Print + Embroidery', 'Print', false), 'Embroidery'); assert.equal(withPrint('Print', 'Print', false), 'None'); assert.equal(hasPrint('None', 'Print'), false);
});

test('a size set changes the columns and keeps every typed quantity', () => {
  const c = withSizes({ sizes: ['XS', 'S', 'M'], rows: [{ color: 'Red', code: '', qty: ['', '5', '7'] }] }, ['S', 'XXL']);
  assert.deepEqual(c, { sizes: ['S', 'XXL', 'M'], rows: [{ color: 'Red', code: '', qty: ['5', '', '7'] }] });
});
test('a size set of Settings is a name and its sizes', () => {
  assert.deepEqual(sizeSet('OVS, age: 5-6, 6-7,7-8'), { name: 'OVS, age', sizes: ['5-6', '6-7', '7-8'] });
  for (const bad of ['5-6, 6-7', 'OVS:', ': S, M', 'X: S, s']) assert.equal(sizeSet(bad), null, bad);
  assert.ok(LISTS.SIZE_SET.start!.every((v) => sizeSet(v)));
});
test('lace goes to the server with the facts of the file', () => {
  const s = { ...newStyle(), styleNo: 'A1', lace: true, more: { metadata: { currency: 'USD' } } };
  assert.deepEqual((toOrder([s])[0] as any).metadata, { currency: 'USD', lace: true });
});
