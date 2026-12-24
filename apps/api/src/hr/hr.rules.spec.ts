import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceProblem, expiryState } from './hr.rules';
test('present and leave cannot pass the roll', () => { assert.equal(attendanceProblem({ onRoll: 100, present: 95, leave: 5 }), null); assert.match(attendanceProblem({ onRoll: 100, present: 96, leave: 5 })!, /101.*100/); });
test('expiry', () => { assert.deepEqual(expiryState('2026-12-23', '2026-12-24'), { daysLeft: -1, state: 'EXPIRED' }); assert.equal(expiryState('2026-12-24', '2026-12-24').state, 'SOON'); assert.equal(expiryState('2027-02-22', '2026-12-24').state, 'SOON'); assert.equal(expiryState('2027-02-23', '2026-12-24').state, 'VALID'); assert.equal(expiryState(null, '2026-12-24').state, 'NONE'); });
