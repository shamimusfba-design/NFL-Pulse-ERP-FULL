import assert from 'node:assert/strict';
import { test } from 'node:test';
import { figures, filterGoods, floorOf, floorsOf, goodsEntries, GoodsPo, inBlock, jobsOf, lastFor, monthPlan, NO_GOODS_FILTER, numbersText, onBoard } from './goods';

const po = (x: Partial<GoodsPo>): GoodsPo => ({ id: 'p1', no: 'NOF704316', styleId: 's1', jobNo: 'ONL 48460', buyer: 'BS-ONL-Main', styleNo: 'ST-1', item: 'T-shirt', merchandiser: 'M', factory: 'NFL', floor: 'Sewing-01', destination: null, ccd: '2026-12-29', qty: 1000, sewn: 1000, packed: 1000, shipped: 0, doneOn: null, state: 'READY', places: [], cartons: 0, pcs: 0, toPut: 0, takeOut: 0, nextNo: 1, missing: [], perCarton: null, updated: null, ...x });
const place = (block: string, from: number, to: number, pcs = (to - from + 1) * 24) => ({ block, from, to, cartons: to - from + 1, pcs });
test('a job is found by its number, style or PO, always with all its orders', () => {
  const all = [po({}), po({ id: 'p2', no: 'NOF111111', state: 'PASS' }), po({ id: 'p3', styleId: 's2', jobNo: 'OVS 1', buyer: 'OVS SPA', no: 'X1', styleNo: 'ZZ' })], find = (q: string) => filterGoods(all, { ...NO_GOODS_FILTER, q });
  assert.equal(find('48460').length, 2); assert.equal(find('onl 48460').length, 2); assert.deepEqual(find('nof111').map((p) => p.id), ['p2']); assert.equal(find('zz').length, 1);
  const [j] = jobsOf(find('nof111'), all); assert.deepEqual([j.pos.length, j.hits.length], [2, 1]); assert.equal(filterGoods(all, { ...NO_GOODS_FILTER, buyer: 'ONLY', state: 'PASS' }).length, 1);
});
test('what stands on the board, and its figures', () => {
  const d = { week: ['2026-12-27', '2027-01-09'] as [string, string] };
  assert.deepEqual([po({}), po({ state: 'SHIPPED' }), po({ ccd: '2027-01-10' }), po({ ccd: '2027-03-01', cartons: 3 }), po({ ccd: null })].map((p) => onBoard(d, p)), [true, false, false, true, false]);
  // A floor with a shipment schedule: its late orders stay, what the sheet does not have goes
  assert.deepEqual([po({ listed: true, ccd: '2026-11-05' }), po({ listed: true, ccd: '2027-01-10' }), po({ listed: false })].map((p) => onBoard(d, p)), [true, false, false]);
  const f = figures([po({ sewn: 900, packed: 600, state: 'PACKING' }), po({ id: 'p2', state: 'READY' }), po({ id: 'p3', styleId: 's2', state: 'PASS', shipped: 200, cartons: 4, pcs: 96 })]);
  assert.deepEqual([f.jobs, f.pos, f.sewn, f.packed, f.wip, f.ready, f.pass, f.cartons], [2, 3, 2900, 2600, 300, 1000, 800, 4]);
});
test('the plan of the month: shipped, balance, ready, passed', () => {
  const m = monthPlan([po({ shipped: 980, doneOn: '2026-12-20', state: 'SHIPPED' }), po({ id: 'p2', shipped: 100, state: 'PASS' }), po({ id: 'p3', packed: 400, state: 'PACKING' }), po({ id: 'p4', shipped: 1030, doneOn: '2026-12-20', state: 'SHIPPED' })]);
  assert.deepEqual(m, { plan: 4000, shipped: 2080, over: 30, balance: 1920, ready: 1300, pass: 900, jobs: 1 });
});
test('one order over three blocks: numbers, carton size and the last carton follow by themselves', () => {
  const p = po({ toPut: 2390 }), line = (nth: number) => ({ key: `p1|${nth}`, po: p, nth }), lines = [0, 1, 2].map(line);
  const r = goodsEntries('IN', lines, { 'p1|0': { to: '40', per: '24', block: 'A' }, 'p1|1': { to: '70', block: 'C' }, 'p1|2': { to: '100', block: 'B' } }, { date: '2026-12-30' });
  assert.deepEqual(r.wrong, []); assert.deepEqual(r.moves.map((m) => [m.fromNo, m.toNo, m.perCarton, m.qty, m.block]), [[1, 40, 24, 960, 'A'], [41, 70, 24, 720, 'C'], [71, 100, 24, 710, 'B']]);
  assert.equal(lastFor(71, 710, 24), 100); assert.match(goodsEntries('IN', lines, { 'p1|0': { to: '120', per: '24', block: 'A' } }, { date: '' }).wrong[0], /only 2,390/); assert.match(goodsEntries('IN', lines, { 'p1|0': { to: '5', per: '24' } }, { date: '' }).wrong[0], /block/);
});
test('moving and loading keep to the numbers of the block', () => {
  const p = po({ places: [place('A', 1, 40)] }), l = [{ key: 'p1|A|1', po: p, place: p.places[0], nth: 0 }];
  assert.match(goodsEntries('MOVE', l, { 'p1|A|1': { to: '41', block: 'B' } }, { date: '' }).wrong[0], /1–40/); assert.match(goodsEntries('MOVE', l, { 'p1|A|1': { to: '4', block: 'A' } }, { date: '' }).wrong[0], /already/);
  assert.deepEqual(goodsEntries('OUT', l, { 'p1|A|1': { from: '3', to: '40' } }, { date: 'd', challanNo: 'EX-1' }).moves, [{ date: 'd', kind: 'OUT', purchaseOrderId: 'p1', fromNo: 3, toNo: 40, challanNo: 'EX-1' }]);
  const two = po({ places: [place('A', 1, 5), place('B', 6, 7), place('A', 9, 9)] }), [b] = inBlock([two], 'A'); assert.deepEqual([numbersText(b.places), b.cartons], ['1–5, 9', 6]);
});
test('sewing floors by name, the own factory first', () => {
  const rows = [po({ id: 'a' }), po({ id: 'b', floor: 'S-02', factory: 'NCL' }), po({ id: 'c', floor: null })];
  assert.deepEqual(floorsOf(rows), ['NFL Sewing 1', 'NCL Sewing 2']); assert.equal(floorOf(rows[2]), '');
});
