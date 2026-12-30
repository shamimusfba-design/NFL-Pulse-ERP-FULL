import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { demoOrders, demoTimes, demoWeeks, partOf } from './demo-fill';
import { demoStore } from './trims-demo';

const mode = (demo?: string) => { (globalThis as any).document = { documentElement: { dataset: { demo } } }; };
const months = (now: number[], last = 0) => now.map((n, i) => ({ m: String(i + 1).padStart(2, '0'), now: n, last }));
afterEach(() => { delete (globalThis as any).document; });

test('the same text gives the same part, between 0 and 1', () => { assert.equal(partOf('a'), partOf('a')); for (const x of ['a', 'b', '49369', '']) assert.ok(partOf(x) >= 0 && partOf(x) < 1); });
test('demo orders leave the real months and fill only those before the first entry', () => {
  mode('on'); const now = [0, 0, 0, 0, 100, 900000, 800000, 0, 0, 0, 0, 0], l = demoOrders(months(now), '07');
  assert.deepEqual(l.map((x) => x.now > 100), now.map((_, i) => i < 7)); assert.deepEqual(l.slice(5).map((x) => x.now), now.slice(5)); assert.ok(l.every((x) => x.last > 0));
  const full = months(Array(12).fill(5000), 10); assert.deepEqual(demoOrders(full, '12'), full);
});
test('demo weeks stand only before the first shipment', () => { mode('on'); const l = demoWeeks([{ w: '2026-12-21', sea: 1000, air: 0 }], 3); assert.deepEqual(l.map((x) => x.w), ['2026-12-07', '2026-12-14', '2026-12-21']); assert.deepEqual(l[2], { w: '2026-12-21', sea: 1000, air: 0 }); assert.deepEqual(demoWeeks([]), []); });
const line = { id: 'A', jobs: 1, lead: null, steps: {} }, job = [{ buyer: 'A', steps: [{ key: 'knitting', start: '2026-12-01', end: '2026-12-10' }] }] as any;
test('demo days of a step stand beside its T&A days', () => { mode('on'); const [l] = demoTimes([line], job, (j) => j.buyer, ['knitting', 'dyeing']); assert.equal(l.steps.knitting.given, 10); assert.equal(l.steps.dyeing, undefined); });
test('nothing is made up with Demo mode off or on a real server', () => {
  for (const m of ['off', undefined]) { mode(m); const l = months([0, 0, 500]); assert.deepEqual(demoOrders(l, '03'), l); assert.equal(demoWeeks([{ w: '2026-12-21', sea: 1, air: 0 }]).length, 1); assert.deepEqual(demoTimes([line], job, (j) => j.buyer, ['knitting']), [line]); }
});
test('the demo Trims Store never receives more than ordered nor issues more than it has, and fills a day once', () => {
  const item = (id: string, totalOrderQty: number) => ({ id, itemName: 'Care label', unit: 'PCS', category: 'LABEL', totalOrderQty, requiredQty: totalOrderQty, receivedQty: 0, deliveredQty: 0, balanceQty: totalOrderQty, deliveryBalance: 0, qualityStatus: 'PASS', rackNo: '', shelfNo: '', supplierName: '' });
  const start = { racks: [], gatePasses: [], movements: [], jobs: Array.from({ length: 30 }, (_, i) => ({ id: `j${i}`, jobNo: `${i}`, buyer: 'B', styleNo: 's', orderQty: 1000, shipmentDate: '', checklistStatus: 'ACCEPTED', items: [item('a', 1000), item('b', 0)] })) } as any;
  const a = demoStore(start, '2026-12-30'); assert.equal(demoStore(a, '2026-12-30'), a); assert.ok(a.movements.length > 20 && a.gatePasses.length > 0);
  for (const j of demoStore(a, '2027-01-09').jobs) for (const it of j.items) assert.ok(it.totalOrderQty > 0 && it.receivedQty <= it.totalOrderQty && it.deliveredQty <= it.receivedQty);
});
