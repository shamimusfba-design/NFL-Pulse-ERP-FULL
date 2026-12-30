import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorRows, cutPack, dueTone, onTime, oneLine, packEntries, packList, packRoom, PackColor, PackData, PackJob, poRows, report, sheetEntries } from './packing';
import { NO_FILTER } from './quality';

const today = '2026-12-24';
const color = (x: Partial<PackColor>): PackColor => ({ color: 'Black', orderQty: 500, sewn: 500, reject: 10, packed: 200, shipped: 50, toPack: 290, stock: 150, cartons: 6, packSince: '2026-12-22', stockSince: '2026-12-23', audit: 'PASSED', ...x });
const job = (id: string, x: Partial<PackJob> = {}): PackJob => ({ styleId: id, jobNo: id, buyer: 'Only', styleNo: 'S' + id, merchandiser: null, ccd: '2026-12-26', orderQty: 500, item: null, floor: 'Floor 1', lineId: 'F|1', lineName: '1', sewn: 500, toPack: 290, shippedAll: false, pos: [{ id: id + 'a', no: 'P1' + id, qty: 100, ccd: '2026-12-26', destination: null, packed: 100, shipped: 50, doneOn: null, real: true, nextNo: 1 }, { id: id + 'b', no: 'P2' + id, qty: 400, ccd: '2027-01-20', destination: null, packed: 100, shipped: 0, doneOn: null, real: true, nextNo: 5 }], colors: [color({})], ...x });
const data = (jobs: PackJob[], x: Partial<PackData> = {}): PackData => ({ today, from: today, to: today, blocks: ['A'], canFinish: true, canShip: true, pace: { PACK: null }, jobs, flow: [], parts: [], ...x });

test('an order has the pieces packed for it, less what it has shipped; a failed audit gives none', () => {
  const [a, b] = poRows([job('1')], today);
  assert.deepEqual([a.left, a.ready, a.state, b.left, b.ready, b.state], [50, 50, 'READY', 400, 100, 'OPEN']);
  const [c] = poRows([job('1', { colors: [color({ audit: 'FAILED' })] })], today); assert.deepEqual([c.ready, c.state], [0, 'SHORT']);
});
test('a ship week finds the order of that week and its job; the PO no. is searchable', () => {
  const d = data([job('1'), job('2', { pos: [{ id: '2a', no: 'X9', qty: 500, ccd: '2026-12-26', destination: null, packed: 500, shipped: 500, doneOn: today, real: true, nextNo: 1 }] })]);
  assert.deepEqual(cutPack(d, { ...NO_FILTER, week: '2027-01-17' }).pos.map((p) => p.no), ['P21']);
  assert.deepEqual(cutPack(d, { ...NO_FILTER, q: 'x9' }).jobs.map((j) => j.jobNo), ['2']);
});
test('how near a ship date is, and what stays behind of a shipped job is no work', () => {
  assert.deepEqual([dueTone('2026-12-26', today), dueTone('2026-12-31', today), dueTone('2027-01-01', today), dueTone(null, today)], ['due', 'mid', 'done', '']);
  const rest = [color({ stock: 0, toPack: 7 })]; assert.deepEqual([colorRows([job('1', { colors: rest })])[0].state, colorRows([job('1', { colors: rest, shippedAll: true })])[0].state], ['PACK', 'SHIPPED']);
});
test('on time counts pieces with a date only; the report adds up, then divides', () => {
  const parts = [{ date: today, styleId: '1', qty: 60, late: false }, { date: today, styleId: '1', qty: 20, late: true }, { date: today, styleId: '1', qty: 99, late: null }];
  assert.equal(onTime(parts), 75); assert.equal(onTime([]), null);
  const c = cutPack(data([job('1')], { parts, flow: [{ date: today, process: 'PACK', styleId: '1', color: 'Black', qty: 90, reject: 10, cartons: 0 }, { date: today, process: 'SHIP', styleId: '1', color: 'Black', qty: 80, reject: 0, cartons: 4 }] }), NO_FILTER);
  const [r] = report(c, 'buyer'); assert.deepEqual([r.id, r.packed, r.rejectPct, r.shipped, r.shipCartons, r.onTime], ['Only', 90, 10, 80, 4, 75]);
});
test('the challan: more than the packed stock is named before saving', () => {
  const rows = colorRows([job('1')]), id = '1|Black';
  assert.match(sheetEntries(rows, { [id]: { ship: '151' } }, { date: today, challanNo: 'C1' }).wrong[0], /only 150/); assert.equal(sheetEntries(rows, { [id]: { ship: '150' } }, { date: today, challanNo: 'C1' }).entries.length, 1);
});
test('packing by order: only orders with a balance, the pieces of the job are shared, cartons follow from what is typed', () => {
  const rows = poRows([job('1')], today); assert.deepEqual(packList(rows).map((r) => r.no), ['P21']); // the first order is packed in full
  const done = poRows([job('1', { pos: job('1').pos.map((p) => ({ ...p, packed: p.qty })) })], today); assert.deepEqual(packList(done).map((r) => r.no), ['P21'], 'what is over goes to the last one'); assert.equal(packList(poRows([job('1', { toPack: 0 })], today)).length, 0);
  assert.equal(packRoom(rows[1], rows, { '1a': { pack: '40', reject: '5' }, '1b': { reject: '3' } }), 242);
  const of = (t: object, u: object = {}) => packEntries(rows, { '1b': t, '1a': u }, today);
  assert.deepEqual(of({ pack: '200' }), { wrong: [], entries: [{ date: today, process: 'PACK', styleId: '1', purchaseOrderId: '1b', qty: 200, rejectQty: undefined, put: undefined }] });
  assert.deepEqual((of({ pack: '200', to: '14', block: 'A' }).entries[0] as any).put, { fromNo: 5, toNo: 14, perCarton: 20, block: 'A' }); assert.deepEqual((of({ pack: '205', per: '20', block: 'A' }).entries[0] as any).put, { fromNo: 5, toNo: 15, perCarton: 20, block: 'A' });
  for (const [t, re] of [[{ pack: '291' }, /only 290/], [{ pack: '10', to: '5' }, /block/], [{ block: 'A' }, /packed pieces/], [{ pack: '10', block: 'A' }, /last carton or/], [{ pack: '10', to: '2', block: 'A' }, /before the first/], [{ pack: '200', to: '14', per: '24', block: 'A' }, /do not hold/]] as const) assert.match(of(t).wrong[0], re);
  assert.match(of({ pack: '200' }, { pack: '91' }).wrong[0], /only 290/); assert.equal(of({ pack: '200' }, { pack: '91' }).wrong.length, 1);
});
test('the rows of one packing entry are one line, its correction another', () => {
  const e = (x: object) => ({ batch: 'b', color: 'Red', qty: 5, rejectQty: 1, cartons: null as number | null, reversalOfId: null as string | null, ...x });
  assert.deepEqual(oneLine([e({}), e({ color: 'Blue', cartons: 2 }), e({ reversalOfId: 'x', qty: -5 }), e({ batch: null }), e({ batch: null })]).map((r) => [r.color, r.qty, r.rejectQty, r.cartons]), [['Red, Blue', 10, 2, 2], ['Red', -5, 1, null], ['Red', 5, 1, null], ['Red', 5, 1, null]]);
});
