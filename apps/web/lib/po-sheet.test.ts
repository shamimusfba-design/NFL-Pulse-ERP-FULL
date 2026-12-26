import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addStyles, fromFile, toOrder } from './order-entry';
import { cadLines, deliverySum, measureLines, withSheet } from './po-sheet';

const base = (names: string[]) => names.map((name) => ({ name, spec: '', unit: 'pcs', perPc: '1', wastePct: '3' }));

test('labels of the PO sheet go to the item they belong to, the rest is added', () => {
  const l = withSheet(base(['Care & Wash Label', 'Main & Size Label', 'Hang Tag+String', 'Price Sticker', 'Carton']), { trims: [{ name: 'Barcode Label', ref: 'B1' }, { name: 'Care Label', ref: 'C1', supplier: 'Maker Ltd.' }, { name: 'Main Label', ref: 'M1' }, { name: 'Size Label', ref: 'S1' }, { name: 'Label/hangtag', ref: 'ORGANIC' }, { name: 'Zipper', ref: 'YK 5' }] });
  assert.deepEqual(l.map((x) => [x.name, x.spec]), [['Care & Wash Label', 'C1 · Maker Ltd.'], ['Main & Size Label', 'Main Label M1; Size Label S1'], ['Hang Tag+String', 'ORGANIC'], ['Price Sticker', 'B1'], ['Carton', ''], ['Zipper', 'YK 5']]);
  assert.equal(l[1].perPc, '1');
});
test('a quantity in the sheet gives the pieces per garment and the extra', () => {
  const l = withSheet(base(['Main Label', 'Price Sticker', 'Single Poly']), { forQty: 2000, trims: [{ name: 'Example woven label', ref: 'White', qty: 2100, unit: 'PCS' }, { name: 'Example woven label', ref: 'Black', qty: 4200, unit: 'PCS' }, { name: 'Price sticker', qty: 4200, unit: 'PCS' }, { name: 'Shoulderband 6 mm', qty: 672, unit: 'METER' }] });
  assert.deepEqual(l.map((x) => [x.name, x.spec, x.unit, x.perPc, x.wastePct]), [['Main Label', 'White; Black', 'pcs', '3', '5'], ['Price Sticker', '', 'pcs', '2', '5'], ['Single Poly', '', 'pcs', '1', '3'], ['Shoulderband 6 mm', '', 'm', '0.336', '0']]);
});
test('CAD starts with the fabrics of the sheet; the consumption stays empty', () => {
  assert.deepEqual(cadLines([{ part: 'Shell', fabric: '1x1 RIB', composition: '95% Cotton', gsm: 210 }, { part: 'COLLAR', fabric: 'RIB', gsm: 160 }]), [{ part: 'Body', fabric: '1x1 RIB', comp: '95% Cotton', gsm: 210, consKgDz: 0 }, { part: 'COLLAR', fabric: 'RIB', comp: undefined, gsm: 160, consKgDz: 0 }]);
  assert.deepEqual(cadLines(undefined), []);
});
const file = (po: string) => ({ styles: [{ styleNo: 'S9', totalQty: 100, colors: [], orderReferences: [{ reference: po, referenceType: 'PO', totalQty: 100, ccd: '2030-05-06', colors: [], deliveries: [{ lineNo: 1, destination: 'A', qty: 60, ccd: '2030-05-20' }, { lineNo: 2, destination: 'B', qty: 40, ccd: '2030-05-06' }] }] }] });
test('destinations are saved with the PO; the earliest moves with a new CCD, another quantity leaves them out', () => {
  const [s] = addStyles([], fromFile(file('P1'))).styles, sent = (x: object) => (toOrder([{ ...s, pos: [{ ...s.pos[0], ...x }] }])[0].pos[0] as any).deliveries;
  assert.deepEqual(sent({}).map((d: any) => [d.destination, d.ccd]), [['A', '2030-05-20'], ['B', '2030-05-06']]);
  assert.deepEqual(sent({ ccd: '2030-05-01' }).map((d: any) => d.ccd), ['2030-05-20', '2030-05-01']);
  assert.equal(sent({ qty: '90' }), undefined);
  assert.equal((toOrder([s])[0].pos[0] as any).fileCcd, undefined, 'only fields the server knows are sent');
});
test('destinations of the same place come together in the short view', () => {
  assert.deepEqual(deliverySum([{ destination: 'A', qty: 5, ccd: '2030-05-20', boxes: 1 }, { destination: 'A', qty: 7, ccd: '2030-05-20', boxes: 2 }, { destination: 'B', qty: 1 }] as any).map((d) => [d.destination, d.qty, d.boxes, d.packs.length]), [['A', 12, 3, 2], ['B', 1, 0, 1]]);
});
test('the measurement chart of the sheet fills the size set of Technical', () => {
  const rows = [{ point: 'A1 CHEST', tol: 1, spec: { S: 46, M: 49 } }, { point: 'LENGTH', spec: { S: 60, M: 61.5 } }];
  assert.deepEqual(measureLines([{ garment: 'TOP', rows }, { garment: 'TROUSER', rows: [rows[1]] }]), [{ point: 'A1 CHEST', tol: '1', spec: { S: '46', M: '49' }, got: {} }, { point: 'LENGTH', tol: '', spec: { S: '60', M: '61.5' }, got: {} }, { point: 'LENGTH, TROUSER', tol: '', spec: { S: '60', M: '61.5' }, got: {} }]);
  assert.deepEqual(measureLines(undefined), []);
});
test('a "Label/hangtag" goes by its number: a care label is not the hang tag', () => {
  const l = withSheet(base(['Care Label', 'Hang Tag']), { trims: [{ name: 'Hang Tag', ref: 'HT1' }, { name: 'Label/hangtag', ref: 'KID-CARE-MAIN' }] });
  assert.deepEqual(l.map((x) => [x.name, x.spec]), [['Care Label', 'KID-CARE-MAIN'], ['Hang Tag', 'HT1']]);
});
