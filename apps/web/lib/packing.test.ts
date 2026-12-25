import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atStage, colorRows, cutPack, dueTone, notPacked, onTime, PackColor, PackData, PackJob, poRows, report, sheetEntries, shipWeeks } from './packing';
import { NO_FILTER } from './quality';

const today = '2026-12-24';
const color = (x: Partial<PackColor>): PackColor => ({ color: 'Black', orderQty: 500, sewn: 500, finished: 300, reject: 10, packed: 200, shipped: 50, toFinish: 190, toPack: 100, stock: 150, cartons: 6, finishSince: '2026-12-20', packSince: '2026-12-22', stockSince: '2026-12-23', audit: 'PASSED', ...x });
const job = (id: string, x: Partial<PackJob> = {}): PackJob => ({ styleId: id, jobNo: id, buyer: 'Only', styleNo: 'S' + id, merchandiser: null, ccd: '2026-12-26', orderQty: 500, item: null, floor: 'Floor 1', lineId: 'F|1', lineName: '1', sewn: 500, shippedAll: false, pos: [{ id: id + 'a', no: 'P1' + id, qty: 100, ccd: '2026-12-26', destination: null, shipped: 50, doneOn: null }, { id: id + 'b', no: 'P2' + id, qty: 400, ccd: '2027-01-20', destination: null, shipped: 0, doneOn: null }], colors: [color({})], ...x });
const data = (jobs: PackJob[], x: Partial<PackData> = {}): PackData => ({ today, from: today, to: today, canFinish: true, canShip: true, pace: { FINISH: null, PACK: null }, jobs, flow: [], parts: [], ...x });

test('packed pieces go to the earliest open order; a failed audit gives none', () => {
  const [a, b] = poRows([job('1')], today);
  assert.deepEqual([a.left, a.ready, a.state, b.left, b.ready, b.state], [50, 50, 'READY', 400, 100, 'OPEN']);
  const [c] = poRows([job('1', { colors: [color({ audit: 'FAILED' })] })], today); assert.deepEqual([c.ready, c.state], [0, 'SHORT']);
  assert.deepEqual(notPacked(poRows([job('1', { colors: [color({ audit: 'FAILED' })] })], today), today).map((p) => p.no), ['P11']);
});
test('a ship week finds the order of that week and its job; the PO no. is searchable', () => {
  const d = data([job('1'), job('2', { pos: [{ id: '2a', no: 'X9', qty: 500, ccd: '2026-12-26', destination: null, shipped: 500, doneOn: today }] })]);
  assert.deepEqual(cutPack(d, { ...NO_FILTER, week: '2027-01-17' }).pos.map((p) => p.no), ['P21']);
  assert.deepEqual(cutPack(d, { ...NO_FILTER, q: 'x9' }).jobs.map((j) => j.jobNo), ['2']);
  const w = shipWeeks(poRows(d.jobs, today), today); assert.deepEqual(w.map((x) => [x.week, x.left, x.ready, x.short]), [['2026-12-20', 50, 50, 0], ['2027-01-17', 400, 100, 1]]); assert.equal(w[0].tone, 'done');
});
test('jobs at a step: colours added up, oldest day kept, ship date first', () => {
  const rows = colorRows([job('1', { pos: [], ccd: null }), job('2', { colors: [color({}), color({ color: 'Red', packSince: '2026-12-19', toPack: 5 })] })]);
  assert.deepEqual(atStage(rows, 'toPack', today).map((j) => [j.jobNo, j.qty, j.colors, j.days]), [['2', 105, 2, 5], ['1', 100, 1, 2]]);
  assert.deepEqual([dueTone('2026-12-26', today), dueTone('2026-12-31', today), dueTone('2027-01-01', today), dueTone(null, today)], ['due', 'mid', 'done', '']);
});
test('on time counts pieces with a date only; the report adds up, then divides', () => {
  const parts = [{ date: today, styleId: '1', qty: 60, late: false }, { date: today, styleId: '1', qty: 20, late: true }, { date: today, styleId: '1', qty: 99, late: null }];
  assert.equal(onTime(parts), 75); assert.equal(onTime([]), null);
  const c = cutPack(data([job('1')], { parts, flow: [{ date: today, process: 'FINISH', styleId: '1', color: 'Black', qty: 90, reject: 10, cartons: 0 }, { date: today, process: 'SHIP', styleId: '1', color: 'Black', qty: 80, reject: 0, cartons: 4 }] }), NO_FILTER);
  const [r] = report(c, 'buyer'); assert.deepEqual([r.id, r.finished, r.rejectPct, r.shipped, r.shipCartons, r.onTime], ['Only', 90, 10, 80, 4, 75]);
});
test('one sheet: today finished pieces can be packed, too many are named before saving', () => {
  const rows = colorRows([job('1')]), id = '1|Black';
  const ok = sheetEntries(rows, { [id]: { finish: '50', reject: '2', pack: '150', packCartons: '5' } }, 'finishing', { date: today });
  assert.deepEqual([ok.wrong, ok.entries.map((e) => [e.process, e.qty])], [[], [['FINISH', 50], ['PACK', 150]]]);
  assert.match(sheetEntries(rows, { [id]: { finish: '189', reject: '2' } }, 'finishing', { date: today }).wrong[0], /only 190/);
  assert.match(sheetEntries(rows, { [id]: { ship: '151' } }, 'shipment', { date: today, challanNo: 'C1' }).wrong[0], /only 150/);
});
