import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditResult, auditStates, checkProblem, stateFor } from './quality.rules';

const audit = (checkedQty: number, defectiveQty: number, x: object = {}) => ({ checkType: 'AUDIT', checkedQty, defectiveQty, defects: defectiveQty ? [{ name: 'Oil spot', qty: defectiveQty }] : [], ...x });

test("AQL 2.5 decides a final audit by the defective pieces, as the factory's OQL sheet says", () => {
  for (const [sample, accept] of [[125, 7], [200, 10], [315, 14]]) { assert.equal(auditResult(audit(sample, accept)), 'PASS'); assert.equal(auditResult(audit(sample, accept + 1)), 'FAIL'); }
  assert.match(checkProblem(audit(200, 11, { result: 'PASS' }))!, /allows 10 defective in 200/);
  assert.equal(auditResult(audit(200, 0, { result: 'FAIL' })), 'FAIL'); // critical defect
  assert.match(checkProblem(audit(200, 0, { result: 'FAIL' }))!, /remarks/);
  assert.equal(checkProblem(audit(200, 0, { result: 'FAIL', remarks: 'Needle found' })), null);
  assert.match(checkProblem(audit(200, 0, { lotQty: 150 }))!, /more than the lot/);
});

test('a check must add up', () => {
  const line = (checkedQty: number, defectiveQty: number, qty: number) => checkProblem({ checkType: 'END_LINE', checkedQty, defectiveQty, defects: qty ? [{ name: 'Hole', qty }] : [] });
  assert.equal(line(100, 3, 5), null);
  assert.match(line(5, 6, 6)!, /more than checked/);
  assert.match(line(10, 3, 2)!, /at least one defect/);
  assert.match(line(10, 0, 2)!, /how many pieces/);
});

test('the newest audit that covers the colour gives its state', () => {
  const row = (color: string | null, result: string, d: string, x: object = {}) => ({ styleId: 's', color, result, checkDate: new Date(d), createdAt: new Date(d), ...x });
  const s = auditStates([row('Black', 'FAIL', '2026-01-02'), row(null, 'PASS', '2026-01-01'), row('Navy', 'FAIL', '2026-01-01T01:00'), row('Navy', 'PASS', '2026-01-03'), row('Red', 'FAIL', '2026-01-04', { releasedAt: new Date() })]);
  assert.deepEqual(['black', 'Navy', 'Red', 'White'].map((c) => stateFor(s, 's', c)), ['FAILED', 'PASSED', 'RELEASED', 'PASSED']);
  assert.equal(stateFor(s, 'other', 'Black'), 'NONE');
});
