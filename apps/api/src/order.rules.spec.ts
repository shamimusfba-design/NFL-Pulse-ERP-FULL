import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseOf, cleanOrder, fabricFor, firstCcd, lotName, poChanges, StyleInput, sumBreakdowns, trimsFor } from './order.rules';

const cell = (color: string, size: string, qty: number) => ({ color, size, qty });
const style = (x: Partial<StyleInput> = {}): StyleInput => ({ styleNo: 'S1', quantity: 300, breakdowns: [], pos: [{ poNumber: 'P1', totalQty: 100, ccd: '2027-01-10' }, { poNumber: 'P2', totalQty: 200, ccd: '2027-01-20' }], ...x });

test('nothing is filled in for the user', () => {
  const po = { poNumber: 'P1', totalQty: 300, ccd: '2027-01-10' };
  assert.throws(() => cleanOrder([]), /one style/);
  assert.throws(() => cleanOrder([style({ styleNo: ' ' })]), /style number/);
  assert.throws(() => cleanOrder([style({ pos: [] })]), /at least one PO/);
  assert.throws(() => cleanOrder([style({ pos: [{ ...po, poNumber: '' }] })]), /PO number/);
  assert.throws(() => cleanOrder([style({ pos: [{ ...po, totalQty: 0 }] })]), /pcs/);
  for (const ccd of ['', '2027-02-30', '0027-01-10']) assert.throws(() => cleanOrder([style({ pos: [{ ...po, ccd }] })]), /CCD: enter a date/);
});
test('the totals must add up', () => {
  assert.throws(() => cleanOrder([style({ quantity: 301 })]), /POs have 300 pcs, the style has 301/);
  assert.throws(() => cleanOrder([style({ breakdowns: [cell('Red', 'M', 299)] })]), /S1: Colour and size total is 299/);
  assert.throws(() => cleanOrder([style({ pos: [{ poNumber: 'P1', totalQty: 300, ccd: '2027-01-10' }, { poNumber: 'p1', totalQty: 1, ccd: '2027-01-10' }] })]), /written twice/);
  assert.throws(() => cleanOrder([style(), style({ styleNo: 's1' })]), /Style s1 is written twice/);
  assert.equal(cleanOrder([style()])[0].breakdowns.length, 0, 'colour and size may come later');
});
test('one PO has the colours of the style; several POs add up to it', () => {
  const [one] = cleanOrder([style({ pos: [{ poNumber: 'P1', totalQty: 300, ccd: '2027-01-10' }], breakdowns: [cell('Red', 'm', 300)] })]);
  assert.deepEqual(one.pos[0].breakdowns, [{ color: 'Red', colorCode: null, size: 'M', qty: 300 }]);
  const s = style(); s.pos[0].breakdowns = [cell('Red', 'M', 100)]; s.pos[1].breakdowns = [cell('Red', 'M', 50), cell('Blue', 'M', 150)];
  assert.deepEqual(cleanOrder([s])[0].breakdowns.map((r) => [r.color, r.qty]), [['Red', 150], ['Blue', 150]]);
  assert.deepEqual(sumBreakdowns([{ breakdowns: [cell('Red', 'M', 1)] }, {}]), []);
});
test('the destinations of a PO add up to it, or the order is not saved', () => {
  const one = (deliveries: any[]) => cleanOrder([style({ quantity: 100, pos: [{ poNumber: 'P1', totalQty: 100, ccd: '2027-01-10', deliveries }] })])[0].pos[0].deliveries;
  const d = { lineNo: 7, destination: ' WHS  Germany ', qty: 60, ccd: '2027-01-10', cells: [{ color: 'Red', size: 'M', qty: 60 }] };
  assert.deepEqual(one([d, { lineNo: 9, destination: 'E-COM', qty: 40 }])!.map((x) => [x.lineNo, x.destination, x.qty, x.ccd]), [[1, 'WHS Germany', 60, '2027-01-10'], [2, 'E-COM', 40, undefined]]);
  assert.throws(() => one([d]), /destinations have 60 pcs, the PO has 100/);
  assert.throws(() => one([d, { destination: '', qty: 40 }]), /destination 2/);
  assert.throws(() => one([d, { destination: 'X', qty: 40, ccd: '2027-02-31' }]), /enter a date/);
  assert.throws(() => one([{ ...d, cells: [{ color: 'Red', size: 'M', qty: 50 }] }, { destination: 'X', qty: 40 }]), /colour and size/);
});
test('changes of POs are listed; lots and foreign ids are protected', () => {
  const now = [{ id: 'a', poNumber: 'P1', totalQty: 100, ccd: '2027-01-10', allocated: 40 }, { id: 'b', poNumber: 'P2', totalQty: 200, ccd: '2027-01-20', allocated: 0 }];
  const a = { id: 'a', poNumber: 'P1', totalQty: 100, ccd: '2027-01-10' };
  assert.deepEqual(poChanges(now, [{ ...a, totalQty: 120, ccd: '2027-01-15' }, { poNumber: 'P3', totalQty: 5, ccd: '2027-02-01' }]).map((c) => [c.po, c.what, c.from, c.to]), [['P1', 'QTY', 100, 120], ['P1', 'CCD', '2027-01-10', '2027-01-15'], ['P2', 'REMOVED', 200, null], ['P3', 'ADDED', null, 5]]);
  assert.throws(() => poChanges(now, [{ ...a, totalQty: 30 }]), /40 pcs are in production lots/);
  assert.throws(() => poChanges(now, [{ ...a, id: 'z' }]), /changed by someone else/);
  assert.equal(firstCcd([{ ccd: '2027-02-01' }, { ccd: null }, { ccd: '2027-01-01' }]), '2027-01-01');
});
test('fabric, trims and lots', () => {
  assert.equal(fabricFor([{ part: 'Body', consKgDz: 2.4 }], 1200), 240); assert.equal(fabricFor([], 10), null);
  assert.equal(trimsFor({ perPc: '1', wastePct: '3', unit: 'pcs' }, 1000), 1030);
  assert.deepEqual(['2', '2nd', '11', '21ST', '3RD'].map(lotName), ['2nd', '2nd', '11th', '21st', '3rd']);
  assert.throws(() => lotName('x'), /2nd or 3rd/); assert.throws(() => lotName(''), /2nd/);
  assert.deepEqual(['47502 2nd', 'ONL 47502', '48158-Remake', 'BSON 9'].map(baseOf), ['47502', '47502', '48158', '']);
});
