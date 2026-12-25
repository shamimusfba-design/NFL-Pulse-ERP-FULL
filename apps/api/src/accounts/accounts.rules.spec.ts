import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountProblem, lockoutProblem, passwordProblem } from './accounts.rules';

test('an account needs a name, an email and a known department', () => {
  const ok = { name: 'Rahim', email: 'rahim@nflbd.com', roles: ['CUTTING'] };
  assert.equal(accountProblem(ok, ['CUTTING']), null);
  assert.match(accountProblem({ ...ok, name: ' ' }, ['CUTTING'])!, /name/);
  assert.match(accountProblem({ ...ok, email: 'rahim' }, ['CUTTING'])!, /email/);
  assert.match(accountProblem({ ...ok, roles: [] }, ['CUTTING'])!, /department/);
  assert.match(accountProblem({ ...ok, roles: ['BOSS'] }, ['CUTTING'])!, /BOSS/);
});

test('administrators cannot lock everyone out', () => {
  assert.match(lockoutProblem({ self: true, wasAdmin: true, staysAdmin: false, otherAdmins: 3 })!, /your own/);
  assert.match(lockoutProblem({ self: false, wasAdmin: true, staysAdmin: false, otherAdmins: 0 })!, /last/);
  assert.equal(lockoutProblem({ self: false, wasAdmin: true, staysAdmin: false, otherAdmins: 1 }), null);
  assert.equal(lockoutProblem({ self: true, wasAdmin: true, staysAdmin: true, otherAdmins: 0 }), null);
});

test('weak passwords are refused', () => {
  assert.match(passwordProblem('short')!, /8/);
  assert.match(passwordProblem('ChangeMe123!')!, /easy/);
  assert.match(passwordProblem('aaaaaaaaaa')!, /easy/);
  assert.equal(passwordProblem('Needle-Thread-42'), null);
});
