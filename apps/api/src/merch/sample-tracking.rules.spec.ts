import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRounds, SAMPLE_TASKS, sampleCells, sampleHold, SampleFacts } from './sample-tracking.rules';
import { current, orderBlocked, sampleStage } from './sample.rules';

const TODAY = '2026-12-27', at = (k: string) => SAMPLE_TASKS.findIndex((t) => t.key === k);
type S = NonNullable<SampleFacts['sheet']>;
const sheet = (x: Partial<S> = {}): S => ({ kind: 'SMS', status: 'TNA_PENDING', qty: 10, created: '2026-12-20', requiredDate: '2027-01-10', plannedDelivery: null, tna: null, track: null, yarnReq: 'NOT_STARTED', trims: 'NOT_STARTED', sewnQty: 0, sewnOn: null, makeStage: null, sentAt: null, resultAt: null, result: null, ...x });
const state = (f: SampleFacts, k: string) => sampleCells(f, TODAY)[at(k)][0];
const TNA = { Knitting: { s: '2026-12-21', e: '2026-12-23' }, Dyeing: { s: '2026-12-24', e: '2026-12-26' }, Cutting: { s: '2026-12-28', e: '2026-12-28' }, Sewing: { s: '2026-12-29', e: '2026-12-30' } };

test('a sample that is due and not ordered has only its order sheet open', () => {
  const c = sampleCells({ sheet: null }, TODAY);
  assert.equal(c[at('order')][0], 'run'); assert.ok(c.every((x, i) => i === at('order') || x[0] === 'plan')); assert.equal(sampleHold(c), -1);
});
test('an ordered SMS sample waits for the T&A, the yarn requisition and the trims order', () => {
  const f = { sheet: sheet() };
  assert.deepEqual(['order', 'tna', 'yarn', 'trimsOrder', 'knit', 'sent'].map((k) => state(f, k)), ['done', 'run', 'run', 'run', 'plan', 'plan']);
});
test('a proto sample buys no yarn and no trims of its own', () => {
  const f = { sheet: sheet({ kind: 'Proto' }) };
  assert.equal(state(f, 'yarn'), 'na'); assert.equal(state(f, 'trimsOrder'), 'na'); assert.equal(state({ sheet: sheet({ kind: 'Proto', trims: 'ORDERED' }) }, 'trimsOrder'), 'done');
});
test('the days of the T&A make a step late, and the sample is stuck on the first late step', () => {
  const c = sampleCells({ sheet: sheet({ status: 'APPROVED', tna: TNA, yarnReq: 'SENT_TO_PURCHASE', track: { knit: '2026-12-23' } }) }, TODAY);
  assert.equal(c[at('knit')][0], 'done'); assert.deepEqual(c[at('dye')].slice(0, 3), ['late', '2026-12-26', 1]); assert.equal(c[at('fabric')][0], 'late'); assert.equal(SAMPLE_TASKS[sampleHold(c)].key, 'dye'); assert.equal(c[at('cut')][0], 'plan');
});
test('a later step speaks for the steps before it; a T&A without knitting needs none', () => {
  const f = { sheet: sheet({ status: 'APPROVED', tna: { Cutting: TNA.Cutting, Sewing: TNA.Sewing }, trims: 'IN_HOUSE', track: { cut: '2026-12-26' } }) };
  assert.deepEqual(['knit', 'dye', 'fabric', 'pattern', 'cut', 'print', 'emb', 'sew'].map((k) => state(f, k)), ['na', 'na', 'done', 'done', 'done', 'na', 'na', 'run']);
  const cut = sampleCells({ sheet: sheet({ status: 'APPROVED', tna: TNA, track: { cut: '2026-12-26' } }) }, TODAY); assert.deepEqual([cut[at('knit')].slice(0, 2), cut[at('cut')].slice(0, 2)], [['done', null], ['done', '2026-12-26']]); // the planned day is not the day it was done
});
test('print out and back, sewing by pieces, sending and the answer', () => {
  const made = sheet({ status: 'APPROVED', tna: { ...TNA, Print: { s: '2026-12-28', e: '2026-12-29' } }, yarnReq: 'SENT_TO_PURCHASE', trims: 'IN_HOUSE', track: { knit: '2026-12-22', dye: '2026-12-24', fabric: '2026-12-24', pattern: '2026-12-22', cut: '2026-12-25', printOut: '2026-12-26' } });
  assert.equal(state({ sheet: made }, 'print'), 'run'); assert.equal(state({ sheet: made }, 'sew'), 'plan');
  const sewing = sheet({ ...made, track: { ...made.track, printIn: '2026-12-26', sewStart: '2026-12-26' }, sewnQty: 4 }), c = sampleCells({ sheet: sewing }, TODAY);
  assert.deepEqual([c[at('print')][0], c[at('sew')][0], c[at('sew')][3]], ['done', 'run', 40]);
  const sent = sheet({ ...sewing, sewnQty: 10, sentAt: '2026-12-27' });
  assert.deepEqual(['sew', 'finish', 'sent', 'comments'].map((k) => state({ sheet: sent }, k)), ['done', 'done', 'done', 'run']);
  assert.equal(state({ sheet: sheet({ ...sent, result: 'REVISE', resultAt: '2026-12-27' }) }, 'comments'), 'done');
});
test('print and embroidery as the monthly report writes them', () => {
  const s = (finish: string | null, x: Partial<S> = {}) => ({ sheet: sheet({ status: 'APPROVED', tna: TNA, finish, ...x }) }), two = (f: SampleFacts) => ['print', 'emb'].map((k) => state(f, k)), out = { reached: { done: ['cut'], begun: ['print', 'emb'] } };
  assert.deepEqual([two(s('Solid')), two(s('Print')), two(s('Emb.')), two(s('Print+Emb.'))], [['na', 'na'], ['plan', 'na'], ['na', 'plan'], ['plan', 'plan']]);
  assert.deepEqual([two(s('Emb.', out)), two(s('Print', out)), two(s(null, out))], [['na', 'run'], ['run', 'na'], ['run', 'run']]);
  const f = s('Print', { ...out, track: { embOut: '2026-12-23' } }); assert.equal(state(f, 'emb'), 'run'); assert.deepEqual(two(s('Print', { track: { printIn: '2026-12-24' } })), ['done', 'na']);
});
test('a sample not sent by its delivery day is late', () => {
  const c = sampleCells({ sheet: sheet({ status: 'APPROVED', plannedDelivery: '2026-12-24' }) }, TODAY);
  assert.deepEqual(c[at('sent')].slice(0, 3), ['late', '2026-12-24', 3]);
});
test('a returned order sheet is open at the merchandiser again', () => { assert.equal(state({ sheet: sheet({ status: 'RETURNED' }) }, 'order'), 'run'); assert.equal(state({ sheet: sheet({ status: 'RETURNED' }) }, 'tna'), 'plan'); });

test('Bestseller styles are sampled before the order, every other buyer gets the fit sample after it', () => {
  assert.deepEqual(defaultRounds('ONLY'), ['Proto', 'SMS']); assert.deepEqual(defaultRounds('NAMEIT'), ['Proto', 'SMS']); assert.deepEqual(defaultRounds('OVS'), ['Fit']);
});
test('the fit sample comes after the PO and before the PP sample; a style can do without either', () => {
  const dev = (x: object) => ({ rounds: ['Fit'], designDoneAt: null, decision: 'ORDER', styleId: 's1', ppDone: false, sheets: [], ...x });
  const fit = (result: string | null) => ({ sampleType: 'Fit', round: 1, status: 'APPROVED', sentAt: '2026-12-20', result });
  assert.equal(sampleStage(dev({})), 'FIT_SAMPLE'); assert.equal(current(dev({})).kind, 'Fit');
  assert.equal(orderBlocked(dev({}), 'Fit'), null); assert.match(orderBlocked(dev({}), 'PP')!, /not due/); assert.match(orderBlocked(dev({ styleId: null, decision: null, designDoneAt: '2026-12-01' }), 'Fit')!, /after the PO/);
  assert.equal(sampleStage(dev({ sheets: [fit('REVISE')] })), 'FIT_SAMPLE'); assert.equal(sampleStage(dev({ sheets: [fit('APPROVED')] })), 'PP_SAMPLE');
  assert.equal(sampleStage(dev({ sheets: [fit('APPROVED')], ppDone: true })), 'APPROVED'); // only the fit sample: the PP sample is waived on the job
  assert.equal(sampleStage(dev({ rounds: [] })), 'PP_SAMPLE'); // only the PP sample
  assert.equal(sampleStage(dev({ ppDone: true })), 'FIT_SAMPLE');
});
