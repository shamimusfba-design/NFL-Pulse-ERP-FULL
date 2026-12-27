import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedPct, autoPlan, dayTarget, DEFAULT_TABLES, GOALS, LayInput, layIssues, layProblem, layStats, outSince, shareCut, solveLay, tableOf, targetOf, sizeOrder } from './cutting.rules';

test('the cutting matrix is the extra of the lay plan, by the pcs of each colour', () => {
  const work = { print: 'Print' }, a = { mode: 'matrix' as const, value: 0, work };
  assert.deepEqual([targetOf([300, 300, 300, 300], a), targetOf([1000, 2000], a), allowedPct([300, 900], { ...a, work: { print: 'Print', aop: true } })], [[327, 327, 327, 327], [1060, 2120], 14]);
  const p: LayInput = { ...base, qty: { Navy: [300, 300, 300, 300] }, allowance: a, tolerancePct: 1 }, rows = solveLay(p);
  assert.deepEqual([layIssues({ ...p, rows }), layProblem({ ...p, rows })], [[], null]);
  assert.match(layIssues({ ...p, rows: [{ color: 'Navy', ratio: [1, 1, 1, 1], ply: 80 }, ...rows] }).join(), /over, the limit is/);
});
const base: LayInput = { sizes: ['S', 'M', 'L', 'XL'], qty: { Black: [170, 330, 310, 190] }, allowance: { mode: 'pct', value: 2 }, maxPly: 80, minPly: 10, maxGarments: 6, tolerancePct: 3, goal: 'balanced', ratio: [1, 2, 2, 1], rows: [] };

test('extra cutting is added per size and rounded up', () => {
  assert.deepEqual(targetOf([100, 101], { mode: 'pct', value: 2 }), [102, 104]);
  assert.deepEqual(targetOf([100, 0], { mode: 'pcs', value: 5 }), [105, 0]);
  assert.deepEqual(targetOf([100, 0], { mode: 'none', value: 5 }), [100, 0]);
});

test('every goal covers the order inside the ply, marker and overcut limits', () => {
  for (const goal of GOALS) {
    const rows = solveLay({ ...base, goal });
    assert.deepEqual(layIssues({ ...base, goal, rows }), [], goal);
  }
  const target = targetOf(base.qty.Black, base.allowance), by = (goal: any) => layStats(solveLay({ ...base, goal }), target);
  assert.ok(by('runs').cuttings <= by('overcut').cuttings);
  assert.ok(by('overcut').over <= by('runs').over);
});

test('awkward orders are still covered', () => {
  for (const qty of [[1, 0, 0, 0], [3, 7, 2, 1], [5000, 12000, 11000, 40], [0, 999, 0, 1]]) {
    const p = { ...base, qty: { A: qty } }, rows = solveLay(p), s = layStats(rows, targetOf(qty, p.allowance));
    assert.equal(s.short, 0, qty.join()); assert.ok(rows.every((r) => r.ply <= 80 && r.ratio.reduce((a, b) => a + b, 0) <= 6), qty.join());
  }
});

test('a locked cutting stays and only the rest is planned', () => {
  const locked = { color: 'Black', ratio: [1, 2, 2, 1], ply: 50, locked: true };
  const rows = solveLay({ ...base, rows: [locked, { color: 'Black', ratio: [6, 0, 0, 0], ply: 5 }] });
  assert.deepEqual(rows[0], locked);
  assert.equal(rows.filter((r) => r.ratio[0] === 6 && r.ply === 5).length, 0);
  assert.deepEqual(layIssues({ ...base, rows }), []);
});

test('issues name the colour, the size and the limit', () => {
  const text = layIssues({ ...base, rows: [{ color: 'Black', ratio: [4, 4, 0, 0], ply: 90 }] }).join('|');
  assert.match(text, /90 plies, the limit is 80/); assert.match(text, /8 garments/); assert.match(text, /Black L: 317 pcs short/); assert.match(text, /Black S: 186 pcs over/);
});

test('typed values are checked before planning', () => {
  assert.equal(layProblem(base), null);
  assert.match(layProblem({ ...base, maxPly: 0 })!, /highest/); assert.match(layProblem({ ...base, sizes: ['S', 'S', 'L', 'XL'] })!, /sizes/);
  assert.match(layProblem({ ...base, qty: { Black: [1, 2] } })!, /every size/); assert.match(layProblem({ ...base, goal: 'ratio', ratio: [1, 2] })!, /ratio/);
  assert.match(layProblem({ ...base, rows: [{ color: 'Red', ratio: [1, 0, 0, 0], ply: 5 }] })!, /every cutting/);
});

test('auto plan: earliest sewing first, table of the floor, capacity respected, the rest explained', () => {
  const need = (styleId: string, qty: number, sewingStart: string | null, more = {}) => ({ styleId, color: 'A', qty, floor: 'Sewing-01', sewingStart, ccd: null, blocked: null, ...more });
  const r = autoPlan([need('late', 3000, '2026-02-01'), need('first', 4000, '2026-01-05'), need('noFab', 10, '2026-01-01', { blocked: 'No fabric' }), need('noFloor', 10, null, { floor: null })], ['d1', 'd2'], DEFAULT_TABLES, 1500, new Map([['d1|T5', 500]]));
  assert.deepEqual(r.slots.map((s) => [s.styleId, s.date, s.table, s.qty]), [['first', 'd1', 'T5', 1000], ['first', 'd1', 'T6', 1500], ['first', 'd2', 'T5', 1500], ['late', 'd2', 'T6', 1500]]);
  assert.deepEqual(r.left.map((l) => [l.styleId, l.qty, l.why]), [['noFab', 10, 'No fabric'], ['late', 1500, 'Tables are full'], ['noFloor', 10, 'No cutting table for this floor']]);
  assert.deepEqual(tableOf('T9 · Sewing-04'), { code: 'T9', floor: 'Sewing-04' });
});

test('cut pieces go to the table they were entered with, the rest fills the plan in order', () => {
  const plan = [{ id: 'a', table: 'T1', qty: 300 }, { id: 'b', table: 'T2', qty: 200 }].map((p) => ({ ...p, date: '2026-12-24', styleId: 's', color: 'Black' })), cut = (table: string | null, qty: number, more = {}) => ({ date: '2026-12-24', styleId: 's', color: 'BLACK', table, qty, ...more });
  assert.deepEqual([...shareCut(plan, [cut(null, 350)]).done.values()], [300, 50]);
  assert.deepEqual([...shareCut(plan, [cut(null, 250), cut('T2', 150)]).done.values()], [250, 150]);
  assert.deepEqual([...shareCut(plan, [cut(null, 600)]).done.values()], [300, 300], 'more than planned stays with the last line');
  const r = shareCut(plan, [cut('T5', 80), cut(null, 40, { color: 'Navy' })]); assert.deepEqual([...r.done.values()], [0, 0]); assert.equal(r.loose.length, 2);
  assert.deepEqual([...shareCut([{ ...plan[0], color: 'ALL' }], [cut(null, 40), cut(null, 60, { color: 'Navy' })]).done.values()], [100]);
});

test('the oldest challan is closed first', () => {
  const sent = [{ date: '2026-12-10', qty: 100 }, { date: '2026-12-15', qty: 50 }];
  assert.deepEqual([outSince(sent, 0), outSince(sent, 99), outSince(sent, 100), outSince(sent, 150)], ['2026-12-10', '2026-12-10', '2026-12-15', null]);
});

test('day target of a line: IE, then the line plan, then its own average', () => {
  assert.deepEqual([dayTarget(900, 800, 700)?.from, dayTarget(0, 800, 700)?.from, dayTarget(0, 0, 700.4)], ['IE', 'PLAN', { qty: 700, from: 'AVERAGE' }]); assert.equal(dayTarget(0, 0, 0), null);
});
test('sizes run from small to large, whatever order they were saved in', () => {
  assert.deepEqual(sizeOrder(['L', 'XXL', 'M', 'S', 'M', 'XS']), ['XS', 'S', 'M', 'L', 'XXL']);
  assert.deepEqual(sizeOrder(['146/152', '98/104', '10Y', '2Y', 'One size']), ['2Y', '10Y', '98/104', '146/152', 'One size']);
});
