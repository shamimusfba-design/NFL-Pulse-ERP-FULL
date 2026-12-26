import test from 'node:test';
import assert from 'node:assert/strict';
import { linePartsIn, partsKey, partsOf } from './trims-name';
import { mergeJobs } from './trims-store';
import { composeItemName, type ParsedTrimsItem } from './trims-workbook-parser';

const parts = (baseName: string, colour?: string, size?: string) => { const p = partsOf({ itemName: composeItemName(baseName, colour, size), baseName, colour, size }); return [p.name, p.colour, p.measure]; };

test('item, colour and measurement stand apart', () => {
  assert.deepEqual(parts('Solid Elastic', 'Black', '4.8cm'), ['Solid Elastic', 'Black', '4.8 cm']);
  assert.deepEqual(parts('Hanger Loop', 'Black', '.5cm'), ['Hanger Loop', 'Black', '0.5 cm']);
  assert.deepEqual(parts('Main Label', 'All', 'All'), ['Main Label', '', '']);
  assert.deepEqual(parts('1.0 CM Tube Cotton Drawstring DTM', 'Navy'), ['Tube Cotton Drawstring DTM', 'Navy', '1 cm']);
});

test('a thread shows its thickness and the metres on a cone', () => {
  assert.deepEqual(parts('Polyester Sewing Thread 50/2 (Minimum 4000 Meter Per Cone)', 'Pumic Stone', 'All'), ['Polyester Sewing Thread', 'Pumic Stone', '50/2 · 4000 m/cone']);
  assert.deepEqual(parts('Polyester Sewing Thread 150/D', 'Black'), ['Polyester Sewing Thread', 'Black', '150/D']);
  assert.deepEqual(parts('Sewing Thread 50/2', 'Black', '50/2'), ['Sewing Thread', 'Black', '50/2']);
  assert.deepEqual(parts('Sewing Thread', 'All', 'Minimum 4000 Meter Per Cone'), ['Sewing Thread', '', '4000 m/cone']);
});

test('a carton size in the colour column is a measurement, a colour code is not', () => {
  assert.deepEqual(parts('Carton', '40*30*5', 'All'), ['Carton', '', '40*30*5']);
  assert.deepEqual(parts('Size Label', '822466/867', 'All'), ['Size Label', '822466/867', '']);
  assert.deepEqual(parts('Tag', '19-1419 TCX', 'TEB28'), ['Tag', '19-1419 TCX', 'TEB28']);
  assert.deepEqual(parts('Warm label 1', 'All', 'All'), ['Warm label 1', '', '']);
});

test('a ledger line with the full name only is taken apart, a known one follows its item', () => {
  assert.deepEqual(partsOf({ itemName: 'Solid Elastic - Black (4.8cm)' }), { name: 'Solid Elastic', colour: 'Black', measure: '4.8 cm' });
  assert.deepEqual(partsOf({ itemName: 'Button (Pearl)' }), { name: 'Button (Pearl)', colour: '', measure: '' });
  const item = { id: 'a', itemName: 'Lace - Wide - Red', baseName: 'Lace - Wide', colour: 'Red' };
  const of = linePartsIn([{ items: [item] }] as never);
  assert.deepEqual(of({ itemId: 'a', itemName: item.itemName }), { name: 'Lace - Wide', colour: 'Red', measure: '' });
  // The item was renamed later: the line still says what was written on that day.
  assert.equal(of({ itemId: 'a', itemName: 'Old lace - Blue' }).name, 'Old lace');
});

test('an import finds goods whose measurement was moved out of the name', () => {
  const item = (id: string, baseName: string, colour: string, size: string, over: Partial<ParsedTrimsItem> = {}) => ({ id, itemName: composeItemName(baseName, colour, size), baseName, colour, size, category: 'THREAD', unit: 'CONES', totalOrderQty: 100, receivedQty: 0, deliveredQty: 0, balanceQty: 100, qualityStatus: 'PASS', supplierName: '', rackNo: '', shelfNo: '', ...over });
  const job = (items: object[]) => ({ id: 'J', jobNo: '1', buyer: 'ONLY', items, orderQty: 1, shipmentDate: '' });
  const store = job([item('mine', 'Sewing Thread', 'Black', '50/2', { receivedQty: 60, deliveredQty: 20, stockEntry: 'ENTERED', rackNo: '01A', shelfNo: '3' } as never), item('white', 'Sewing Thread', 'White', '50/2')]);
  const file = job([item('f1', 'Sewing Thread 50/2', 'White', 'All'), item('f2', 'Sewing Thread 50/2', 'Black', 'All')]);
  assert.equal(partsKey(store.items[0] as never), partsKey(file.items[1] as never));
  const [merged] = mergeJobs([store] as never, [file] as never);
  assert.deepEqual(merged.items.map((it) => it.id).sort(), ['mine', 'white']);
  const mine = merged.items.find((it) => it.id === 'mine')!;
  assert.deepEqual([mine.receivedQty, mine.deliveredQty, mine.rackNo, mine.shelfNo], [60, 20, '01A', '3']);
});
