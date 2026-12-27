import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choicesOf, DashJobKeys, filterOn, fits, narrows, readFilter, without } from './dash-filter';

const job = (o: Partial<DashJobKeys>): DashJobKeys => ({ buyer: 'B1', brand: 'B1 Kids', team: 'Team A', merchandiser: 'M1', factory: 'NFL', month: '2026-12', ...o });
const jobs = [job({}), job({ buyer: 'B2', month: '2027-01', factory: 'NCL' }), job({ merchandiser: 'M2', team: 'No team', month: null, factory: null }), job({ buyer: 'B2', merchandiser: 'No merchandiser', month: '2026-03' })];

test('the filter reads a month, the year or nothing, and refuses the rest', () => {
  assert.deepEqual(readFilter({}), { period: '', factory: '', buyer: '', brand: '', team: '', merchandiser: '' });
  assert.equal(readFilter({ period: '2026-12', factory: ' ncl ' })?.factory, 'NCL');
  assert.equal(readFilter({ period: 'year' })?.period, 'year');
  for (const period of ['2026-13', '2026', 'month', '2026-1']) assert.equal(readFilter({ period }), null);
  assert.equal(readFilter({ buyer: ['a', 'b'] })?.buyer, '');
});

test('every choice narrows the jobs, and the choices add up', () => {
  const count = (q: Parameters<typeof readFilter>[0]) => jobs.filter(fits(readFilter(q)!, '2026')).length;
  assert.equal(count({}), 4);
  assert.equal(count({ period: '2026-12' }), 1);
  assert.equal(count({ period: 'year' }), 2); // a job without a shipment month stands in no year
  assert.equal(count({ factory: 'NFL' }), 2); // a job without a line is in no factory
  assert.equal(count({ factory: 'none' }), 1); // those are the choice "No factory"
  assert.equal(count({ buyer: 'B2' }), 2);
  assert.equal(count({ buyer: 'B2', period: 'year' }), 1);
  assert.equal(count({ team: 'No team' }), 1);
  assert.equal(count({ merchandiser: 'M1', factory: 'NCL' }), 1);
  assert.equal(count({ merchandiser: 'Nobody' }), 0);
});

test('the lists offer what the jobs hold, the unnamed last', () => {
  const c = choicesOf(jobs);
  assert.deepEqual(c.months, ['2026-03', '2026-12', '2027-01']);
  assert.deepEqual(c.factories, ['NCL', 'NFL', 'NONE']);
  assert.deepEqual(c.buyers, ['B1', 'B2']);
  assert.deepEqual(c.teams, ['Team A', 'No team']);
  assert.deepEqual(c.merchandisers, ['M1', 'M2', 'No merchandiser']);
});

test('the factory alone does not count as narrowing', () => {
  assert.equal(narrows(readFilter({ factory: 'NFL' })!), false);
  assert.equal(filterOn(readFilter({ factory: 'NFL' })!), true);
  assert.equal(narrows(readFilter({ team: 'Team A' })!), true);
  assert.equal(filterOn(readFilter({})!), false);
});

test('a chart of one dimension keeps every choice but its own', () => {
  const f = readFilter({ buyer: 'B2', period: 'year', brand: 'B1 Kids' })!, count = (x: typeof f) => jobs.filter(fits(x, '2026')).length;
  assert.equal(count(f), 1); assert.equal(count(without(f, 'buyer')), 2); assert.equal(count(without(f, 'period')), 2); assert.equal(count(readFilter({ brand: 'Other' })!), 0);
  assert.deepEqual(without(f, 'buyer'), { ...f, buyer: '' }); assert.equal(f.buyer, 'B2');
});
