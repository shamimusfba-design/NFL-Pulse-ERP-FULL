import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, hitOf, isDelayed, labDipOf, Line, newestOnly, samplesOf, startOf, statusOfSheet, styleKeyOf, trimsOf } from './sample-list.rules';

const line = (x: Partial<Line> = {}): Line => ({ id: Math.random().toString(36), month: '2027-01', category: 'SMS', buyer: 'ONLY', brand: null, merchandiser: 'A', styleNo: 'S1', types: ['SMS'], color: 'Black', coll: null, finish: null, qty: 10, receivedOn: '2026-12-01', dyeClose: null, sewStart: null, sewClose: null, dueOn: '2027-01-10', sewnQty: 0, sewnOn: null, deliveredQty: 0, deliveredOn: null, stage: 'Need cut', place: null, delayReason: null, note: null, track: null, ...x });

test('one sample per style, type and month, with its colours inside', () => {
  const l = samplesOf([line(), line({ color: 'White', qty: 5, stage: 'Fabric due', dueOn: '2027-01-12' }), line({ color: 'black', qty: 2 }), line({ types: ['Fit'], category: 'DEV' })]);
  assert.equal(l.length, 2); assert.equal(l[0].qty, 17); assert.deepEqual(l[0].colours.map((c) => [c.color, c.qty]), [['Black', 12], ['White', 5]]);
  assert.equal(l[0].status, 'Fabric due'); assert.equal(l[0].due, '2027-01-12'); // the slowest colour, the last date
});
test('a cancelled colour does not hold the sample back', () => {
  assert.equal(samplesOf([line({ stage: 'Cancelled' }), line({ color: 'White', stage: 'Sewing ok' })])[0].status, 'Sewing ok'); assert.equal(samplesOf([line({ stage: 'Cancelled' })])[0].status, 'Cancelled');
});
test('all pieces delivered is delivered, a step is done when every colour did it', () => {
  assert.equal(samplesOf([line({ stage: 'Sewing ok', deliveredQty: 10 })])[0].status, 'Delivered'); assert.equal(samplesOf([line({ stage: 'Approved', deliveredQty: 10 })])[0].status, 'Approved');
  assert.deepEqual(samplesOf([line({ track: { cut: '2027-01-02' } }), line({ color: 'White', track: { cut: '2027-01-04', fabric: '2027-01-01' } })])[0].track, { cut: '2027-01-04' });
});
test('for the sample room the colours at different steps stand apart; print days ask only the colours that have a print', () => {
  const l = [line({ finish: 'Print', stage: 'Need cut' }), line({ color: 'White', finish: 'Solid', stage: 'Fabric due' }), line({ color: 'Red', finish: 'Print', stage: 'Need cut' })];
  assert.deepEqual(samplesOf(l, true).map((s) => [s.status, s.qty, s.lines.length, s.key.split('#').length]), [['Need cut', 20, 2, 4], ['Fabric due', 10, 1, 4]]);
  const out = samplesOf([line({ finish: 'Print', track: { cut: '2027-01-02', printOut: '2027-01-03', printTo: 'NCL' } }), line({ color: 'White', finish: 'Solid', track: { cut: '2027-01-02' } })])[0]; assert.deepEqual(out.track, { cut: '2027-01-02', printOut: '2027-01-03', printTo: 'NCL' });
});
test('an open sample carried to the next month counts once', () => {
  const l = samplesOf([line({ month: '2026-12' }), line(), line({ styleNo: 'S2', month: '2026-12', stage: 'Approved' }), line({ styleNo: 'S2' })]);
  assert.deepEqual(newestOnly(l).map((s) => `${s.styleNo} ${s.month}`).sort(), ['S1 2027-01', 'S2 2026-12', 'S2 2027-01']);
});
test('the words of a sample ordered in the ERP', () => {
  const s = { status: 'APPROVED', sentAt: null, result: null, makeStage: null, sampleType: 'SMS' };
  assert.deepEqual([null, { ...s, status: 'TNA_PENDING' }, { ...s, status: 'RETURNED' }, s, { ...s, makeStage: 'Sewing ok' }, { ...s, sentAt: 1 }, { ...s, sentAt: 1, result: 'APPROVED' }, { ...s, result: 'REVISE' }].map(statusOfSheet), ['To order', 'T&A pending', 'Returned by Planning', 'Fabric due', 'Sewing ok', 'Comments due', 'Approved', 'Revised']);
});
test('delayed is past the date and still with the factory', () => {
  const at = (status: string, due: string | null = '2027-01-01') => isDelayed({ status, due }, '2027-01-02'); assert.deepEqual([at('Need cut'), at('Comments due'), at('Approved'), at('Need cut', null), at('Need cut', '2027-01-02')], [true, false, false, false, false]);
});
test('the same style of the same buyer, however it is written', () => { assert.equal(styleKeyOf('ONLY', ' ab  1 '), styleKeyOf('Only', 'AB 1')); assert.notEqual(styleKeyOf('ONLY', '1'), styleKeyOf('Only & Sons', '1')); });
test('sample groups, how a style began, and the hit rate', () => {
  assert.deepEqual([['SMS', 'Photo'], ['PP', 'Photo'], ['Development'], ['Fit']].map(groupOf), ['SMS', 'PP', 'DEV', 'OTHER']);
  assert.deepEqual([startOf('OFFER', ['Development']), startOf(null, ['Offer']), startOf(null, ['Proto', 'SMS']), startOf(null, ['SMS'])], ['OFFER', 'OFFER', 'DEVELOPMENT', null]);
  assert.deepEqual([hitOf({ jobs: 1, decision: 'DROP' }), hitOf({ jobs: 0, decision: 'ORDER' }), hitOf({ jobs: 0, decision: 'DROP' }), hitOf({ jobs: 0, decision: null })], ['ORDERED', 'ORDERED', 'DROPPED', 'OPEN']);
});
test('lab dip and trims of a PP sample follow the papers of the job', () => {
  const l = (...s: string[]) => labDipOf(s.map((status) => ({ status }))); assert.deepEqual([l(), l('APPROVED', 'NOT_NEEDED'), l('APPROVED', 'REJECTED'), l('APPROVED', 'NOT_STARTED'), l('NOT_STARTED')], [null, 'APPROVED', 'REJECTED', 'SUBMITTED', 'NOT_STARTED']);
  assert.deepEqual([trimsOf(null), trimsOf({ ordered: 'NOT_STARTED', inHouse: '' }), trimsOf({ ordered: 'ALL', inHouse: 'NONE' }), trimsOf({ ordered: 'ALL', inHouse: 'PARTLY_RECEIVED' }), trimsOf({ ordered: 'ALL', inHouse: 'ALL_RECEIVED' })], [null, 'NOT_STARTED', 'ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE']);
});
