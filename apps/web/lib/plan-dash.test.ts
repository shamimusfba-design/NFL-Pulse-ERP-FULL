import assert from 'node:assert/strict';
import test from 'node:test';
import { actionOf, airRisk, DashRow, joinRows, lineOf, overloads, periodDays, trimsState } from './plan-dash';
import type { PlanRow } from './planning';

const job = (o: Partial<DashRow> = {}) => ({ id: 'a', jobNo: '1', buyer: 'B', styleNo: 'S', ccd: '2027-01-20', orderQty: 1000, shipped: false, slip: 0, cut: 0, sewn: 0, packed: 0, ship: 0, steps: [], trims: null, lineName: null, fabricPct: null, value: 0, smv: null, cm: null, orderedOn: null, ...o }) as DashRow;

test('a line weighs SMV and CM by pieces and leaves out the jobs without them', () => {
  const l = lineOf('x', [job({ orderQty: 1000, smv: 10, cm: 12, orderedOn: '2026-10-22', slip: 3 }), job({ orderQty: 3000, smv: 6, cm: 8, ship: 500, lineName: '5' }), job({ orderQty: 2000 })], '2026-12-30');
  assert.deepEqual([l.jobs, l.pcs, l.avgQty, l.smv, l.cm, l.lead, l.late, l.onLine, l.left], [3, 6000, 2000, 7, 9, 90, 1, 3000, 5500]);
});
test('trims: the store, then the report, then the order', () => {
  assert.equal(trimsState({ items: 3, inHouse: 3 }, null, true), 'IN'); assert.equal(trimsState({ items: 3, inHouse: 1 }, 'ok', true), 'ORDERED');
  assert.equal(trimsState(null, 'ok', null), 'IN'); assert.equal(trimsState(null, 'Poly due.', null), 'DUE'); assert.equal(trimsState(null, null, null), 'NONE'); assert.equal(trimsState(null, null, false), 'DUE');
});
test('air risk is a week late and not past its ship date; the action follows the work', () => {
  assert.equal(airRisk(job({ slip: 7 }), '2026-12-30'), true); assert.equal(airRisk(job({ slip: 6 }), '2026-12-30'), false); assert.equal(airRisk(job({ slip: 9, ccd: '2026-12-01' }), '2026-12-30'), false); assert.equal(airRisk(job({ slip: 9, ccd: '2027-04-01' }), '2026-12-30'), false);
  assert.equal(actionOf(job({ fabricPct: 40 })), 'Fabric first'); assert.equal(actionOf(job({ cut: 10 })), 'Give a sewing line'); assert.equal(actionOf(job({ cut: 10, lineName: '4' })), 'Start sewing earlier'); assert.equal(actionOf(job({ sewn: 980 })), 'Finish and pack first');
});
test('an overload is solved by overtime, by a floor with room, or outside; the same room is not given twice', () => {
  const c = (floor: string, load: number) => ({ floor, week: 'w', load, can: 1000 });
  assert.deepEqual(overloads([c('A', 1150)])[0].action, { kind: 'overtime', hours: 1.5 });
  const o = overloads([c('A', 1600), c('B', 1500), c('C', 300)]);
  assert.deepEqual(o.map((x) => x.action), [{ kind: 'move', to: 'C', qty: 600, hours: 0, out: 0 }, { kind: 'move', to: 'C', qty: 100, hours: 2, out: 200 }]);
  assert.deepEqual(overloads([c('A', 1600), c('B', 1000)])[0].action, { kind: 'out', out: 600 });
});
test('periods and the join', () => {
  assert.deepEqual(periodDays('month', '2027-02'), { from: '2027-02-01', to: '2027-02-28' }); assert.deepEqual(periodDays('slot', '2027-01-2'), { from: '2027-01-11', to: '2027-01-20' });
  const r = joinRows([job() as PlanRow], [{ id: 'a', value: 50, est: true, smv: 5, cm: 6 }], null)[0]; assert.deepEqual([r.value, r.smv, r.trimsNow, r.run], [50, 5, 'NONE', null]);
});
