import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutSamples, hitRate, NO_SAMPLE_FILTER, NONE, QuotaRow, quotaUse, SampleLine, sampleFiltered, summaryOf, TODO } from './sample-list';

const T = '2027-01-10', all = { ...NO_SAMPLE_FILTER, now: '' };
const row = (x: Partial<SampleLine> = {}) => ({ styleKey: 'A', styleNo: '100', buyer: 'ONLY', brand: 'Main', merchandiser: 'Rima', kind: 'SMS', group: 'SMS', status: 'Fabric due', qty: 5, colours: [{ color: 'Black', qty: 5 }], due: '2027-01-15', ended: false, delayed: false, labDip: null, trims: null, yarn: null, start: null, hit: 'OPEN', styleName: null, sheetNo: null, jobNo: null, ...x }) as SampleLine;

test('the filter: figures on top, words, materials, and a chart without its own choice', () => {
  const l = [row(), row({ styleKey: 'B', styleNo: '200', buyer: 'OVS', due: '2027-02-15', labDip: 'APPROVED' }), row({ styleKey: 'C', ended: true, due: '2027-01-01' }), row({ styleKey: 'D', delayed: true, due: '2027-01-02', labDip: 'NOT_STARTED' })], n = (f: object, w?: any) => cutSamples(l, { ...all, ...f }, T, w).length;
  assert.deepEqual([n({}), n({ now: 'open' }), n({ now: 'soon' }), n({ now: 'late' }), n({ now: 'done' }), n({ q: 'black' }), n({ q: '20' }), n({ buyer: 'OVS' }), n({ buyer: 'OVS' }, ['buyer'])], [4, 3, 1, 1, 1, 4, 1, 1, 4]);
  assert.deepEqual([n({ labDip: TODO }), n({ labDip: NONE }), n({ labDip: 'APPROVED' }), n({ start: NONE })], [3, 2, 1, 4]); assert.equal(sampleFiltered(NO_SAMPLE_FILTER), false); assert.equal(sampleFiltered(all), true);
});
test('hit rate counts a style once', () => {
  assert.deepEqual(hitRate([row({ hit: 'ORDERED' }), row({ hit: 'ORDERED' }), row({ styleKey: 'B' }), row({ styleKey: 'C', hit: 'DROPPED' }), row({ styleKey: 'D', hit: null })]), { made: 3, sent: 0, ordered: 1, dropped: 1, open: 1, pct: 33 }); assert.equal(hitRate([]).pct, null);
  const l = [row({ hit: 'ORDERED', sent: 5 }), row({ styleKey: 'B' }), row({ styleKey: 'C', group: 'PP', hit: 'ORDERED', sentAt: '2027-01-02' }), row({ styleKey: 'C', group: 'PP', hit: 'ORDERED' })], n = (g?: string) => { const x = hitRate(l, g); return [x.made, x.sent, x.ordered, x.pct]; };
  assert.deepEqual([n(), n('SMS'), n('PP')], [[3, 2, 2, 67], [2, 1, 1, 50], [1, 1, 1, 100]]);
});
const Q: QuotaRow[] = [
  { id: '1', name: 'Main', team: 'T', dev: null, sms: 5, other: 1, used: { '2027-01': { dev: 2, sms: 7, other: 1 } }, people: { '2027-01': [{ name: 'Rima', dev: 0, sms: 6, other: 1 }, { name: 'Sumi', dev: 2, sms: 1, other: 0 }] }, colls: { '2027-01': '5' } },
  { id: '2', name: 'Kids', team: 'T', dev: 3, sms: 10, other: null, used: { '2027-01': { dev: 1, sms: 4, other: 0 } }, people: { '2027-01': [{ name: 'Rima', dev: 1, sms: 4, other: 0 }] }, colls: {} },
], OF = new Map([['Main', 'ONLY'], ['Kids', 'ONLY']]);
test('summary: open, delayed and finished apart, the materials say what is known', () => {
  const l = [row({ labDip: 'APPROVED' }), row({ delayed: true, labDip: 'NOT_STARTED' }), row({ ended: true, hit: 'ORDERED', styleKey: 'B' }), row({ buyer: 'OVS', hit: null })], [a, b] = summaryOf(l, 'buyer', T, [], '2027-01', OF);
  assert.deepEqual([a.key, a.open, a.soon, a.late, a.done, a.pcs, a.hit.SMS.made, a.hit.SMS.ordered, a.hit.PP.made], ['ONLY', 2, 2, 1, 1, 10, 2, 1, 0]); assert.deepEqual(a.materials.labDip, { fine: 1, told: 2 }); assert.deepEqual(b.materials.trims, { fine: 0, told: 0 }); assert.deepEqual([b.key, b.hit.SMS.pct, b.quota.sms], ['OVS', null, null]);
});
test('quota: a buyer adds up its sub-brands and stays red for the one that is over, a merchandiser shows the own samples', () => {
  const l = [row(), row({ brand: 'Kids' })], q = (by: any, key: string, month = '2027-01') => summaryOf(l, by, T, Q, month, OF).find((x) => x.key === key)!.quota;
  const s = (c: any) => c && [c.used, c.quota, c.over];
  assert.deepEqual([s(q('buyer', 'ONLY').sms), s(q('buyer', 'ONLY').dev), s(q('brand', 'Main').sms), s(q('brand', 'Main').dev), s(q('merchandiser', 'Rima').sms), q('kind', 'SMS').sms], [[11, 15, 2], [3, 3, 0], [7, 5, 2], [2, null, 0], [10, null, 2], null]);
  assert.match(q('merchandiser', 'Rima').sms!.about, /Main: 7 of 5\nKids: 4 of 10/);
});
test('quota in words: used, left and who used it, over the quota first', () => {
  const l = quotaUse(Q, '2027-01').map((x) => [x.line, x.kind, x.used, x.quota, x.left, x.state, x.coll]);
  assert.deepEqual(l, [['Main', 'sms', 7, 5, -2, 'over', '5'], ['Main', 'other', 1, 1, 0, 'full', ''], ['Kids', 'sms', 4, 10, 6, 'open', ''], ['Kids', 'dev', 1, 3, 2, 'open', ''], ['Main', 'dev', 2, null, null, 'none', '']]);
  assert.deepEqual(quotaUse(Q, '2027-01')[0].people, [{ name: 'Rima', n: 6 }, { name: 'Sumi', n: 1 }]); assert.deepEqual(quotaUse(Q, '2026-12').map((x) => x.state), ['open', 'open', 'open', 'open']);
});
