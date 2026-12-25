import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER } from './quality';
import { taskPage } from './task-modules';
import { byUrgency, comingOf, cutTasks, deptTiles, nowOf, qtyText, Task, taskState, waited } from './tasks';

const today = '2026-12-24', task = (x: Partial<Task>): Task => ({ id: 'a', title: 'IE bulletin: 1 / 2', module: 'MERCH', role: 'IE', shared: true, ownerId: null, owner: null, status: 'PENDING', priority: 'NORMAL', blockedReason: null, jobNo: '48000', buyer: 'ONLY', styleNo: 'S', merchandiser: null, ccd: null, dueOn: null, createdAt: '2026-12-24T04:00:00Z', completedAt: null, by: null, closedBy: null, closeNote: null, mine: true, own: true, auto: true, ...x });
const rows = [task({ id: 'new' }), task({ id: 'soon', dueOn: '2026-12-25' }), task({ id: 'late', dueOn: '2026-12-23', role: 'CAD' }), task({ id: 'old', createdAt: '2026-12-10T04:00:00Z' }), task({ id: 'stop', status: 'BLOCKED', role: 'CAD' }), task({ id: 'done', status: 'COMPLETED', createdAt: '2026-12-20T00:00:00Z', completedAt: '2026-12-22T00:00:00Z' })];
const name = (r: string | null) => r || 'Own';
test('state follows the date, or the waiting time without one', () => { assert.deepEqual(rows.map((t) => taskState(t, today)), ['OPEN', 'SOON', 'LATE', 'LATE', 'BLOCKED', 'DONE']); assert.equal(taskState(task({ dueOn: today }), today), 'SOON'); });
test('the most urgent is first', () => assert.deepEqual([...rows].sort(byUrgency(today)).map((t) => t.id), ['stop', 'late', 'old', 'soon', 'new', 'done']));
test('departments and filters', () => { assert.deepEqual(deptTiles(rows, today, name).map((x) => [x.name, x.open, x.late, x.blocked, x.done, x.took]), [['CAD', 2, 1, 1, 0, null], ['IE', 3, 1, 0, 1, 2]]); assert.deepEqual(cutTasks(rows, { ...NO_FILTER, floor: 'CAD', line: 'LATE', q: 'only bulletin' }, today, name).map((t) => t.id), ['late']); });
test('work that the section before has not delivered is coming, not due', () => {
  const next = task({ id: 'next', flow: 'sewing', from: 'Input', dueOn: '2026-12-20', role: 'SEWING', own: false }), here = task({ id: 'here', flow: 'input', readyAt: '2026-12-24T03:00:00Z', createdAt: '2026-11-01T03:00:00Z', qty: 1200, unit: 'pcs', role: 'CUTTING' });
  assert.equal(taskState(next, today), 'COMING'); assert.equal(taskState(here, today), 'OPEN'); assert.equal(waited(here, today), 0, 'the days count from the arrival'); assert.equal(qtyText(here), '1,200 pcs');
  assert.deepEqual(nowOf([next, here]).map((t) => t.id), ['here']); assert.deepEqual(comingOf([next, here]).map((t) => t.id), ['next']); assert.deepEqual(comingOf([next, { ...next, id: 'own', own: true }]).map((t) => t.id), ['own']);
  assert.deepEqual(deptTiles([next, here], today, name).map((x) => x.name), ['CUTTING']);
});
test('a task opens the page of its work', () => { assert.equal(taskPage(rows[0]), '/modules/ie-bulletin?q=48000'); assert.equal(taskPage(task({ title: 'PP sample: 1', jobNo: '' })), '/order-workflow'); assert.equal(taskPage(task({ module: 'GENERAL' })), ''); assert.equal(taskPage(task({ title: 'T&A plan: 1 / 2' })), '/order-workflow?q=48000'); assert.equal(taskPage(task({ title: 'Approve T&A plan: 1', module: 'PLANNING' })), '/modules/planning-approvals?q=48000'); assert.equal(taskPage(task({ title: 'Input to sewing: 1', module: 'INPUT' })), '/modules/cutting?q=48000'); });
