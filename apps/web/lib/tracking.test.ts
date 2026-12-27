import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Cell, dueFor, stageCell, standing, stuckElsewhere, TrackRow, TrackTask } from './tracking';

const TASKS: TrackTask[] = [{ key: 'po', stage: 0, name: 'PO entry', owner: 'Merchandising' }, { key: 'cad', stage: 0, name: 'CAD consumption', owner: 'CAD' }, { key: 'knitting', stage: 1, name: 'Knitting', owner: 'Knitting' }, { key: 'dyeing', stage: 1, name: 'Dyeing', owner: 'Dyeing' }, { key: 'aop', stage: 2, name: 'AOP', owner: 'Dyeing' }];
const row = (cells: Cell[], hold = -1): TrackRow => ({ id: 'a', styleId: 'a', jobNo: '48001', buyer: 'ONLY', styleNo: 'S1', item: null, qty: 100, merchandiser: null, mine: true, shipDate: null, cells, hold });
const c = (s: Cell[0], date: string | null = null, late = 0): Cell => [s, date, late, null];

test('a stage is done when every task it needs is done', () => assert.equal(stageCell(row([c('done'), c('done'), c('plan'), c('plan'), c('na')]), TASKS, 0).state, 'done'));
test('a stage shows the late task the job is stuck on', () => {
  const r = row([c('done'), c('done'), c('late', '2026-12-20', 7), c('late', '2026-12-24', 3), c('na')], 2), s = stageCell(r, TASKS, 1);
  assert.deepEqual([s.state, s.task, s.late], ['late', 2, 7]);
  assert.deepEqual(standing(r, TASKS), { tone: 'late', who: 'Knitting', what: 'Knitting', late: 7 });
  assert.equal(stuckElsewhere(r, TASKS, 'Merchandising'), true); assert.equal(stuckElsewhere(r, TASKS, 'Knitting'), false);
});
test('an open task, a stage that is not reached, and a stage the job does not need', () => {
  const r = row([c('done'), c('run'), c('plan', '2027-01-05'), c('plan', '2027-01-20'), c('na')]);
  assert.deepEqual([stageCell(r, TASKS, 0).state, stageCell(r, TASKS, 0).task], ['run', 1]);
  assert.deepEqual([stageCell(r, TASKS, 1).state, stageCell(r, TASKS, 1).date], ['plan', '2027-01-20']);
  assert.equal(stageCell(r, TASKS, 2).state, 'na');
  assert.deepEqual(dueFor(r, TASKS, 'CAD'), [1]); assert.deepEqual(dueFor(r, TASKS, 'Dyeing'), []); assert.deepEqual(dueFor(r, TASKS, null), []);
  assert.equal(standing(r, TASKS).what, 'CAD consumption');
});
