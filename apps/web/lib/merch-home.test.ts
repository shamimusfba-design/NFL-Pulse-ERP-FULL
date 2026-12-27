import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MerchRow } from './merch';
import { byPerson, byStage, dueLines, fitsWork, woLines, monthLines, NO_WORK_FILTER, stageNow, stuckBy, withBuyer } from './merch-home';
import { Cell, TrackRow, TrackTask } from './tracking';

const STAGES = ['Order', 'Material'], TASKS: TrackTask[] = [{ key: 'po', stage: 0, name: 'PO entry', owner: 'Merchandising' }, { key: 'labOk', stage: 0, name: 'Lab dip approval', owner: 'Buyer' }, { key: 'knitting', stage: 1, name: 'Knitting', owner: 'Knitting' }];
const c = (s: Cell[0], late = 0): Cell => [s, null, late, null];
const row = (cells: Cell[], hold = -1, qty = 100): TrackRow => ({ id: String(Math.random()), styleId: 'a', jobNo: '1', buyer: 'ONLY', styleNo: 'S', item: null, qty, merchandiser: null, mine: true, shipDate: null, cells, hold });
const job = (x: Partial<MerchRow>): MerchRow => ({ styleId: 'a', jobNo: '1', buyer: 'ONLY', styleNo: 'S', item: null, itemDescription: null, qty: 1000, orderQty: 1000, now: [], made: {}, merchandiser: null, mine: true, colors: 0, sized: 0, pos: [], shipped: 0, enteredOn: null, stage: '', labDip: '', checklist: '', trims: null, trimsStore: null, shipDate: null, fob: null, orderValue: null, printEmbType: null, packingList: null, ...x });

test('a job is in its first unfinished stage; late jobs are counted there', () => {
  const rows = [row([c('done'), c('run'), c('plan')]), row([c('done'), c('done'), c('late', 9)], 2, 300), row([c('done'), c('done'), c('late', 4)], 2), row([c('done'), c('done'), c('done')])];
  assert.equal(stageNow(rows[0], TASKS, STAGES), 0); assert.equal(stageNow(rows[3], TASKS, STAGES), -1);
  assert.deepEqual(byStage(rows, TASKS, STAGES), [{ stage: 'Order', jobs: 1, qty: 100, late: 0 }, { stage: 'Material', jobs: 2, qty: 400, late: 2 }]);
  assert.deepEqual(stuckBy(rows, TASKS), [{ owner: 'Knitting', jobs: 2, qty: 400, worst: 9 }]);
  assert.equal(withBuyer(rows[0], TASKS), true); assert.equal(withBuyer(rows[1], TASKS), false);
});

test('orders by the month they were confirmed, shipments by the month they are due', () => {
  const l = monthLines([job({ orderDate: '2026-11-20', shipDate: '2027-02-10', orderValue: 3000 }), job({ orderDate: '2026-11-02', shipDate: '2026-12-30', shipped: 400 }), job({ orderDate: '2025-12-30', shipDate: '2026-01-15', shipped: 1000 })], '2026-12-27');
  assert.deepEqual(l.map((x) => x.id), ['2026-01', '2026-11', '2026-12', '2027-02']);
  assert.deepEqual([l[1].inJobs, l[1].inQty, l[1].inValue], [2, 2000, 3000]);
  assert.deepEqual([l[2].dueQty, l[2].shipped, l[2].left], [1000, 400, 600]); assert.deepEqual([l[0].shipped, l[0].left], [1000, 0]); assert.equal(l[3].dueValue, 3000);
});

test('a click on a card filters the jobs; the chart of that kind is added up without its own choice', () => {
  const a = row([c('run'), c('plan'), c('plan')]), b = { ...row([c('done'), c('done'), c('late', 4)], 2, 300), merchandiser: 'Rahim' }, rows = [a, b];
  assert.deepEqual(dueLines(rows, TASKS, 'Merchandising'), [{ key: 'po', name: 'PO entry', jobs: 1, qty: 100, late: 0 }]);
  assert.deepEqual(dueLines(rows, TASKS, 'Merchandising', ['knitting']).map((l) => [l.key, l.jobs, l.late]), [['po', 1, 0], ['knitting', 1, 1]]);
  const f = { ...NO_WORK_FILTER, due: 'po' };
  assert.deepEqual(rows.filter((r) => fitsWork(r, TASKS, STAGES, f)), [a]);
  assert.equal(rows.filter((r) => fitsWork(r, TASKS, STAGES, f, 'due')).length, 2);
  assert.deepEqual(rows.filter((r) => fitsWork(r, TASKS, STAGES, { ...NO_WORK_FILTER, section: 'Knitting', stage: 'Material', merchandiser: 'Rahim' })), [b]);
  assert.equal(rows.filter((r) => fitsWork(r, TASKS, STAGES, { ...f, section: 'Knitting' })).length, 0);
  assert.deepEqual(byPerson(rows).map((l) => [l.name, l.jobs, l.late]), [['Rahim', 1, 1], ['No merchandiser', 1, 0]]);
});

test('work orders to make and teams filter like the other choices', () => {
  const a = { ...row([c('done'), c('done'), c('late', 3)]), woDue: ['PRINTING'], team: 'Team 1' }, b = row([c('run'), c('plan'), c('plan')]), tasks = [...TASKS, { key: 'printing', stage: 1, name: 'Printing', owner: 'Print / Emb' }];
  a.cells.push(c('late', 2)); b.cells.push(c('na'));
  assert.deepEqual(woLines([a, b], tasks), [{ key: 'wo:PRINTING', name: 'Printing work order', jobs: 1, qty: 100, late: 1 }]);
  assert.deepEqual([a, b].filter((r) => fitsWork(r, tasks, STAGES, { ...NO_WORK_FILTER, due: 'wo:PRINTING' })), [a]);
  assert.deepEqual([a, b].filter((r) => fitsWork(r, tasks, STAGES, { ...NO_WORK_FILTER, team: 'No team' })), [b]);
  assert.deepEqual(byPerson([a, b], (r) => r.team || 'No team').map((l) => l.name), ['Team 1', 'No team']);
});
