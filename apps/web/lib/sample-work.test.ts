import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_TASKS } from '../../api/src/merch/sample-tracking.rules';
import type { SampleLine } from './sample-list';
import { dueDays, inDay, QUEUES, sumWork, workOf } from './sample-work';

const D = '2027-01-10', KEYS = SAMPLE_TASKS.map((t) => t.key);
const row = (cells: Record<string, string>, x: Partial<SampleLine> = {}) => ({ id: 'r', from: 'REPORT', status: 'Fabric due', group: 'SMS', kind: 'SMS', qty: 5, sewn: 0, colours: [], ended: false, due: '2027-01-20', tna: { Knitting: { s: '2027-01-02', e: '2027-01-08' }, Dyeing: { s: '2027-01-08', e: '2027-01-12' }, Cutting: { s: '2027-01-12', e: '2027-01-13' }, Sewing: { s: '2027-01-14', e: '2027-01-18' } }, tnaState: 'TO_APPROVE', track: {}, trims: null, sentAt: null, cells: KEYS.map((k) => [cells[k] || 'plan', null, 0, null]), ...x }) as unknown as SampleLine;
const at = (r: SampleLine) => Object.fromEntries(workOf([r], SAMPLE_TASKS, D).map((w) => [w.queue, `${w.state} ${w.step}${w.late ? ' late' : ''}`])), NONE = { print: 'na', emb: 'na' };

test('a step is to do when the steps before it are done; the others come', () => {
  assert.deepEqual(at(row(NONE)), { knit: 'todo knit late', dye: 'coming dye', fabric: 'coming fabric', trims: 'todo trims', cut: 'coming cut', sew: 'coming sewStart', finish: 'coming finish', sent: 'coming handover' });
  assert.equal(at(row({ ...NONE, knit: 'done', dye: 'done', fabric: 'done' }, { status: 'Need cut' })).cut, 'todo cut'); // the report says nothing of a pattern: it does not hold the cutting
  const cut = row({ ...NONE, knit: 'done', dye: 'done', fabric: 'done', pattern: 'done', cut: 'done' }, { status: 'Ready for sewing', track: { cut: '2027-01-09' } }); assert.deepEqual(at(cut), { cut: 'done cut', sew: 'todo sewStart', finish: 'coming finish', sent: 'coming handover' });
  assert.equal(at({ ...cut, trims: 'ORDERED' }).sew, 'coming sewStart'); assert.equal(at({ ...cut, from: 'ERP' }).sew, 'coming sewStart');
});
test('only SMS, PP and APP are knitted and dyed for; the others take fabric that is there', () => {
  const dev = (x: Partial<SampleLine>) => at(row(NONE, { group: 'DEV', kind: 'Development', ...x })); assert.deepEqual([dev({}).knit, dev({}).dye, dev({}).fabric, dev({}).trims], [undefined, undefined, 'todo fabric', undefined]);
  assert.equal(dev({ kind: 'APP', group: 'OTHER' as any }).knit, 'todo knit late'); assert.equal(dev({ tnaState: 'WITH_SECTIONS' }).knit, 'todo knit late');
});
test('two ticks: out and back, started and sewn', () => {
  const done = { knit: 'done', dye: 'done', fabric: 'done', pattern: 'done', cut: 'done', emb: 'na' };
  assert.equal(at(row({ ...done, print: 'run' }, { status: 'Print / Emb due' })).print, 'todo printOut'); assert.equal(at(row({ ...done, print: 'run' }, { status: 'Print / Emb out' })).print, 'todo printIn'); assert.equal(at(row({ ...done, print: 'run' }, { track: { printOut: '2027-01-09' } })).print, 'todo printIn'); assert.equal(at(row({ ...done, print: 'plan' })).sew, 'coming sewStart');
  assert.deepEqual([at(row({ ...done, print: 'run', emb: 'run' }, { status: 'Print / Emb out', track: { embOut: '2027-01-09' } }))].map((x) => [x.print, x.emb]), [['todo printOut', 'todo embIn']]);
  assert.equal(at(row({ ...done, print: 'na', sew: 'run' }, { status: 'Sewing running' })).sew, 'todo sewn');
});
test('what is not in the sample room is not its work; finished work stays seven days', () => {
  for (const status of ['To order', 'T&A pending', 'Returned by Planning', 'Cancelled']) assert.deepEqual(at(row({}, { status })), {});
  const all = Object.fromEntries(KEYS.map((k) => [k, 'done'])); assert.deepEqual(at(row(all, { status: 'Delivered', ended: true, sentAt: '2027-01-03', track: { finish: '2027-01-02' } })), { sent: 'done send' });
});
test('the figures of the sections and the days add up to the list', () => {
  const l = workOf([row(NONE), row({ ...NONE, knit: 'done' }), row(NONE, { tna: null, due: null })], SAMPLE_TASKS, D), sum = sumWork(l, D), of = (k: string) => sum.find((s) => s.key === k)!;
  assert.equal(sum.length, QUEUES.length); assert.deepEqual([of('knit').todo, of('knit').late, of('dye').todo, of('dye').coming, of('dye').week, of('sent').coming], [2, 1, 1, 2, 2, 3]);
  const dye = l.filter((w) => w.queue === 'dye'), days = dueDays(dye, D); assert.equal(days.reduce((n, d) => n + d.n, 0), 3); assert.ok(days.every((d) => dye.filter((w) => inDay(w, d.id, D)).length === d.n));
});
