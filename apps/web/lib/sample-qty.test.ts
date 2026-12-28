import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_TASKS } from '../../api/src/merch/sample-tracking.rules';
import type { SampleLine } from './sample-list';
import { workOf } from './sample-work';
import { colourLines, cutLeft, cutLines, tnaOf } from './sample-qty';

const D = { today: '2027-01-10', tasks: SAMPLE_TASKS };
const row = (id: string, x: Partial<SampleLine> = {}, done: string[] = ['fabric', 'trims']) => ({ id, from: 'REPORT', sheetId: null, lines: [id], status: 'Need cut', group: 'SMS', kind: 'SMS', styleNo: id, qty: 5, sewn: 0, ended: false, due: '2027-01-20', tnaState: 'TO_APPROVE', tna: { Knitting: { s: '2027-01-02', e: '2027-01-12' }, Cutting: { s: '2027-01-08', e: '2027-01-14' } }, track: {}, cells: SAMPLE_TASKS.map((t) => (done.includes(t.key) ? ['done', D.today, 0, null] : t.key === 'print' || t.key === 'emb' ? ['na', null, 0, null] : ['plan', null, 0, null])), colours: [{ key: `${id}#NAVY`, color: 'Navy', qty: 5 }], ...x }) as unknown as SampleLine;
const col = (key: string, x = {}) => [{ key, color: 'Navy', qty: 5, ...x }];

test('one line per colour: the same colour twice counts its pieces, not what was cut, twice', () => {
  const [l, ...rest] = colourLines([row('a', { colours: col('k', { cut: 4 }) }), row('b', { colours: col('k', { cut: 4 }) }), row('c', { ended: true })], D.tasks); assert.equal(rest.length, 0); assert.deepEqual([l.qty, l.cut, cutLeft(l), cutLeft({ ...l, cut: 12 })], [10, 4, 6, 0]);
  assert.equal(cutLeft(colourLines([row('a', {}, ['cut'])], D.tasks)[0]), 0); // ticked without pieces: nothing is left
});
test('special priority first, then PP, then delayed, then by day', () => {
  const l = cutLines(D, [row('plain'), row('late', { tna: { Cutting: { s: '2027-01-02', e: '2027-01-08' } } }), row('pp', { group: 'PP' }), row('special', { colours: col('s', { priority: true }) })]);
  assert.deepEqual(l.map((x) => [x.row.id, x.late, x.state]), [['special', false, 'todo'], ['pp', false, 'todo'], ['late', true, 'todo'], ['plain', false, 'todo']]);
});
test('the days knitting wrote come before the T&A of the sample, also in Daily Work', () => {
  const r = row('a', { status: 'Fabric due', colours: col('a', { cloth: { knitStart: null, knitEnd: '2027-01-09' } }) }, []); assert.deepEqual(tnaOf(colourLines([r], D.tasks)[0], 'knit'), { start: '2027-01-02', end: '2027-01-09' }); assert.equal(workOf([r], D.tasks, D.today).find((w) => w.queue === 'knit')!.due, '2027-01-09');
});
