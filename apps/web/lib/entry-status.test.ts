import assert from 'node:assert/strict';
import test from 'node:test';
import { behind, cutDesks, cutPeople, Desk, deskTone, NO_PICK, stateOf } from './entry-status';

const desk = (x: Partial<Desk>): Desk => ({ name: 'Cutting', section: 'Production', href: '/', daily: true, today: 0, week: 0, last: null, by: null, idleDays: null, days: [], ...x });
test('a daily department is behind after two days, another one after a week', () => {
  assert.equal(stateOf(desk({ today: 2, idleDays: 0 })), 'TODAY'); assert.equal(stateOf(desk({ idleDays: 2 })), 'OK'); assert.equal(stateOf(desk({ idleDays: 3 })), 'IDLE');
  assert.equal(stateOf(desk({ daily: false, idleDays: 7 })), 'OK'); assert.equal(stateOf(desk({ daily: false, idleDays: 8 })), 'IDLE');
  assert.equal(deskTone(desk({})), 'due'); assert.equal(deskTone(desk({ daily: false })), '');
});
test('the worst stands first and filters work', () => {
  const l = [desk({ name: 'A', idleDays: 5 }), desk({ name: 'B' }), desk({ name: 'C', today: 1, idleDays: 0, section: 'Orders' })];
  assert.deepEqual(behind(l).map((d) => d.name), ['B', 'A']); assert.deepEqual(cutDesks(l, { ...NO_PICK, section: 'Orders' }).map((d) => d.name), ['C']);
  assert.equal(cutPeople([{ id: '1', name: 'Rahim', desk: 'C', section: 'Orders', today: 1, week: 1, last: '' }], l, { ...NO_PICK, section: 'Production' }).length, 0);
});
