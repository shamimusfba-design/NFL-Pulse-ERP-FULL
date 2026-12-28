import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_TASKS } from '../../api/src/merch/sample-tracking.rules';
import type { SampleLine } from './sample-list';
import { workOf } from './sample-work';
import { colourLines, leftOf, pendingDays, qtyLines, slotOf } from './sample-qty';

const D = { today: '2027-01-10', tasks: SAMPLE_TASKS };
const row = (id: string, x: Partial<SampleLine> = {}, done: string[] = []) => ({ id, from: 'REPORT', sheetId: null, lines: [id], status: 'Fabric due', group: 'SMS', kind: 'SMS', styleNo: id, qty: 5, sewn: 0, ended: false, due: '2027-01-20', tnaState: 'TO_APPROVE', tna: { Knitting: { s: '2027-01-02', e: '2027-01-12' }, Dyeing: { s: '2027-01-08', e: '2027-01-14' } }, track: {}, cells: SAMPLE_TASKS.map((t) => (done.includes(t.key) ? ['done', D.today, 0, null] : t.key === 'print' || t.key === 'emb' ? ['na', null, 0, null] : ['plan', null, 0, null])), colours: [{ key: `${id}#NAVY`, color: 'Navy', qty: 5 }], ...x }) as unknown as SampleLine;
const col = (key: string, x = {}) => [{ key, color: 'Navy', qty: 5, ...x }];

test('one line per colour: the same colour twice counts its pieces, not its kg, twice', () => {
  const [l, ...rest] = colourLines([row('a', { colours: col('k', { knit: 4, knitKg: 10 }) }), row('b', { colours: col('k', { knit: 4, knitKg: 10 }) }), row('c', { ended: true })], D.tasks);
  assert.equal(rest.length, 0); assert.deepEqual([l.qty, l.knit, leftOf(l, 'KNIT'), leftOf(l, 'DYE'), leftOf(l, 'CUT')], [10, 4, 6, null, 10]); assert.equal(leftOf({ ...l, knit: 11 }, 'KNIT'), 0);
  assert.equal(leftOf(colourLines([row('a', {}, ['cut'])], D.tasks)[0], 'CUT'), 0); // ticked without pieces: nothing is left
});
test('special priority first, then PP, then delayed, then by day', () => {
  const late = { Knitting: { s: '2027-01-02', e: '2027-01-08' } }, l = qtyLines(D, [row('plain'), row('late', { tna: late }), row('pp', { group: 'PP' }), row('special', { colours: col('s', { priority: true }) })], 'knit');
  assert.deepEqual(l.map((x) => [x.row.id, x.late]), [['special', false], ['pp', false], ['late', true], ['plain', false]]);
});
test('dyeing keeps a colour until it is delivered; fabric that was there is not in it', () => {
  const st = (r: SampleLine) => qtyLines(D, [r], 'dye').map((x) => x.state);
  assert.deepEqual(st(row('a')), ['coming']); assert.deepEqual(st(row('a', {}, ['knit'])), ['todo']); assert.deepEqual(st(row('a', { track: { dye: '2027-01-09' } }, ['knit', 'dye'])), ['todo']); assert.deepEqual(st(row('a', { group: 'DEV', kind: 'Development' })), []);
});
test('knitted fabric stays with knitting until dyeing has it; slot and pending days as in the sheets of bulk', () => {
  const st = (x: object) => qtyLines(D, [row('a', { track: { knit: '2027-01-09' }, colours: col('a', x) }, ['knit'])], 'knit').map((l) => l.state); assert.deepEqual([st({ knit: 5 }), st({ knit: 5, grey: 5 })], [['todo'], ['done']]);
  assert.deepEqual(['2027-01-10', '2027-01-11', '2027-01-20', '2027-01-31', null].map(slotOf), ['1', '2', '2', '3', '']);
  const [l] = colourLines([row('a', { colours: col('a', { finishKg: 10, deliver: 8, dye: 10, dyedOn: '2027-01-07' }) })], D.tasks); assert.equal(pendingDays(l, D.today), 3); assert.equal(pendingDays({ ...l, deliver: 9 }, D.today), null);
});
test('the days a section wrote come before the T&A of the sample, also in Daily Work', () => {
  const r = row('a', { colours: col('a', { info: { knitEnd: '2027-01-09' } }) }), [l] = qtyLines(D, [r], 'knit'); assert.deepEqual([l.start, l.end, l.late], ['2027-01-02', '2027-01-09', true]); assert.equal(qtyLines(D, [row('a')], 'knit')[0].late, false);
  assert.equal(workOf([r], D.tasks, D.today).find((w) => w.queue === 'knit')!.due, '2027-01-09');
});
