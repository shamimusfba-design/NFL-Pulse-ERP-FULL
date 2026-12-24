import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceProblem, expiryState, readAttendance } from './hr.rules';
test('present and leave cannot pass the roll', () => { assert.equal(attendanceProblem({ onRoll: 100, present: 95, leave: 5 }), null); assert.match(attendanceProblem({ onRoll: 100, present: 96, leave: 5 })!, /101.*100/); });
test('expiry', () => { assert.deepEqual(expiryState('2026-12-23', '2026-12-24'), { daysLeft: -1, state: 'EXPIRED' }); assert.equal(expiryState('2026-12-24', '2026-12-24').state, 'SOON'); assert.equal(expiryState('2027-02-22', '2026-12-24').state, 'SOON'); assert.equal(expiryState('2027-02-23', '2026-12-24').state, 'VALID'); assert.equal(expiryState(null, '2026-12-24').state, 'NONE'); });
test('late and overtime must fit the people present', () => { assert.match(attendanceProblem({ onRoll: 10, present: 5, leave: 0, late: 6 })!, /late/); assert.match(attendanceProblem({ onRoll: 10, present: 2, leave: 0, otHours: 40 })!, /overtime/); assert.equal(attendanceProblem({ onRoll: 10, present: 5, leave: 0, late: 5, otHours: 10 }), null); });
test('the attendance sheet', () => {
  const rows = [['Northern Fashions Ltd'], ['Attendance', '', '23.12.2026'], ['SL', 'Department', 'Line', 'On Roll', 'Present', 'Present %', 'Leave', 'Absent', 'Late', 'OT Hour', 'New Join', 'Resign', 'Remarks'], [1, 'Sewing', 'A', 60, 55, 91.6, 2, 3, 4, 110, 1, 0, ''], ['', '', 'B', 58, 50, 86, 1, 7, 0, 100.5, 0, 2, 'Fever'], ['', 'Sub Total', '', 118, 105, '', 3, 10], [2, 'Cutting', '', '1,200', 1100, '', 20, 80, 3, '', '', '', ''], ['', 'Grand Total', '', 1318, 1205]];
  assert.deepEqual(readAttendance(rows), [{ department: 'Sewing', onRoll: 118, present: 105, leave: 3, late: 4, otHours: 210.5, joined: 1, quit: 2, remarks: 'Fever' }, { department: 'Cutting', onRoll: 1200, present: 1100, leave: 20, late: 3, otHours: 0, joined: 0, quit: 0, remarks: '' }]);
  assert.equal(readAttendance([['Section', 'Present', 'Absent', 'Leave'], ['Store', 9, 1, 2]])[0].onRoll, 12); assert.deepEqual(readAttendance([['a', 'b'], [1, 2]]), []);
});
