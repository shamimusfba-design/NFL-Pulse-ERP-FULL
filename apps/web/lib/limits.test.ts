import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { absentTone } from './hr';
import { DEFAULTS, LIMIT, limitsProblem, setLimits } from './limits';

test('the server has the same limits', () => assert.equal(readFileSync(new URL('./limits.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../api/src/settings/limits.ts', import.meta.url), 'utf8')));
test('a changed limit changes the colours, an unknown one is left out', () => {
  assert.equal(absentTone(6), 'mid'); assert.equal(setLimits({ absentRed: 6, nonsense: 3 }), true); assert.equal(absentTone(6), 'due'); assert.equal('nonsense' in LIMIT, false);
  assert.equal(setLimits({ absentRed: 6 }), false); assert.equal(setLimits({}), true); assert.deepEqual(LIMIT, DEFAULTS);
});
test('wrong values are refused', () => { assert.equal(limitsProblem(DEFAULTS), null); assert.match(limitsProblem({ ...DEFAULTS, absentRed: 101 })!, /0 to 100/); assert.match(limitsProblem({ ...DEFAULTS, shipRed: 9 })!, /cannot be more/); assert.match(limitsProblem({ ...DEFAULTS, otHours: NaN })!, /Overtime/); });
