import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPlan, DEFAULT_TABLES, GOALS, LayInput, layIssues, layProblem, layStats, solveLay, tableOf, targetOf } from './cutting.rules';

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
