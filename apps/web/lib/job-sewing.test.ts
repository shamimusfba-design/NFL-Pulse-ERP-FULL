import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutUse, sewingFacts } from './job-sewing';
import { byPo } from './job-qty';
import { lastNeeds, testRows } from './lab-tests';

// 40 people for 10 hours, SMV 6: 2,400 pcs = 14,400 of 24,000 minutes, 60%.
const days = [{ date: '2026-12-01', output: 2400, earned: 14400, available: 24000, people: 40 }, { date: '2026-12-02', output: 1200, earned: 7200, available: 12000, people: 40 }, { date: '2026-12-02', output: 400, earned: null, available: null, people: null }];
const money = { money: true as const, cm: 6, from: 'COST_SHEET' as const, rate: { taka: 6, dollar: 120, usd: 0.05, on: '2026-12-01' } };
test('hours, output and efficiency of a job; a day without people counts in the output only', () => {
  const f = sewingFacts(days, { money: false }); assert.deepEqual([f.hours, f.days, f.perDay, f.perHour, f.efficiency, f.people, f.sewn, f.known, f.cost, f.breakEven], [15, 2, 2000, 240, 60, 40, 4000, 3600, null, null]);
});
test('cost against CM, and at break-even both are the same', () => {
  const f = sewingFacts(days, money); assert.deepEqual([f.cost, f.earnedCm, f.gain, f.costPerDozen].map((v) => Math.round(v! * 100) / 100), [1800, 1800, 0, 6]); assert.equal(Math.round(f.breakEven!), 60); assert.equal(Math.round(f.breakEvenHour!), 240);
  assert.equal(sewingFacts(days, { ...money, rate: null }).cost, null); assert.equal(sewingFacts([], money).hours, null);
});
test('fabric used against the file', () => { const u = cutUse({ used: 260, pcs: 1200 }, 2.5); assert.deepEqual([u.need, u.diff, Math.round(u.kgDz! * 100) / 100], [250, 10, 2.6]); assert.equal(cutUse({ used: 0, pcs: 0 }, 2.5).diff, null); });
test('lab tests by group, only those that apply; the last requirement of the buyer comes back', () => {
  const g = testRows([{ colour: 'Red', batch: 'B1', test: { result: 'Fail', date: '2026-12-01', note: null, items: { Azo: 'Pass', Shrinkage: 'Fail', pH: 'N/A', 'Old test': 'Pass' }, values: { Shrinkage: { got: '-7%', need: '-5%' } } } }]);
  assert.deepEqual(g.map((x) => [x.group, x.rows.map((r) => [r.test, r.got, r.need, r.result])]), [['Physical', [['Shrinkage', '-7%', '-5%', 'Fail'], ['Old test', '', '', 'Pass']]], ['Chemical', [['Azo', '', '', 'Pass']]]]);
  assert.deepEqual(lastNeeds({ 'A|r': { d: '2026-12-02', v: { pH: { need: '7' } } }, 'A|b': { d: '2026-12-01', v: { pH: { need: '6' } } }, 'B|r': { d: '2026-12-03', v: { pH: { need: '9' } } } }, (k) => k.startsWith('A')), { pH: '7' });
});
test('PO lines make the PO quantity, with a total where a PO has several lines', () => {
  const l = byPo([{ poNumber: 'P1', qty: 100, breakdowns: [{ color: 'Red', size: 'S', qty: 40 }, { color: 'Red', size: 'M', qty: 20 }, { color: 'Blue', size: 'S', qty: 30 }] }, { poNumber: 'P2', qty: 50 }]);
  assert.deepEqual(l.map((r) => [r.po, r.color, r.at.S || 0, r.qty, !!r.sub]), [['P1', 'Red', 40, 60, false], ['P1', 'Blue', 30, 30, false], ['P1', '', 0, 10, false], ['P1', '', 70, 100, true], ['P2', '', 0, 50, false]]);
});
