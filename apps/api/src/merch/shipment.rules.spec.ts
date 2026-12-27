import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownDay, shipmentBy, ShipJob } from './shipment.rules';

type J = ShipJob & { buyer: string };
const job = (o: Partial<J>): J => ({ buyer: 'B1', qty: 1000, shipped: 1000, done: true, due: '2026-12-10', last: '2026-12-10', ...o });

test('a finished job is on time up to its last closing date, late after it, and left out of the % without a day', () => {
  const [b1, b2] = shipmentBy([job({}), job({ last: '2026-12-14', shipped: 980 }), job({ last: '2026-12-12', shipped: 1030 }), job({ last: null }), job({ done: false, shipped: 300 }), job({ buyer: 'B2', due: null })], (j) => j.buyer);
  assert.deepEqual(b1, { key: 'B1', jobs: 4, onTime: 1, late: 2, unknown: 1, onTimePct: 33, lateDays: 3, order: 4000, shipped: 4010, short: 20, over: 30, shippedPct: 100.3 });
  assert.deepEqual([b2.jobs, b2.unknown, b2.onTimePct, b2.lateDays], [1, 1, null, null]);
});
test('a job that is not finished stands nowhere', () => {
  assert.deepEqual(shipmentBy([job({ done: false })], (j) => j.buyer), []);
});
test('the day counts only when the dated pieces alone make the job shipped', () => {
  const done = (s: number, q: number) => q > 0 && s >= q * 0.97;
  assert.equal(knownDay('2026-12-10', 980, 1000, done), '2026-12-10');
  assert.equal(knownDay('2026-12-10', 60, 1000, done), null); // leftovers of an old job that left without a day
  assert.equal(knownDay(null, 0, 1000, done), null);
});
