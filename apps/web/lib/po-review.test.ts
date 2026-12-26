import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formValue, fromFile } from './order-entry';
import { factRows, noteTexts, notInFile, placeRows, sharedRows, sheetStyles, jobHead, colourTotals } from './po-review';

const colors = [{ color: 'Red', colorCode: '19-1', sizes: [{ size: 'S', qty: 40, ean: '57' }, { size: 'M', qty: 60, ean: '58' }] }];
const po = (reference: string, ccd: string, sheet: object = {}, more: object = {}) => ({ reference, referenceType: 'PO', totalQty: 100, ccd, colors, metadata: { sheet, ...more }, deliveries: [{ lineNo: 1, destination: 'A', qty: 60, ccd, boxes: 6, perBox: 10, pack: 'MIX' }, { lineNo: 2, destination: 'B', qty: 40, ccd, boxes: 4, perBox: 10, pack: 'MIX' }] });
const style = (styleNo: string, sheet: object, pos: object[], price = 2) => ({ styleNo, totalQty: pos.length * 100, colors, orderReferences: pos, metadata: { pricePerItem: price, currency: 'USD', sheet } });
const cloth = { part: 'Shell', fabric: 'RIB', composition: '100% Cotton', gsm: 200 }, tag = { name: 'Hang Tag', ref: 'H1' };
const two = () => fromFile({ styles: [
  style('S1', { category: 'Top', fabrics: [cloth], trims: [tag, { name: 'Zipper' }] }, [po('P1', '2030-05-20', { payment: 'Net 90 days', notes: 'Same note' }), po('P2', '2030-05-06', { payment: 'Net 90 days', orderType: 'MAIN', notes: 'Same note' })]),
  style('S2', { category: 'Shorts', fabrics: [cloth], trims: [tag] }, [po('P3', '2030-06-01', { payment: 'Net 60 days' })], 3),
] });

test('the order in one line', () => {
  assert.deepEqual(jobHead(two()), { pos: 3, qty: 300, value: 700, first: '2030-05-06', last: '2030-06-01' });
  assert.deepEqual(colourTotals(two()).map((c) => [c.styleNo, c.color, c.qty]), [['S1', 'Red', 200], ['S2', 'Red', 100]]);
});
test('what is the same in several styles is one row', () => {
  const s = sheetStyles(two());
  assert.deepEqual(sharedRows(s, (x) => x.sheet?.fabrics), [{ of: 'All styles', row: cloth }]);
  assert.deepEqual(sharedRows(s, (x) => x.sheet?.trims).map((r) => [r.of, r.row.name]), [['All styles', 'Hang Tag'], ['S1', 'Zipper']]);
});
test('the facts of the styles and of the POs are one list that says what each is for', () => {
  assert.deepEqual(factRows(sheetStyles(two())).map((r) => [r.name, r.value, r.of]), [['Category', 'Top', 'S1'], ['Category', 'Shorts', 'S2'], ['Order type', 'MAIN', 'P2'], ['Payment', 'Net 90 days', 'P1, P2'], ['Payment', 'Net 60 days', 'P3']]);
  assert.deepEqual(noteTexts(sheetStyles(two())), ['Same note'], 'one text is shown once');
});
test('destinations of all POs are one list; a PO with other pcs has lost its split', () => {
  const s = two(); assert.deepEqual(placeRows(sheetStyles(s)).map((r) => [r.styleNo, r.po, r.d.destination, r.d.qty]).slice(0, 3), [['S1', 'P1', 'A', 60], ['S1', 'P1', 'B', 40], ['S1', 'P2', 'A', 60]]);
  s[0].pos[0].qty = '90'; assert.deepEqual(placeRows(sheetStyles(s)).map((r) => r.po), ['P2', 'P2', 'P3', 'P3']);
});
test('what the software needs and the file does not have is said, with the section that will need it', () => {
  assert.deepEqual(notInFile(two()), ['Measurements (Technical)']);
  const bare = fromFile({ styles: [{ styleNo: 'S1', totalQty: 5, colors: [], orderReferences: [{ reference: 'P1', totalQty: 5, colors: [] }] }] });
  assert.deepEqual(notInFile(bare), ['Price (Merchandising)', 'CCD (Planning)', 'Colour and size (Cutting)', 'Fabric (CAD)', 'Composition (CAD)', 'GSM (CAD)', 'Labels and trims (Trims)', 'Boxes (Packing)', 'EAN (Packing)', 'Measurements (Technical)']);
  assert.deepEqual(notInFile([]), []);
});
test('a market with its own price is counted with it, until the price is changed by hand', () => {
  const s = fromFile({ styles: [style('S1', {}, [po('ITALY', '2030-05-20', {}, { pricePerItem: 2 }), po('INDIA', '2030-05-20', {}, { pricePerItem: 1.5 })])] });
  assert.equal(formValue(s), 350); s[0].fob = '4'; assert.equal(formValue(s), 800);
});
