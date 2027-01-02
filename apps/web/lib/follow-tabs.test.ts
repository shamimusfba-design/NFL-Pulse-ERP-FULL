import assert from 'node:assert/strict';
import test from 'node:test';
import { beforeCutting, behindRows, cellsOf, messagesOf, runningJobs, secondLine, timeTaken, TrackData } from './follow-tabs';
import type { DashRow } from './plan-dash';
import { daysBetween } from './planning';

const T = '2026-12-30', job = (o: Partial<DashRow> = {}) => ({ id: 'a', jobNo: '1', buyer: 'B', styleNo: 'S', item: 'Tee', factory: 'NFL', floor: 'F1', ccd: '2027-01-30', orderQty: 1000, shipped: false, slip: 0, cut: 0, sewn: 0, packed: 0, ship: 0, steps: [], trims: null, lineName: null, fabricPct: null, start: null, finish: null, forecast: null, merchandiser: 'Mr X', orderedOn: null, trimsNow: 'NONE', run: null, target: null, ...o }) as DashRow;
const track = (cells: Record<string, any>): TrackData => ({ today: T, tasks: Object.keys(cells).map((key) => ({ key, stage: 0, name: key, owner: key === 'final' ? 'Quality' : 'Merchandising' })), rows: [{ id: 'a', styleId: 'a', cells: Object.values(cells) } as any] });

test('before cutting: ready only with sample, file, trims and fabric, and not after the meeting', () => {
  const ok = { pps: ['done', null, 0, null], ppsOk: ['done', null, 0, null], file: ['done', null, 0, null], trims: ['done', null, 0, null], pp: ['plan', null, 0, null] };
  const one = (c: object, o: Partial<DashRow> = {}) => beforeCutting([job({ fabricPct: 98, ...o })], cellsOf(track({ ...ok, ...c })), T)[0];
  assert.equal(one({}).ready, true); assert.equal(one({ ppsOk: ['run', null, 0, null] }).ready, false); assert.equal(one({ ppsOk: ['run', null, 0, null] }).ppSample, 'SENT'); assert.equal(one({}, { fabricPct: 50 }).ready, false); assert.equal(one({ pp: ['done', T, 0, null] }).ready, false);
  assert.equal(beforeCutting([job({ cut: 100 }), job({ ccd: '2026-12-01' })], cellsOf(null), T).length, 0);
});
test('a running job: average of its real days, target and what each day needs', () => {
  const r = runningJobs([job({ sewn: 400, target: 100, run: { first: '2026-12-26', last: '2026-12-29', days: 4, made: 320 }, steps: [{ key: 'sewing', start: '2026-12-26', end: '2027-01-02' }] as any })], T, (a, b) => daysBetween(a, b) + 1)[0];
  assert.deepEqual([r.onLine, r.left, r.average, r.achieved, r.need, r.second], [5, 600, 80, 80, 150, null]);
  const old = runningJobs([job({ sewn: 400, slip: 5, run: { first: '2026-10-01', last: '2026-10-20', days: 0, made: 0 } })], T, () => 1)[0]; assert.deepEqual([old.stopped, old.average, old.second], [true, null, null]);
});
test('second line: same factory, a gap of three days, the same item first', () => {
  const on = (lineName: string, start: string, finish: string, o: Partial<DashRow> = {}) => job({ lineName, start, finish, ...o }), me = on('A', '2026-12-20', '2027-01-20');
  assert.deepEqual(secondLine(me, [me, on('B', '2026-12-20', '2027-01-04', { item: 'Polo' }), on('C', '2026-12-20', '2027-01-06'), on('C', '2027-01-12', '2027-01-20'), on('D', '2026-12-20', '2026-12-31', { factory: 'NCL' })], T), { line: 'C', floor: 'F1', from: '2027-01-07' });
  assert.equal(secondLine(me, [me, on('B', '2026-12-20', '2027-02-04')], T), null);
});
test('time taken counts only steps with a real last day', () => {
  const l = timeTaken([job({ steps: [{ key: 'cutting', start: '2026-12-01', end: '2026-12-04', on: '2026-12-07' }, { key: 'sewing', start: '2026-12-05', end: '2026-12-09', on: null }] as any })], (j) => j.buyer)[0];
  assert.deepEqual(l.steps, { cutting: { n: 1, taken: 7, given: 4, late: 1 } });
});
test('messages: passed days and one to three days ahead, to the right person', () => {
  const m = messagesOf([job()], track({ file: ['late', '2026-12-28', 2, null], pps: ['plan', '2027-01-02', 0, null], pp: ['plan', '2027-01-10', 0, null], final: ['plan', '2026-12-31', 0, null], lab: ['done', '2026-12-28', 0, null] }), T, (j) => j.jobNo, (d) => d);
  assert.deepEqual(m.map((x) => [x.to, x.why, x.text]), [['Mr X', 'LATE', '1: File handover is 2 days late (2026-12-28).'], ['Mr X', 'SOON', '1: PP sample is due on 2027-01-02.'], ['Quality', 'SOON', '1: Final inspection is due on 2026-12-31.']]);
});

test('all jobs: the first late step and its days, on time without one, past ship dates and shipped jobs last', () => {
  const late = [{ key: 'knitting', end: '2026-12-20', done: false, days: 10 }, { key: 'dyeing', end: '2026-12-25', done: false, days: 5 }], rows = behindRows([job({ id: 'past', ccd: '2026-12-01', steps: late } as never), job({ id: 'late', steps: late } as never), job({ id: 'gone', shipped: true, steps: late } as never), job({ id: 'fine' })], T);
  assert.deepEqual(rows.map((r) => r.id), ['late', 'fine', 'past', 'gone']); assert.equal(rows.find((r) => r.id === 'gone')!.at, ''); assert.equal(rows[0].behind, 10); assert.deepEqual(rows[0].also, ['dyeing']);
});
