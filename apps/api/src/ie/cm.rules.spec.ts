import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { cmChartBook, cutPackBook } from './bulletin.sample';
import { chartRow, cmMonths, cmOf, readCmChart, readCutPack, smvPaid, wearOf } from './cm.rules';

// Invented prices: the factory's own stay out of the repository.
const chart = readCmChart(XLSX.read(cmChartBook([['SS T-shirt', 10, 4, 3, 5, 4], ['LS T-shirt', 12, 6, 5, 7, 6], ['SS Polo', 9, 8, 7, 9, 8], ['Without SMV', 0, 1, 1, 1, 1]]), { type: 'buffer' }))!;

test('the chart is read with its first price block, the bulk limit and the extras', () => {
  assert.deepEqual([chart.date, chart.bulkFrom, chart.rows.length, chart.skipped], ['2026-11-30', 12000, 3, 1]);
  assert.deepEqual(chart.rows[0], { no: '1', garment: 'SS T-shirt', smv: 10, child: 4, childBulk: 3, adult: 5, adultBulk: 4 }); assert.deepEqual(chart.extras, [{ name: 'LS', from: 0.4, to: 0.4 }, { name: 'Cut & Sew', from: 1, to: 2 }, { name: 'Garment Dye or Garment wash', from: 1, to: 1 }]);
  assert.equal(readCmChart(XLSX.utils.book_new()), null);
});
test('the garment of a job is found by item, sleeve and then SMV', () => {
  assert.deepEqual([chartRow(chart.rows, 9, 'LS Tee')?.row.garment, chartRow(chart.rows, 9.1, 'SS Tee')?.row.garment, chartRow(chart.rows, 9, 'Hat')], ['LS T-shirt', 'SS T-shirt', { row: chart.rows[2], sameItem: false }]); assert.equal(chartRow(chart.rows, 0, 'SS Tee'), null);
});
test('CM follows the SMV of the bulletin, the wear, the quantity and the extras', () => {
  const job = { smv: 8, qty: 5000, buyer: 'Shop', garment: 'SS Tee' }, cm = (more = {}, choice = {}) => cmOf(chart, { ...job, ...more }, choice)?.cm;
  assert.deepEqual([cm(), cm({ qty: 12000 }), cm({ garment: 'Girls SS Tee' }), cm({}, { wear: 'CHILD', extras: [{ name: 'LS', cm: 0.4 }] }), cm({}, { garment: 'SS Polo' }), cm({ smv: 0 })], [4, 3.2, 3.2, 3.6, 8, undefined]);
  assert.equal(smvPaid(3, cmOf(chart, job)!), 6); assert.equal(smvPaid(3.4, cmOf(chart, job, { extras: [{ name: 'LS', cm: 0.4 }] })!), 6);
  assert.deepEqual(['Name It', 'Baby set', 'NKFTEST LS TOP', 'ONLY', 'Minimal tee'].map((w) => wearOf(w)), ['CHILD', 'CHILD', 'CHILD', 'ADULT', 'ADULT']);
});
test('cutting and packing minutes are in the chart, so they are added to the sewing SMV of the bulletin', () => {
  const book = XLSX.read(cutPackBook([['SS T-shirt', 1, 6, 0.5]]), { type: 'buffer' }), minutes = readCutPack(book)!;
  assert.equal(readCmChart(book), null, 'a hidden chart is an old one'); assert.deepEqual([minutes.date, minutes.rows.get('1')], ['2026-12-08', { ADULT: { cutting: 1, packing: 0.5 }, CHILD: { cutting: 0.5, packing: 0.5 } }]);
  const own = { ...chart, rows: [{ ...chart.rows[0], cutPack: minutes.rows.get('1') }] }, c = cmOf(own, { smv: 8.5, qty: 100, buyer: 'Shop', garment: 'SS Tee' })!;
  assert.deepEqual([c.added, c.cm, smvPaid(c.cm, c)], [1.5, 5, 8.5]);
});

test('the load of a month: pieces, hours and CM, a job without SMV takes the average of its buyer', () => {
  const job = { buyer: 'Shop', factory: 'NFL', ship: '2027-01', sew: '2026-12', sewn: 0, shipped: 0 };
  const { ship, sew } = cmMonths([{ ...job, qty: 1200, smv: 6, cm: 6, shipped: 1200, sewn: 1200 }, { ...job, qty: 600, smv: null, cm: null, sew: null }]);
  assert.deepEqual(ship, [{ month: '2027-01', factory: 'NFL', jobs: 2, pcs: 1800, left: 600, hours: 60, cm: 900, cmLeft: 300, guessed: 600 }]);
  assert.deepEqual(sew.map((r) => [r.month, r.pcs, r.left]), [['2026-12', 1200, 0], ['2027-01', 600, 600]]);
});
