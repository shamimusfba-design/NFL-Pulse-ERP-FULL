import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandOf, brandOf, cmBy, DashJob, monthLines, price, sumBy, totals } from './dashboard.rules';

const done = (s: number, q: number) => q > 0 && s >= q * 0.97;
const job = (o: Partial<DashJob>): DashJob => ({ id: 'x', buyer: 'B1', item: 'Tee', merchandiserId: 'u1', merchandiser: 'Asha', team: 'Team 1', qty: 1000, shipped: 0, shippedYear: 0, air: 0, ordered: '2026-10', ship: '2026-12', fob: null, cm: null, smv: null, ...o });
const jobs = [job({ id: 'a', fob: 3, shipped: 1000, shippedYear: 900, air: 200 }), job({ id: 'b', cm: 6, smv: 8 }), job({ id: 'c', qty: 500, ship: '2027-01', ordered: null }), job({ id: 'd', buyer: 'B2', merchandiser: 'Biplob', merchandiserId: 'u2', cm: 12, smv: 15, ship: '2027-01', shipped: 400 })];

test('an entered FOB stands; without one the FOB is estimated from the CM, of the job or of its buyer', () => {
  const p = price(jobs, 20, done);
  assert.deepEqual(p.map((j) => [j.id, j.price, j.est, j.left]), [['a', 3, false, 0], ['b', 2.5, true, 1000], ['c', 2.5, true, 500], ['d', 5, true, 600]]); // 6 $/dz = 0.50 a piece; ÷ 20% = 2.50
  assert.equal(price([job({ buyer: 'B9' })], 20, done)[0].price, null); // no CM anywhere: no price, never a made-up one
  assert.equal(price([job({ buyer: 'B9' }), job({ buyer: 'B1', cm: 6, smv: 8 })], 25, done)[0].price, 2); // another buyer's CM is the last resort
});
test('sums say how much of the value is estimated, what is shipped and what went by air', () => {
  const p = price(jobs, 20, done), m = sumBy(p, (j) => j.merchandiser);
  assert.deepEqual(m.find((x) => x.key === 'Asha'), { key: 'Asha', jobs: 3, pcs: 2500, value: 6750, estValue: 3750, shipped: 1000, shippedValue: 3000, left: 1500, leftValue: 3750, openJobs: 2, airJobs: 1, airPcs: 200 });
  const t = totals(p);
  assert.deepEqual(t, { inHand: { jobs: 3, pcs: 2100, value: 6750 }, shipped: { pcs: 900, value: 2700 }, avgFob: 3.36, estShare: 74, noPrice: 0, air: { jobs: 1, pcs: 200 }, noOrderDate: { jobs: 1, pcs: 500 } }); // shipped counts what left this year, not the month the job was due
});
test('months carry the orders received, what ships, the projection and the target', () => {
  const l = monthLines(price(jobs, 20, done), '2026-10', '2027-01', new Map([['2027-01', 4000]]), new Map([['2026-12', 9000]]));
  assert.deepEqual(l.map((x) => [x.month, x.inPcs, x.due.pcs, x.due.shipped, x.due.left, x.projected, x.target]), [['2026-10', 3000, 0, 0, 0, null, null], ['2026-11', 0, 0, 0, 0, null, null], ['2026-12', 0, 2000, 1000, 1000, null, 9000], ['2027-01', 0, 1500, 400, 1100, 4000, null]]);
});
test('CM against SMV counts only jobs with their own SMV', () => {
  const c = cmBy(price(jobs, 20, done), (j) => bandOf(j.smv!));
  assert.deepEqual(c, [{ key: '5 to 8', jobs: 1, pcs: 1000, smv: 8, cm: 6, perMinute: 6.25 }, { key: '12 to 18', jobs: 1, pcs: 1000, smv: 15, cm: 12, perMinute: 6.67 }]);
  assert.equal(bandOf(5), 'Up to 5'); assert.equal(bandOf(30), 'Over 18');
});
test('a brand always says its buyer', () => {
  assert.equal(brandOf('OVS', 'Woman Dept-6111'), 'OVS: Woman Dept-6111');
  assert.equal(brandOf('NAME IT', 'Name It Kids'), 'Name It Kids');
  assert.equal(brandOf('Only & Sons', 'Only&Sons Junior'), 'Only&Sons Junior');
  assert.equal(brandOf('NAME IT', null), 'NAME IT, no sub-brand');
});
