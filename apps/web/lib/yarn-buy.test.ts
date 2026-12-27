import assert from 'node:assert/strict';
import test from 'node:test';
import { NO_FILTER } from './quality';
import { cutYarn, KnitRow, YarnCount, YarnData } from './yarn';
import { buyIn, buyJobs, buyLines, buyRows, buyWhen } from './yarn-buy';

const line = (p: Partial<KnitRow>) => ({ id: 'a', jobNo: 'ONL 1', buyer: 'ONLY', styleNo: 'S', merchandiser: 'Rina', ccd: '2027-02-10', colour: 'Black', stage: 'ACTIVE', start: null, taClose: '2027-01-10', countCode: '30/1', yarnNeedKg: 100, ...p }) as KnitRow;
const count = (code: string, p: Partial<YarnCount>) => ({ code, composition: 'Cotton', shade: '', moq: 0, phys: 0, holdKg: 0, reserved: 0, free: 0, pipe: 0, overduePipe: 0, need: 0, jobShort: 0, baseShort: 0, ask: 0, status: 'OK', ...p }) as YarnCount;
/** 30/1: three jobs need 300, 120 in stock, so 180 short; the supply chain orders 60 by requisitions and 50 for the minimum. */
const data = () => ({ today: '2026-12-27', counts: [count('30/1', { need: 300, phys: 120, reserved: 120, jobShort: 180, baseShort: 50, ask: 60, moq: 50, status: 'PIPELINE_LOW' }), count('20D', { phys: 40, free: 40 })], lines: [line({ id: 'c', jobNo: 'OVS 3', buyer: 'OVS', taClose: '2027-02-01' }), line({ id: 'b', jobNo: 'ONL 2', taClose: '2026-12-20' }), line({}), line({ id: 'n', jobNo: 'NMT 9', countCode: null, yarnNeedKg: 70 })], lots: [], pipe: [], reqs: [], moves: [], outside: [] }) as unknown as YarnData;

test('stock goes to the first programs, the kg to buy fall on the last and add up to what the server says', () => {
  const l = buyLines(data()).filter((x) => x.countCode);
  assert.deepEqual(l.map((x) => [x.jobNo, x.cover, x.buy]), [['ONL 2', 100, 0], ['ONL 1', 20, 80], ['OVS 3', 0, 100]]);
});
test('a count says how much, by when and for which jobs; a program without a count is its own row', () => {
  const d = data(), rows = buyRows(d, cutYarn(d, NO_FILTER), NO_FILTER), [r] = rows;
  assert.deepEqual([r.code, r.buy, r.forJobs, r.forMinimum, r.due, r.jobs, r.status], ['30/1', 110, 180, 50, '2027-01-10', ['ONL 1', 'OVS 3'], 'BUY']);
  assert.deepEqual(rows.slice(1).map((x) => [x.code, x.need, x.buy, x.status]), [['No count written', 70, 0, 'NO_COUNT'], ['20D', 0, 0, 'ENOUGH']]);
  assert.deepEqual(buyWhen(rows, d.today).map((w) => [w.name, w.kg, w.jobs]), [['Jan-27', 80, 1], ['Feb-27', 100, 1]]);
});
test('every order is listed, also when its yarn is there', () => {
  const d = data(); d.lines[2].reqNos = ['YR-1']; const jobs = buyJobs(buyRows(d, cutYarn(d, NO_FILTER), NO_FILTER));
  assert.deepEqual(jobs.map((j) => [j.jobNo, j.code, j.need, j.cover, j.buy, j.reqNos?.length || 0]), [['ONL 2', '30/1', 100, 100, 0, 0], ['ONL 1', '30/1', 100, 20, 80, 1], ['NMT 9', '', 70, 0, 0, 0], ['OVS 3', '30/1', 100, 0, 100, 0]]);
});
test('a requisition that waits for the order shows on a count that is not short', () => {
  const d = data(); d.counts[1].ask = 500; const r = buyRows(d, cutYarn(d, NO_FILTER), NO_FILTER).find((x) => x.code === '20D')!; assert.deepEqual([r.status, r.buy, r.forJobs], ['ORDER', 500, 0]);
});
test('a buyer takes only the kg of its own jobs and no minimum stock', () => {
  const d = data(), f = { ...NO_FILTER, buyer: 'OVS' }, [r] = buyRows(d, cutYarn(d, f), f);
  assert.deepEqual([r.forJobs, r.forMinimum, r.jobs], [100, 0, ['OVS 3']]);
});
test('the first program without yarn is past its date: late', () => {
  const d = data(); d.counts[0].jobShort = 250; const [r] = buyRows(d, cutYarn(d, NO_FILTER), NO_FILTER);
  assert.equal(r.status, 'LATE'); assert.equal(buyWhen([r], d.today)[0].name, 'Date passed');
});
test('one part of the chart takes only its own jobs and adds up to it', () => {
  const d = data(), rows = buyRows(d, cutYarn(d, NO_FILTER), NO_FILTER), at = (w: string) => buyIn(rows, w, d.today).map((r) => [r.code, r.forJobs, r.forMinimum, r.jobs.join(), r.due]);
  assert.deepEqual(at('2027-02'), [['30/1', 100, 0, 'OVS 3', '2027-02-01']]); assert.deepEqual(at('2027-05'), []); assert.equal(buyIn(rows, '', d.today), rows);
});
