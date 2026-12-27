import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barsBy, cutSamples, hitRate, materialBars, NO_SAMPLE_FILTER, NONE, QuotaRow, quotaBars, SampleLine, sampleFiltered, TODO } from './sample-list';

const T = '2027-01-10', all = { ...NO_SAMPLE_FILTER, now: '' };
const row = (x: Partial<SampleLine> = {}) => ({ styleKey: 'A', styleNo: '100', buyer: 'ONLY', brand: 'Main', merchandiser: 'Rima', kind: 'SMS', group: 'SMS', status: 'Fabric due', qty: 5, colours: [{ color: 'Black', qty: 5 }], due: '2027-01-15', ended: false, delayed: false, labDip: null, trims: null, yarn: null, start: null, hit: 'OPEN', styleName: null, sheetNo: null, jobNo: null, ...x }) as SampleLine;

test('the filter: figures on top, words, materials, and a chart without its own choice', () => {
  const l = [row(), row({ styleKey: 'B', styleNo: '200', buyer: 'OVS', due: '2027-02-15', labDip: 'APPROVED' }), row({ styleKey: 'C', ended: true, due: '2027-01-01' }), row({ styleKey: 'D', delayed: true, due: '2027-01-02', labDip: 'NOT_STARTED' })], n = (f: object, w?: any) => cutSamples(l, { ...all, ...f }, T, w).length;
  assert.deepEqual([n({}), n({ now: 'open' }), n({ now: 'soon' }), n({ now: 'late' }), n({ now: 'done' }), n({ q: 'black' }), n({ q: '20' }), n({ buyer: 'OVS' }), n({ buyer: 'OVS' }, ['buyer'])], [4, 3, 1, 1, 1, 4, 1, 1, 4]);
  assert.deepEqual([n({ labDip: TODO }), n({ labDip: NONE }), n({ labDip: 'APPROVED' }), n({ start: NONE })], [3, 2, 1, 4]); assert.equal(sampleFiltered(NO_SAMPLE_FILTER), false); assert.equal(sampleFiltered(all), true);
});
test('hit rate counts a style once', () => {
  assert.deepEqual(hitRate([row({ hit: 'ORDERED' }), row({ hit: 'ORDERED' }), row({ styleKey: 'B' }), row({ styleKey: 'C', hit: 'DROPPED' }), row({ styleKey: 'D', hit: null })]), { made: 3, ordered: 1, dropped: 1, open: 1, pct: 33 }); assert.equal(hitRate([]).pct, null);
});
test('bars: delayed apart, no update is not called pending', () => {
  assert.deepEqual(barsBy([row(), row({ delayed: true })], (r) => r.buyer).map((x) => [x.parts, x.value, x.note]), [[[[1, 'blue'], [1, 'red']], '2 samples', '1 delayed']]);
  const lab = materialBars([row(), row({ labDip: 'APPROVED' }), row({ labDip: 'NOT_STARTED' }), row({ labDip: 'SUBMITTED' })])[0]; assert.deepEqual([lab.parts, lab.value, lab.sub, lab.note], [[[1, 'green'], [1, 'blue'], [1, 'amber'], [1, 'grey']], '1 of 4', '1 no update', '1 pending']);
});
test('quota: over, left and full, by sub-brand and by merchandiser', () => {
  const q: QuotaRow[] = [{ id: '1', name: 'Main', team: 'T', dev: null, sms: 5, other: 1, used: { '2027-01': { dev: 2, sms: 7, other: 1 } }, people: { '2027-01': [{ name: 'Rima', dev: 0, sms: 6, other: 1 }, { name: 'Sumi', dev: 2, sms: 1, other: 0 }] } }], keep = { brand: '', merchandiser: '' };
  assert.deepEqual(quotaBars(q, '2027-01', 'sms', 'brand', keep).map((x) => [x.value, x.note, x.parts]), [['7 of 5', '2 over', [[5, 'green'], [2, 'red']]]]); assert.equal(quotaBars(q, '2027-01', 'other', 'brand', keep)[0].note, 'Full'); assert.equal(quotaBars(q, '2027-01', 'dev', 'brand', keep)[0].sub, 'no quota');
  assert.deepEqual(quotaBars(q, '2027-01', 'sms', 'merchandiser', keep).map((x) => [x.name, x.value, x.sub, x.note]), [['Rima', '6 styles', '7 of 5', '2 over'], ['Sumi', '1 style', '7 of 5', '2 over']]); assert.equal(quotaBars(q, '2026-12', 'sms', 'brand', keep).length, 0);
});
