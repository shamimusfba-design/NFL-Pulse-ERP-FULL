import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerIdOf, byJob, cleanJob, Known, planJobs, setJob } from './job-plan';
import { newPo, newStyle, StyleForm } from './order-entry';

const st = (styleNo: string, x: Partial<StyleForm> = {}): StyleForm => ({ ...newStyle(), styleNo, buyerId: 'b1', pos: [{ ...newPo(), poNumber: `P-${styleNo}`, qty: '10', ccd: '2027-01-20' }], ...x });
const known = (base: string, nextLot: string, x: Partial<Known> = {}): Known => ({ base, nextLot, last: { jobNo: base, qty: 1, ccd: '' }, already: null, alike: [], ...x });
const plan = (s: StyleForm[], k: Record<string, Known | null> = {}, bases: { base: string; buyer: string; nextLot: string }[] = []) => { const p = planJobs(s, k, bases, 50006); return s.map((x) => p.get(x.key)!); };

test('every style gets a job number: new ones follow each other, a known style takes the next lot', () => {
  assert.deepEqual(plan([st('A'), st('B'), st('C')]).map((p) => p.jobNo), ['50006', '50007', '50008']);
  const s = [st('A'), st('B'), st('C')]; assert.deepEqual(plan(s, { [s[1].key]: known('47204', '80th') }).map((p) => p.jobNo), ['50006', '47204 80th', '50007']);
  assert.deepEqual(plan([st('BAD9001A'), st('BAD9001B'), st('BAD9002')]).map((p) => p.jobNo), ['50006', '50006', '50007'], 'two orders of one UTG style are one job');
});
test('a typed number stays and is not given to another style; the same number is one job', () => {
  const s = [st('A', { jobNo: '50007' }), st('B'), st('C'), st('D', { jobNo: '50007' })];
  assert.deepEqual(plan(s).map((p) => p.jobNo), ['50007', '50006', '50008', '50007']);
  assert.deepEqual(byJob(s, planJobs(s, {}, [], 50006)).map((g) => [g.jobNo, g.styles.map((x) => x.styleNo)]), [['50007', ['A', 'D']], ['50006', ['B']], ['50008', ['C']]]);
});
test('what is wrong with a number is said at the style', () => {
  const bases = [{ base: '47502', buyer: 'ONLY', nextLot: '3rd' }], bad = (jobNo: string, x: Partial<StyleForm> = {}) => plan([st('A', { jobNo, ...x })], {}, bases)[0].problem;
  assert.equal(bad('50009'), ''); assert.equal(bad('47502 3rd'), ''); assert.match(bad('47502'), /exists.*47502 3rd/); assert.match(bad('hello'), /job number/i); assert.match(bad('79722'), /far above/);
  assert.match(plan([st('A', { jobNo: '50009' }), st('B', { jobNo: '50009', buyerId: 'b2' })])[1].problem, /two buyers/); assert.match(plan([st('A', { buyerId: '' })])[0].problem, /buyer/);
  const s = st('A'); assert.match(plan([s], { [s.key]: known('47062', '9th', { already: '47062 6th' }) })[0].problem, /already job 47062 6th/);
});
test('the box takes "47204 80" and a number that exists', () => {
  const b = [{ base: '47204', buyer: 'ONLY', nextLot: '80th' }];
  assert.equal(cleanJob('47204 81', b), '47204 81st'); assert.equal(cleanJob('47204', b), '47204 80th'); assert.equal(cleanJob(' 50006 ', b), '50006'); assert.equal(cleanJob('ONL 47204 2ND', b), '47204 2nd'); assert.equal(cleanJob('x', b), 'x');
});
test('the buyer of the file is found under every spelling', () => {
  const l = [{ id: '1', name: 'Name It', code: 'Name It' }, { id: '2', name: 'Only & Sons', code: 'ONS' }, { id: '3', name: 'ONLY', code: 'ONLY' }];
  assert.deepEqual(['NAME IT', 'ONLY & SONS', 'ONLY', 'BESTSELLER', ''].map((x) => buyerIdOf(l, x)), ['1', '2', '3', '', '']);
});
test('the number that another style was suggested joins the two', () => {
  const l = [1, 2, 3].map((n) => ({ ...newStyle(), key: `k${n}`, buyerId: 'b', styleNo: `S${n}` })), plan = planJobs(l, {}, [], 50006), next = setJob(l, plan, 'k2', '50006');
  assert.deepEqual(byJob(next, planJobs(next, {}, [], 50006)).map((j) => [j.jobNo, j.styles.length]), [['50006', 2], ['50007', 1]]);
});
