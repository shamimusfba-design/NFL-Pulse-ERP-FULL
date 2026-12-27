import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchNo } from '../dyeing/lots';
import { batchRows, dayRows, fabricUse, taRows, trimsNote } from './job-history.rules';

test('plan against what happened', () => {
  const plan = {
    yarnInhouseDate: '2026-11-01', knittingStart: '2026-11-02', knittingEnd: '2026-11-10T00:00:00.000Z', cuttingStart: '2026-12-01', cuttingEnd: '2026-12-05', sewingStartDate: '2026-12-06', sewingEnd: '2026-12-20', finishingEnd: '2026-12-30', printingEnd: '2026-12-04',
    applicableProcesses: { printing: false }, baselinePlan: { sewingEnd: '2026-12-15', cuttingEnd: '2026-12-05' }, activityTracking: { cutting: { actualFinish: '2026-12-07', delayReason: 'Fabric late' } }, outsideProcesses: { knitting: { outside: true, vendor: 'Mill A' } },
  };
  const rows = taRows(plan, { knitting: { done: true }, cutting: { start: '2026-12-02', finish: '2026-12-09', done: true }, sewing: { start: '2026-12-08', done: false }, exFactory: { start: '2026-12-22', done: false } }, '2026-12-25'), of = (k: string) => rows.find((r) => r.key === k)!;
  assert.deepEqual([of('knitting').done, of('knitting').late, of('knitting').outside], [true, 0, 'Mill A']);
  assert.deepEqual([of('cutting').actualEnd, of('cutting').late, of('cutting').reason, of('cutting').first], ['2026-12-07', 2, 'Fabric late', null]); // the typed date wins
  assert.deepEqual([of('sewing').done, of('sewing').late, of('sewing').first], [false, 5, '2026-12-15']);
  assert.equal(of('finishing').late, 0); assert.equal(of('printing'), undefined); assert.equal(of('exFactory').end, null); assert.equal(of('trims'), undefined);
});
test('early is a minus, nothing planned is an empty list', () => {
  assert.equal(taRows({ cuttingEnd: '2026-12-05' }, { cutting: { start: '2026-12-01', finish: '2026-12-03', done: true } }, '2026-12-25')[0].late, -2);
  assert.deepEqual(taRows(null, {}, '2026-12-25'), []);
});
test('days add up per process, and a reversed day disappears', () => {
  const rows = dayRows([{ date: '2026-12-02', process: 'SEW', qty: 100, reject: 2 }, { date: '2026-12-01', process: 'CUT', qty: 50, reject: 0 }, { date: '2026-12-02', process: 'SEW', qty: 20, reject: 0 }, { date: '2026-12-03', process: 'CUT', qty: 5, reject: 0 }, { date: '2026-12-03', process: 'CUT', qty: -5, reject: 0 }]);
  assert.deepEqual(rows, [{ date: '2026-12-01', reject: 0, CUT: 50 }, { date: '2026-12-02', reject: 2, SEW: 120 }]);
});
test('how much is finished: from the sections, 100 when done, empty where nobody counts', () => {
  const plan = { knittingStart: '2026-12-01', knittingEnd: '2026-12-10', dyeingFinishingEnd: '2026-12-20', sewingEnd: '2026-12-30', ppMeetingDate: '2026-12-22' }, rows = (knit: number) => taRows(plan, { sewing: { start: '2026-12-21', done: false } }, '2026-12-25', { sewing: 98, dyeing: 40 }, { knitting: { pct: knit, start: '2026-12-02', end: '2026-12-12' }, dyeing: { pct: null, start: '2026-12-11', end: '2026-12-18' } }), of = (r: ReturnType<typeof rows>, k: string) => r.find((x) => x.key === k)!;
  assert.deepEqual([of(rows(60), 'knitting').pct, of(rows(60), 'knitting').done, of(rows(60), 'knitting').actualEnd, of(rows(60), 'knitting').late], [60, false, null, 15]);
  assert.deepEqual([of(rows(98), 'knitting').pct, of(rows(98), 'knitting').actualEnd, of(rows(98), 'knitting').late], [100, '2026-12-12', 2]);
  assert.deepEqual([of(rows(60), 'dyeing').pct, of(rows(60), 'dyeing').actualStart, of(rows(60), 'dyeing').actualEnd], [40, '2026-12-11', null]);
  assert.deepEqual([of(rows(60), 'sewing').pct, of(rows(60), 'pp').pct], [98, null]);
});
test('trims: the store counts first, then the words of the report', () => {
  assert.deepEqual(trimsNote({ items: 9, inHouse: 6 }, 'ok'), { done: false, text: '6 of 9 items in' }); assert.deepEqual(trimsNote({ items: 9, inHouse: 9 }, 'poly due'), { done: true, text: null });
  assert.deepEqual(trimsNote(null, 'care label due.'), { done: false, text: 'Care label due' }); assert.deepEqual(trimsNote(null, 'ok'), { done: true, text: null }); assert.deepEqual(trimsNote(null, null), { done: false, text: null });
});
test('ordered and finished quantity stand with the step', () => {
  const r = taRows({ cuttingEnd: '2026-12-05', knittingEnd: '2026-12-01' }, {}, '2026-12-02', {}, { knitting: { pct: 50, start: null, end: null, qty: { need: 800, made: 400, unit: 'kg' } } }, { cutting: { need: 1000, made: 300, unit: 'pcs' } }, { cutting: 'x' });
  assert.deepEqual(r.map((x) => [x.key, x.qty?.need, x.qty?.made, x.note]), [['knitting', 800, 400, null], ['cutting', 1000, 300, 'x']]);
});
test('dyeing batches of a job: dyed ones, issued cards still to dye, and reprocess by shade check', () => {
  const line = (id: string, fabric: string, lots: { b: string; dyed: number; d: string }[]) => ({ id, colour: 'Red', fabric, factory: 'NFL', lots }), cards = [{ card: 'B1', m: 'M4', conf: true, parts: [{ i: 'a', kg: 200 }] }, { card: 'B2', m: 'M5', d: '2026-12-20', conf: true, parts: [{ i: 'a', kg: 100 }, { i: 'z', kg: 70 }] }, { card: 'B3', m: 'M6', parts: [{ i: 'a', kg: 50 }] }];
  const r = batchRows([line('a', 'Jersey', [{ b: 'B1', dyed: 200, d: '2026-12-10' }]), line('b', 'Rib', [{ b: 'B1', dyed: 20, d: '2026-12-11' }])], cards, [{ b: 'B1', res: 'NRFT', a: 'Topping', rs: 'Shade light' }, { b: 'B1', res: 'RFT' }], batchNo);
  assert.deepEqual(r.map((x) => [x.batch, x.machine, x.fabric, x.kg, x.dyed, x.date, x.checks, x.reprocess, x.reasons]), [['B1', 'M4', 'Jersey, Rib', 220, true, '2026-12-11', 2, 1, 'Topping: Shade light'], ['B2', 'M5', 'Jersey', 100, false, '2026-12-20', 0, 0, '']]);
});
test('fabric of the store and of the cutting tables meet by colour, however it is written', () => {
  assert.deepEqual(fabricUse([{ colour: 'NAVY  BLUE', received: 500, issued: 480, returned: 12.34 }, { colour: 'Grey', received: 0, issued: 0, returned: 0 }], [{ colour: 'Navy Blue', kg: 450, weighed: 2000, pcs: 2100 }]), [{ colour: 'Navy Blue', received: 500, issued: 480, returned: 12.3, used: 450, pcs: 2000, cut: 2100 }]);
});
