import test from 'node:test';
import assert from 'node:assert/strict';
import { needOf } from './trims-need';
import { emptyLine, fillCells, formFromJob, jobFromForm, lineNeed, linesFromPaste, mergeJobs, validateJobForm, type TrimsJob } from './trims-store';
import { normalizeTrimsUnit } from './trims-workbook-parser';

const line = (over: object) => ({ ...emptyLine(), baseName: 'Button', ...over });
const form = (lines: object[], orderQty = '5000') => ({ ...formFromJob(null), jobNo: '1', buyer: 'ONLY', orderQty, lines: lines.map(line) });
const save = (lines: object[], orderQty?: string, old: TrimsJob | null = null) => jobFromForm({ ...form(lines, orderQty), id: old?.id }, old, '2026-12-26');

test('required = order quantity x per piece x (1 + extra %)', () => {
  assert.deepEqual(needOf({ pieces: 5000, perPiece: 5, extraPct: 3, unit: 'PCS' }), { quantity: 25000, required: 25750 });
  assert.deepEqual(needOf({ pieces: 5000, perPiece: 0.85, extraPct: 5, unit: 'YARDS' }), { quantity: 4250, required: 4462.5 });
  // Pieces are whole and never too few; no piece more from a rounding error.
  assert.deepEqual(needOf({ pieces: 333, perPiece: 1, extraPct: 5, unit: 'PCS' }), { quantity: 333, required: 350 });
  assert.deepEqual(needOf({ pieces: 1000, perPiece: 1, extraPct: 10, unit: 'PCS' }), { quantity: 1000, required: 1100 });
  assert.deepEqual(needOf({ pieces: 1440, perPiece: 5, extraPct: 0, unit: 'GROSS' }), { quantity: 50, required: 50 });
});

test('an item of some colours counts its own garments; cones and rolls are entered', () => {
  assert.deepEqual(lineNeed(line({ pieces: '1,200', perPiece: '2' }), '5000'), { calculated: true, quantity: 2400, required: 2400 });
  assert.deepEqual(lineNeed(line({ unit: 'CONES', perPiece: '120', requiredQty: '80', wastagePct: '5' }), '5000'), { calculated: false, quantity: 80, required: 84 });
  assert.match(validateJobForm(form([{ perPiece: '2' }], ''), [])[0], /needs the order quantity/);
});

test('the saved item holds what gave its quantity, and the form shows it again', () => {
  const job = save([{ perPiece: '5', wastagePct: '3' }, { baseName: 'Main Label', requiredQty: '5200' }]);
  assert.deepEqual(job.items.map((it) => [it.perPiece, it.requiredQty, it.wastagePct, it.totalOrderQty, it.balanceQty]), [[5, 25000, 3, 25750, 25750], [undefined, 5200, 0, 5200, 5200]]);
  const again = formFromJob(job);
  assert.deepEqual(again.lines.map((l) => [l.pieces, l.perPiece, l.requiredQty]), [['', '5', '25000'], ['', '', '5200']]);
  assert.deepEqual(jobFromForm(again, job, '2026-12-27').items, job.items);
  assert.equal(jobFromForm({ ...again, orderQty: '6000' }, job, '2026-12-27').items[0].totalOrderQty, 30900);
});

test('opening and saving a job never moves an entered quantity whose extra % was rounded', () => {
  const job = save([{ requiredQty: '5003', wastagePct: '4' }]);
  const sheet = { ...job, items: [{ ...job.items[0], totalOrderQty: 5204, balanceQty: 5204 }] };
  assert.equal(jobFromForm(formFromJob(sheet), sheet, '2026-12-27').items[0].totalOrderQty, 5204);
});

test('a later import of the sheet keeps the number per piece and follows the new order quantity', () => {
  const store = save([{ perPiece: '5', wastagePct: '3' }, { baseName: 'Main Label', requiredQty: '5200' }]);
  const file = save([{ requiredQty: '26000' }, { baseName: 'Main Label', requiredQty: '5300' }], '6000');
  const [merged] = mergeJobs([store], [file]);
  assert.deepEqual(merged.items.map((it) => [it.id, it.perPiece, it.totalOrderQty]), [[store.items[0].id, 5, 30900], [store.items[1].id, undefined, 5300]]);
});

test('Excel cells fall into the columns of the item table', () => {
  const [filled] = fillCells([line({})], '1,200\t5\t\t3%\t\tYKK', 0, 4, normalizeTrimsUnit);
  assert.deepEqual([filled.pieces, filled.perPiece, filled.wastagePct, filled.supplierName], ['1200', '5', '3', 'YKK']);
  const [row] = linesFromPaste('Button\tRed\t18L\tPcs\t1,200\t5\t6,000\t3%\t6,180\tYKK', normalizeTrimsUnit);
  assert.deepEqual([row.pieces, row.perPiece, row.requiredQty, row.wastagePct, row.supplierName], ['1200', '5', '6000', '3', 'YKK']);
});

test('the job form shows item, colour and measurement apart and leaves an untouched name as it was saved', () => {
  const made = save([{ requiredQty: '100' }]);
  const old = { ...made, items: [{ ...made.items[0], itemName: 'Sewing Thread 50/2 - Black', baseName: 'Sewing Thread 50/2', colour: 'Black', size: 'All' }] };
  const edit = formFromJob(old), [l] = edit.lines;
  assert.deepEqual([l.baseName, l.colour, l.size], ['Sewing Thread', 'Black', '50/2']);
  assert.deepEqual(jobFromForm(edit, old, '2026-12-27').items[0], old.items[0]);
  const [red] = jobFromForm({ ...edit, lines: [{ ...l, colour: 'Red' }] }, old, '2026-12-27').items;
  assert.deepEqual([red.id, red.itemName], [old.items[0].id, 'Sewing Thread - Red (50/2)']);
});
