import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coloursOf, completionOf, completionRows, paperLines, resultOf, slackOf, scaleOf, taState, TaRow, totalDays, wordOf } from './tna-view';

const row = (key: string, start: string | null, end: string | null, more: Partial<TaRow> = {}): TaRow => ({ key, label: key, start, end, first: null, actualStart: null, actualEnd: null, done: false, pct: null, late: 0, reason: null, outside: null, ...more });
const T = '2026-12-26';

test('the lines of the paper, in its order, with days, slack and total', () => {
  const rows = [row('dyeing', '2026-12-01', '2026-12-10'), row('testCutting', null, '2026-12-14'), row('cutting', '2026-12-16', '2026-12-17'), row('exFactory', null, '2027-01-10')], l = paperLines(rows), of = (k: string) => l.find((x) => x.key === k)!;
  assert.equal(l.length, 19); // 18 of the paper and the size set the ERP planned
  assert.deepEqual([of('dyeing').days, of('slack').days, of('cutting').days, of('printing').days, of('exFactory').days], [10, 5, 2, null, null]);
  assert.equal(l.findIndex((x) => x.key === 'testCutting') + 1, l.findIndex((x) => x.key === 'pp'));
  assert.equal(totalDays(rows), 41); assert.equal(totalDays([]), null);
});
test('the colour follows the work', () => {
  assert.equal(taState(row('sewing', '2026-12-01', '2026-12-20', { done: true, pct: 100 }), T), 'done');
  assert.equal(taState(row('sewing', '2026-12-01', '2026-12-25', { pct: 90 }), T), 'late');
  assert.equal(taState(row('sewing', '2026-12-20', '2026-12-29', { actualStart: '2026-12-20', pct: 80 }), T), 'run');
  assert.equal(taState(row('sewing', '2026-12-20', '2026-12-29', { actualStart: '2026-12-20', pct: 40 }), T), 'behind');
  assert.equal(taState(row('sewing', '2026-12-20', '2027-01-29'), T), 'behind'); // should have started
  assert.equal(taState(row('sewing', '2026-12-26', '2027-01-29'), T), 'plan');
  assert.equal(taState(row('pp', null, '2026-12-30'), T), 'behind'); assert.equal(taState(row('pp', null, '2027-01-30'), T), 'plan');
});
test('the graph holds every day, and today only while the job is open', () => {
  const s = scaleOf([row('cutting', '2026-12-01', '2026-12-05', { actualStart: '2026-11-29' })], T)!;
  assert.equal(s.from, '2026-11-27'); assert.ok(s.today! > 90 && s.today! < 100); assert.equal(s.months.length, 2); assert.ok(Math.abs(s.months.reduce((a, m) => a + m.width, 0) - 100) < 0.01);
  assert.equal(scaleOf([row('cutting', '2026-12-01', '2026-12-05', { done: true })], T)!.today, null); assert.equal(scaleOf([row('pp', null, null)], T), null);
});
test('the status speaks in the words of the factory', () => {
  assert.equal(wordOf(row('file', null, T)), 'File Due'); assert.equal(wordOf(row('file', null, T, { note: 'Po Sheet Due' })), 'Po Sheet Due'); assert.equal(wordOf(row('trims', null, T, { note: 'Care label due' })), 'Care label due');
  assert.equal(wordOf(row('trims', null, T, { done: true, note: 'Care label due' })), 'Trims In House'); assert.equal(wordOf(row('cutting', null, T, { pct: 4 })), 'Cut Run'); assert.equal(wordOf(row('exFactory', null, T, { done: true })), 'Shipped');
});
test('the completion chart: the real count of pieces, and no section is missing', () => {
  const q = (made: number) => ({ need: 1000, made, unit: 'pcs' as const });
  assert.deepEqual([completionOf(row('cutting', null, T, { done: true, pct: 100, qty: q(978) })), completionOf(row('cutting', null, T, { done: true, pct: 100, qty: q(1040) })), completionOf(row('cutting', null, T, { done: true, pct: 100, qty: q(0) })), completionOf(row('pp', null, T)), completionOf(row('sewing', null, T, { pct: 40, qty: q(400) }))], [97, 100, 100, null, 40]);
  // Cut and sewn, never planned: packing and shipment are still to come
  const rows = completionRows([row('cutting', null, null, { actualStart: '2026-08-17', done: true, pct: 100 }), row('sewing', null, null, { actualStart: '2026-08-28', done: true, pct: 100 })], { CUT: 1000, SEW: 1000 }, 1000, '2026-09-01T00:00:00.000Z', T);
  assert.deepEqual(rows.map((r) => [r.key, r.pct, r.end, taState(r, T)]), [['cutting', 100, null, 'done'], ['sewing', 100, null, 'done'], ['finishing', 0, null, 'plan'], ['exFactory', 0, '2026-09-01', 'late']]);
  assert.equal(rows[3].late, 116);
  // The T&A's own ship day stays, and a missing section comes to its place
  const own = completionRows([row('sewing', T, T), row('final', null, T), row('exFactory', null, '2027-01-10')], {}, 1000, '2027-01-12', T);
  assert.deepEqual(own.map((r) => r.key), ['cutting', 'sewing', 'finishing', 'final', 'exFactory']); assert.equal(own[4].end, '2027-01-10');
});
test('how a step stands against its T&A', () => {
  const say = (r: TaRow) => resultOf(r, T).text;
  assert.equal(say(row('cutting', '2026-12-09', '2026-12-14', { done: true, actualEnd: '2026-12-17', late: 3 })), '3 days late'); assert.equal(say(row('pp', null, '2026-12-08', { done: true, actualEnd: '2026-12-07', late: -1 })), '1 day early');
  assert.equal(say(row('pp', null, '2026-12-08', { done: true, actualEnd: '2026-12-08' })), 'On time'); assert.equal(say(row('trims', null, '2026-12-08', { done: true })), 'Done'); // the real day is not known
  assert.equal(say(row('sewing', '2026-12-12', '2026-12-25', { pct: 40, late: 1 })), '1 day late'); assert.equal(say(row('sewing', '2027-01-12', '2027-01-25')), 'Planned');
});
test('the present status of a step, colour by colour', () => {
  const job = { production: [{ color: 'Red', orderQty: 1000, CUT: 990, INPUT: 500, SEW: 400 }, { color: 'Blue', orderQty: 500, CUT: 0 }], knitting: [{ color: 'Red', required: 100, knitted: 40 }, { color: 'red ', required: 100, knitted: 60 }], dyeing: [{ color: 'Red', required: 100, dyed: 50, delivered: 0, test: 'Fail', labdip: 'Approved' }] };
  const cut = coloursOf(row('cutting', null, null), job)!; assert.deepEqual(cut.rows.map((r) => [r.color, r.cells, r.left, r.pct, r.word]), [['Red', [990], 10, 99, 'Cut Ok'], ['Blue', [0], 500, 0, 'Need Cut']]);
  const sew = coloursOf(row('sewing', null, null), job)!; assert.deepEqual([sew.heads, sew.rows[0].cells, sew.rows[0].left, sew.rows[0].word], [['Input', 'Sewn'], [500, 400], 600, 'Sewing Running']);
  const knit = coloursOf(row('knitting', null, null), job)!; assert.deepEqual([knit.unit, knit.rows.length, knit.rows[0].pct], ['kg', 1, 50]);
  assert.deepEqual(coloursOf(row('dyeing', null, null), job)!.rows.map((r) => [r.word, r.more]), [['Dyeing Run', ['Lab test fail']]]); assert.equal(coloursOf(row('pp', null, null), job), null);
});
test('slack time: the free days until the next dated line, and from the last fabric step to cutting', () => {
  const r = (key: string, start: string, end = start) => ({ key, start, end });
  assert.deepEqual(slackOf([r('knitting', '2027-01-04', '2027-01-09'), r('dyeing', '2027-01-12', '2027-01-20'), r('aop', '', ''), r('pp', '2027-01-28'), r('cutting', '2027-01-30', '2027-02-02'), r('sewing', '2027-02-01', '2027-02-08')]), { knitting: 2, dyeing: 7, pp: 1, cutting: 0, sewing: null, slack: 9 });
});
