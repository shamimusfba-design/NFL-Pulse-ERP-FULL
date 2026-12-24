import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditResult, auditStates, checkProblem, stateFor } from './quality.rules';

const audit = (checkedQty: number, defectiveQty: number, x: object = {}) => ({ checkType: 'AUDIT', checkedQty, defectiveQty, defects: defectiveQty ? [{ name: 'Oil spot', qty: defectiveQty }] : [], ...x });

test('the OQL decides an audit, and the limit itself still passes', () => {
  assert.equal(auditResult(audit(200, 9), 4.5), 'PASS'); // exactly 4.5%
  assert.equal(auditResult(audit(2200, 100), 4.5), 'FAIL'); // 4.545%: shown as 4.5% but above the limit
  assert.match(checkProblem(audit(200, 10, { result: 'PASS' }), 4.5)!, /above 4.5%/);
  assert.equal(auditResult(audit(200, 0, { result: 'FAIL' }), 4.5), 'FAIL'); // critical defect
  assert.match(checkProblem(audit(200, 0, { result: 'FAIL' }), 4.5)!, /remarks/);
  assert.equal(checkProblem(audit(200, 0, { result: 'FAIL', remarks: 'Needle found' }), 4.5), null);
  assert.match(checkProblem(audit(200, 0, { lotQty: 150 }), 4.5)!, /more than the lot/);
});

test('a check must add up', () => {
  const line = (checkedQty: number, defectiveQty: number, qty: number) => checkProblem({ checkType: 'END_LINE', checkedQty, defectiveQty, defects: qty ? [{ name: 'Hole', qty }] : [] }, 4.5);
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
