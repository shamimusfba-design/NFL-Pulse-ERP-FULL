import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byUrgency, FabricLine, fabricSheet, isLate, sheetMonth, slotOf, statusOf } from './sample-fabric';

const HEAD = ['Buyer', 'Sample Type', 'Coll#', 'Style No./Name', 'Special Process', 'Colour/Pantone', 'Fabric Type', 'GSM', 'Fabric Order Qty (Kg)', 'Order Sheet Received Date', 'Production Qty (Kg)', 'Balance Qty (Kg)', 'T&A Start', 'T&A End', 'Challan No.', 'Actual Knitting Close Date', 'Batch No.', 'Dyeing Date', 'Delivery Qty (Kg)', 'Balance Qty (Kg)', 'T&A Start', 'T&A End', 'AOP T&A End Date', 'Actual Delivery close date', 'Remarks', 'Merchandiser', 'Slot'];
const row = (x: Record<number, unknown> = {}) => HEAD.map((_, i) => x[i] ?? ({ 0: 'B', 1: 'SMS', 3: 'S-1', 5: 'Navy', 6: 'S/J', 7: 160, 8: 25, 10: 25, 11: 0 } as Record<number, unknown>)[i] ?? null);
test('the sheet of the month: section names, sub-totals and empty rows are left out', () => {
  const l = fabricSheet([['Title'], HEAD, ['Sales Man Sample'], row({ 9: new Date(2026, 8, 1), 17: 'Outside Dyeing', 15: '3.9.26', 23: '1/9+2/9', 4: '  Peach  ' }), row({ 0: 'Sub TTL=' }), [], row({ 8: '25,5', 7: '25Yds' })]);
  assert.equal(l.length, 2); assert.deepEqual([l[0].receivedOn, l[0].knitClosedOn, l[0].dyedOn, l[0].texts, l[0].process, l[0].gsm], ['2026-09-01', '2026-09-03', undefined, { dyedOn: 'Outside Dyeing', deliveredOn: '1/9+2/9' }, 'Peach', '160']);
});
test('another sheet is not read as this one', () => { assert.deepEqual(fabricSheet([['a']]), []); assert.throws(() => fabricSheet([['Buyer', 'Style', 'Qty']]), /not the one of the sample report/); });
test('the names of the sheets', () => { assert.deepEqual(['September-2026', 'Sept-26', 'October 2026', 'Sheet1', 'Summary'].map(sheetMonth), ['2026-09', '2026-09', '2026-10', null, null]); });
const line = (x: Partial<FabricLine>) => ({ sampleType: 'SMS', styleNo: 'a', colour: 'x', orderKg: 25, cancelled: false, knitDone: false, dyeDone: false, delivered: false, knitKg: 0, deliveredKg: 0, knitEnd: '2026-09-12', dyeEnd: '2026-09-25', slot: null, special: false, ...x }) as FabricLine;
test('where a line stands, what is late and what goes first', () => {
  assert.deepEqual([{}, { knitKg: 1 }, { knitDone: true }, { knitDone: true, dyeDone: true }, { knitDone: true, deliveredKg: 1 }, { delivered: true }, { cancelled: true }].map((x) => statusOf(line(x))), ['To knit', 'Knitting running', 'To dye', 'To deliver', 'Partly delivered', 'Delivered', 'Cancelled']);
  assert.deepEqual([isLate(line({}), 'knit', '2026-09-13'), isLate(line({}), 'dye', '2026-09-13'), isLate(line({ knitDone: true }), 'knit', '2026-09-13'), isLate(line({ orderKg: null }), 'knit', '2026-09-13')], [true, false, false, false]);
  assert.deepEqual([line({ styleNo: 'plain', knitEnd: '2026-09-20' }), line({ styleNo: 'late' }), line({ styleNo: 'pp', sampleType: 'PPS' }), line({ styleNo: 'special', special: true })].sort(byUrgency('knit', '2026-09-13')).map((l) => l.styleNo), ['special', 'pp', 'late', 'plain']);
  assert.deepEqual([slotOf(line({}), 'knit'), slotOf(line({}), 'dye'), slotOf(line({ slot: '1st' }), 'dye')], ['2nd', '3rd', '1st']);
});
