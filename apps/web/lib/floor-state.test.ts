import assert from 'node:assert/strict';
import test from 'node:test';
import { byLine, floorLines, hasWork, isOpenIn, leftOf, linesByName, mainStatus, sectionCards, stateRows } from './floor-state';
import type { GoodsPo } from './goods';
import type { DashRow } from './plan-dash';

const job = (o: Record<string, unknown> = {}) => ({ id: 'a', factory: 'NFL', floor: 'F1', orderQty: 1000, shipped: false, now: ['Cut Run'], cut: 0, input: 0, sewn: 0, packed: 0, ship: 0, made: {}, needs: {}, fabricRequired: 0, fabricDelivered: 0, trimsNow: 'NONE', ...o }) as unknown as DashRow;
const po = (o: Partial<GoodsPo>) => ({ styleId: 'a', qty: 500, packed: 500, shipped: 0, pcs: 0, state: 'READY', ...o }) as GoodsPo;

test('a floor adds up: load = shipped + closed short + balance', () => {
  const rows = stateRows([job({ ship: 1040, shipped: true }), job({ id: 'b', ship: 980, shipped: true }), job({ id: 'c', ship: 300 }), job({ id: 'd', floor: null })], []), l = floorLines(rows);
  assert.deepEqual(l.map((x) => x.id), ['NFL|F1', 'none']);
  assert.deepEqual([l[0].load, l[0].sent, l[0].over, l[0].short, l[0].balance], [3000, 2280, 40, 20, 700]);
  for (const x of l) assert.equal(x.load, x.sent + x.short + x.balance);
});
test('a section owes the order less what is done; print and embroidery only where the job needs them', () => {
  const l = leftOf(job({ cut: 800, input: 500, sewn: 200, needs: { print: true }, made: { PRINT_RECEIVE: 600 } }));
  assert.deepEqual([l.cutting, l.print, l.emb, l.sew], [200, 400, 0, 800]);
  assert.equal(leftOf(job({ cut: 100, sewn: 900 })).cutting, 100); // sewn pieces were cut
  assert.deepEqual(Object.values(leftOf(job({ shipped: true, ship: 990 }))).slice(3, 10), [0, 0, 0, 0, 0, 0, 0]);
});
test('ready pieces follow the warehouse, never more than the balance', () => {
  const l = leftOf(job({ ship: 100 }), [po({ state: 'PASS' }), po({}), po({ state: 'PACKING' })]);
  assert.deepEqual([l.pass, l.ready], [500, 400]);
  assert.deepEqual([leftOf(job({ packed: 990 })).ready, leftOf(job({ packed: 990, now: ['Inspection Pass'] })).pass, leftOf(job({ packed: 400 })).ready], [990, 990, 0]);
});
test('what nobody has written is not zero', () => {
  const l = leftOf(job()); assert.deepEqual([l.fabric, l.trims], [null, null]);
  assert.equal(leftOf(job({ fabricRequired: 100, fabricDelivered: 40 })).fabric, 60); assert.equal(leftOf(job({ cut: 1000 })).fabric, 0);
  assert.equal(leftOf(job({ trimsNow: 'ORDERED' })).trims, false);
});
test('one status a job', () => { assert.deepEqual([mainStatus(['Cut Run', 'Sewing Running', 'Part Shipped']), mainStatus(['Part Shipped']), mainStatus([])], ['Sewing Running', 'Part Shipped', '']); });

test('the lines of the merchandisers hold the same jobs and pieces as the floors, those without a name last', () => {
  const job = (id: string, mr: string, orderQty: number, floor: string) => ({ id, merchandiser: mr, orderQty, ship: 0, sewn: 0, packed: 0, input: 0, cut: 0, now: [], made: {}, fabricRequired: 0, fabricDelivered: 0, trimsNow: 'NONE', factory: 'NFL', floor, shipped: false }) as unknown as DashRow;
  const rows = stateRows([job('1', 'A', 10, 'Sewing 1'), job('2', '', 50, 'Sewing 1'), job('3', 'B', 30, ''), job('4', 'A', 5, 'Sewing 2')], []), by = linesByName(rows, (j) => j.merchandiser || '');
  assert.deepEqual(by.map((l) => [l.id, l.jobs, l.load]), [['B', 1, 30], ['A', 2, 15], ['', 1, 50]]);
  const all = (l: { load: number; jobs: number }[]) => [l.reduce((a, x) => a + x.load, 0), l.reduce((a, x) => a + x.jobs, 0)];
  assert.deepEqual(all(by), all(floorLines(rows)));
});

test('the job list goes line by line: NFL by letter, NCL by number, no line last, open before shipped', () => {
  const r = (id: string, factory: string, lineName: string | null, o = {}) => job({ id, jobNo: id, factory, lineName, start: null, ccd: null, ...o }), rows = stateRows([r('1', 'NCL', '10A'), r('2', 'NFL', null), r('3', 'NFL', 'ZA1'), r('4', 'NCL', '2'), r('5', 'NFL', 'B', { shipped: true }), r('6', 'NFL', 'B', { start: '2027-01-09' }), r('7', 'NFL', 'A1'), r('8', 'NFL', 'B', { start: '2027-01-02' }), r('9', 'NFL', 'Z1')], []);
  assert.deepEqual(byLine(rows).map((j) => j.id), ['7', '8', '6', '5', '9', '3', '4', '1', '2']);
});
test('every step has its balance, and a job without print has none', () => {
  const l = leftOf(job({ cut: 900, input: 700, sewn: 400, packed: 250, ship: 100 }));
  assert.deepEqual([l.cutting, l.input, l.sew, l.pack, l.balance, l.print], [100, 300, 600, 750, 900, 0]);
  assert.equal(hasWork(job(), 'PRINT'), false); assert.equal(hasWork(job({ made: { PRINT_SEND: 5 } }), 'PRINT'), true);
});

test('section cards: need = done + left, kg and pieces apart, what nobody wrote is counted apart', () => {
  const rows = stateRows([
    job({ id: 'a', cut: 600, needs: { print: true }, made: { PRINT_RECEIVE: 200 }, fabricRequired: 300, fabricDelivered: 100, knit: { need: 320, made: 250 } }), job({ id: 'b' }),
    job({ id: 'c', shipped: true, ship: 980, fabricRequired: 200, fabricDelivered: 190, knit: { need: 210, made: 0 } }), job({ id: 'd', cut: 1000, sewn: 1000 }),
  ], []), c = Object.fromEntries(sectionCards(rows).map((x) => [x.key, [x.need, x.done, x.left, x.jobs, x.none]]));
  assert.deepEqual(c.knit, [530, 460, 70, 1, 1]); assert.deepEqual(c.dye, [500, 300, 200, 1, 1]); // c is shipped: nothing is left of it; d is cut, so nobody waits for its fabric
  assert.deepEqual(c.cut, [3980, 2580, 1400, 2, 0]); assert.deepEqual(c.print, [1000, 200, 800, 1, 0]); assert.deepEqual(c.emb, [0, 0, 0, 0, 0]);
  assert.deepEqual(c.sew, [3980, 1980, 2000, 2, 0]); assert.deepEqual(c.ship, [3980, 980, 3000, 3, 0]); // 20 closed short are not needed
  assert.deepEqual(rows.filter(isOpenIn('print')).map((j) => j.id), ['a']);
});
