import test from 'node:test';
import assert from 'node:assert/strict';
import { closedDays } from '../planning.holidays';
import { firstPlace, floorFit, layout, machineMoves, placeJobs, rateLine } from './line.rules';

test('machines that stay are the ones in the same order', () => {
  const a = layout([{ key: 'O', people: 2 }, { key: 'S', people: 1 }, { key: 'F', people: 1 }]);
  assert.deepEqual(a, ['O', 'O', 'S', 'F']); assert.equal(machineMoves(a, a), 0);
  assert.equal(machineMoves(a, ['F', 'O', 'O', 'S']), 1); // only the flatlock walks to the front
  assert.equal(machineMoves([], a), 4);
});
test('a missing part is left out of the rating, not counted as zero', () => {
  const full = rateLine({ item: 1, itemText: 'Same item', moves: { moved: 0, all: 20 }, skill: { have: 20, need: 20 }, past: 1, spare: 9, floor: 1 });
  assert.equal(full.score, 100);
  const bare = rateLine({ item: 1, itemText: 'Same item', moves: null, skill: null, past: null, spare: 9, floor: 1 });
  assert.equal(bare.score, 100); assert.equal(bare.parts.find((p) => p.key === 'skill')!.text, 'No data');
  assert.ok(rateLine({ item: 1, itemText: '', moves: null, skill: null, past: null, spare: -3, floor: 1 }).score < 100);
  assert.deepEqual([floorFit('ONLY', 'NFL', 'Sewing-02'), floorFit('ONLY', 'NCL', 'Sewing 2'), floorFit('OVS', 'NFL', 'Sewing-01'), floorFit('New Look', 'NCL', 'Sewing 3')], [1, 0, 0.6, 1]);
});
test('the first place is a gap that is long enough, else the end of the line', () => {
  const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), busy = [{ styleId: 'a', start: '2027-01-04', finish: '2027-01-08' }, { styleId: 'b', start: '2027-01-15', finish: '2027-01-20' }];
  assert.equal(firstPlace(busy, '2027-01-02', (d) => d, (s) => plus(s, 3)).start, '2027-01-09');
  const end = firstPlace(busy, '2027-01-02', (d) => d, (s) => plus(s, 9)); assert.equal(end.start, '2027-01-21'); assert.equal(end.prev?.styleId, 'b');
});
test('jobs never share a table, and a job chosen by hand keeps its table', () => {
  const p = placeJobs([{ id: 'a', want: 0, rows: ['1', '2'], days: { 1: 2, 2: 2 } }, { id: 'b', want: 0, rows: ['1'], days: { 1: 1 } }, { id: 'c', want: 1, rows: ['1', '2'], days: { 1: 1, 2: 1 } }, { id: 'r', want: 5, running: true, rows: ['1', '2'], days: { 1: 1, 2: 1 } }]);
  const by = [...p.values()]; for (const x of by) for (const y of by) if (x !== y && x.row === y.row) assert.ok(x.end <= y.start || y.end <= x.start);
  assert.equal(p.get('b')!.row, '1');
});
test('a year without a saved list takes the holidays of the government', () => {
  const own = closedDays([{ date: '2027-01-02', name: 'Own', factor: 0 }]); assert.deepEqual(own.filter((h) => h.date.startsWith('2027')).map((h) => h.name), ['Own']); assert.ok(own.some((h) => h.date === '2026-12-16'));
  assert.equal(closedDays(null).filter((h) => h.name === 'Eid-ul-Azha').length, 6);
});
