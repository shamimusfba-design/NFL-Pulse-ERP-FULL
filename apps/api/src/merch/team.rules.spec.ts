import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leaderNames, loginOf, sameName, teamsFor, teamsOf } from './team.rules';

const users = [{ id: 'u1', name: 'Asha Rahman' }, { id: 'u2', name: 'Biplob' }, { id: 'u3', name: 'Chandan Das' }, { id: 'u4', name: 'Chandan Roy' }, { id: 'u5', name: 'Dipu' }];
const lines = [{ id: 'a', team: 'Team 1', leader: 'Asha, Biplob', name: 'Brand A' }, { id: 'b', team: 'Team 1', leader: 'Asha', name: 'Brand B' }, { id: 'c', team: 'Team 2', leader: 'Chandan', name: 'Brand C' }];
const people = (id: string) => ({ a: ['Dipu', 'Someone without login'], b: ['Biplob'], c: ['Chandan Das'] }[id] || []);

test('two names on a line are two leaders', () => { assert.deepEqual(leaderNames('Asha, Biplob'), ['Asha', 'Biplob']); assert.deepEqual(leaderNames('Asha & Biplob'), ['Asha', 'Biplob']); assert.deepEqual(leaderNames(''), []); });
test('a leader name fits a login by its words, not by a part of a word', () => { assert.ok(sameName('Asha', 'Asha Rahman')); assert.ok(sameName('asha rahman', 'Asha Rahman')); assert.ok(!sameName('Ash', 'Asha Rahman')); assert.ok(!sameName('Asha Roy', 'Asha Rahman')); assert.ok(!sameName('', 'Asha')); });
test('a name that fits two logins opens nothing', () => { assert.equal(loginOf('Asha', users), 'u1'); assert.equal(loginOf('Chandan', users), null); assert.equal(loginOf('Nobody', users), null); });
test('teams hold their sub-brands, leaders and merchandisers; a leader sees the led team only', () => {
  const t = teamsOf(lines, people, users);
  assert.deepEqual(t.map((x) => [x.team, x.lines, x.leaders.map((l) => l.userId), x.people.map((p) => p.name)]), [['Team 1', ['Brand A', 'Brand B'], ['u1', 'u2'], ['Asha Rahman', 'Dipu', 'Biplob']], ['Team 2', ['Brand C'], [null], ['Chandan Das']]]);
  assert.deepEqual(teamsFor(t, 'u2', false).map((x) => x.team), ['Team 1']); assert.deepEqual(teamsFor(t, 'u5', false), []); assert.deepEqual(teamsFor(t, 'u3', false), []); assert.equal(teamsFor(t, 'u5', true).length, 2);
  assert.deepEqual(teamsOf(lines, people, [...users, { id: 'u6', name: 'Dipu' }])[0].people.map((p) => p.name), ['Asha Rahman', 'Biplob']); // two logins named Dipu: neither
});
