import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceAt, behind, FollowRow, followState, inOrder, nowOf, shipOn } from './follow-up';

const T = '2027-01-10';
const plan = (x: Partial<NonNullable<FollowRow['shipPlan']>>) => ({ date: null, reason: 'Fabric delay', note: '', cancelled: false, by: null, on: T, changes: [], ...x });
const job = (x: Partial<FollowRow> = {}): FollowRow => ({
  id: 'a', orderId: 'a', jobNo: '48001', buyer: 'ONLY', styleNo: 'S', item: null, merchandiser: null, ccd: '2027-01-20', orderQty: 1000, stage: '', now: ['Need Cut'], shipped: false, ta: 'APPROVED', version: 1, slip: 0, exFactory: null, floor: null, lineId: null, lineName: null, planState: null, start: null, finish: null, forecast: null, sewingStatus: '',
  fabricRequired: 0, fabricDelivered: 0, fabricPct: null, trims: null, cut: 0, input: 0, sewn: 0, packed: 0, ship: 0, steps: [], made: {}, needs: { print: false, emb: false }, day: {}, shipPlan: null, lastShip: null, ...x,
});
test('the factory date takes the place of the buyer date, which stays known', () => {
  const j = job({ ccd: '2027-01-05', slip: 9, shipPlan: plan({ date: '2027-01-12' }) });
  assert.equal(shipOn(j), '2027-01-12'); assert.equal(behind(j), 2); assert.equal(followState(j, T), 'MISS');
  assert.equal(followState(job({ ccd: '2027-01-05', slip: 9 }), T), 'PASSED');
  assert.equal(followState(job({ ccd: '2027-01-05', slip: 7, shipPlan: plan({ date: '2027-01-12' }) }), T), 'OK');
});
test('states', () => {
  assert.deepEqual([job({ shipPlan: plan({ cancelled: true }) }), job({ shipped: true, ccd: '2027-01-01' }), job({ ccd: null }), job({ ccd: '2027-01-01', ship: 400 }), job()].map((j) => followState(j, T)), ['CANCELLED', 'SHIPPED', 'NODATE', 'SHORT', 'OK']);
  assert.deepEqual(inOrder([job({ id: 'c', shipPlan: plan({ cancelled: true }), ccd: '2027-01-01' }), job({ id: 'b' }), job({ id: 'a', ccd: '2027-01-11' })], T).map((j) => j.id), ['a', 'b', 'c']);
});
test('balance of a stage; a cancelled order says so', () => {
  const j = job({ made: { CUT: 1010, INPUT: 400 }, cut: 1010 });
  assert.deepEqual(['CUT', 'PRINT_RECEIVE', 'INPUT', 'SHIP'].map((p) => balanceAt(j, p)), [0, null, 600, 1000]);
  assert.deepEqual([nowOf(j), nowOf(job({ shipPlan: plan({ cancelled: true }) }))], [['Need Cut'], ['Cancelled']]);
});
