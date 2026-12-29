import assert from 'node:assert/strict';
import test from 'node:test';
import { demoOrders, demoOutside, demoQuota, demoTimes, demoWeeks, noQuota, partOf } from './demo-fill';

const months = (now: number[], last = 0) => now.map((n, i) => ({ m: String(i + 1).padStart(2, '0'), now: n, last }));
const cell = (quota: number | null) => ({ quota, ordered: 20000, accepted: 0, jobs: 1, projected: 0, typed: false, confirmed: 0 });
const report = (...q: (number | null)[]) => ({ rows: q.map((x, i) => ({ id: `q${i}`, monthQty: null, months: { '2027-01': cell(x) } })) }) as any;

test('the same text gives the same part, between 0 and 1', () => { assert.equal(partOf('a'), partOf('a')); for (const x of ['a', 'b', '49369', '']) assert.ok(partOf(x) >= 0 && partOf(x) < 1); });
test('demo orders leave the real months and fill only those before the first entry', () => {
  const now = [0, 0, 0, 0, 100, 900000, 800000, 0, 0, 0, 0, 0], l = demoOrders(months(now), '07');
  assert.deepEqual(l.map((x) => x.now), now); assert.deepEqual(l.map((x) => x.nowDemo > 0), now.map((_, i) => i < 5)); assert.ok(l.every((x) => x.lastDemo > 0));
  assert.ok(demoOrders(months(Array(12).fill(5000), 10), '12').every((x) => !x.lastDemo && !x.nowDemo)); assert.ok(demoOrders(months(Array(12).fill(0)), '12').every((x) => !x.lastDemo));
});
test('demo weeks stand only before the first shipment', () => { const l = demoWeeks([{ w: '2026-12-21', sea: 1000, air: 0 }], 3); assert.deepEqual(l.map((x) => x.w), ['2026-12-07', '2026-12-14', '2026-12-21']); assert.deepEqual(l[2], { w: '2026-12-21', sea: 1000, air: 0, demo: 0 }); assert.deepEqual(demoWeeks([]), []); });
test('demo quota comes only when no sub-brand has one', () => { assert.equal(noQuota(report(null, null)), true); assert.equal(noQuota(report(null, 0)), false); const c = demoQuota(report(null)).rows[0].months['2027-01']; assert.equal(c.ordered, 20000); assert.ok(c.quota! > 0); });
test('demo days of a step stand beside its real T&A days', () => { const [l] = demoTimes([{ id: 'A', jobs: 1, lead: null, steps: {} }], [{ buyer: 'A', steps: [{ key: 'knitting', start: '2026-12-01', end: '2026-12-10' }] }] as any, (j) => j.buyer, ['knitting', 'dyeing']); assert.equal(l.steps.knitting.given, 10); assert.equal(l.steps.dyeing, undefined); });
test('demo factories never send more than given nor return more than sent', () => { for (const s of ['printing', 'embroidery']) for (const r of demoOutside(s, '2026-12-30')) assert.ok(r.received <= r.sent && r.sent <= r.given && r.id === null); });
