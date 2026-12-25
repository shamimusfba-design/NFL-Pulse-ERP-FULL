import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IeData, Slice } from './ie';
import { NO_FILTER } from './quality';
import { build, cut, hourRows, hourText, isDry, lineTiles, missingHours, rejectPct, report, SewData, SewJob, SewLine, typedEntries, withPlan } from './sewing';

const T = '2026-12-24';
const job = (o: Partial<SewJob> = {}): SewJob => ({ styleId: 'a', jobNo: '100', buyer: 'Only', styleNo: 'S1', item: null, merchandiser: 'Rana', ccd: '2026-12-30', orderQty: 5000, floor: 'NFL · F1', lineId: 'NFL|A1', lineName: 'A1', start: '2026-12-20', finish: '2026-12-28', dailyTarget: 800, rate: null, forecast: null, behind: 0, state: 'RUNNING', started: null, input: 1000, sewn: 0, wip: 0, ready: 0, ...o });
const line = (o: Partial<SewLine> = {}): SewLine => ({ key: 'NFL|A1', line: 'A1', floor: 'NFL · F1', lineId: 'l1', ids: ['l1', 'l1b'], jobs: [{ styleId: 'a', wip: 300, input: T, colors: [{ color: 'Black', wip: 300 }] }], target: 800, targetFrom: 'PLAN', ...o });
const sew = (o: Partial<SewData> = {}): SewData => ({ today: T, from: T, to: T, canSew: true, canInput: true, dhuLimit: 4, closed: [], lines: [line()], jobs: [job()], flow: [], checks: [], ...o });
const slice = (o: Partial<Slice> = {}): Slice => ({ key: 'NFL|A1', line: 'A1', floor: 'NFL · F1', date: T, styleId: 'a', jobText: null, output: 200, hours: { 1: 100, 2: 100 }, smv: null, earned: null, available: null, overtime: 0, target: 0, due: 0, hasTarget: false, people: null, source: 'LIVE', ...o });
const ie = (days: Slice[], o: Partial<IeData> = {}): IeData => ({ today: T, from: T, to: T, setting: { countHelpers: true, countFinishing: true, normalHours: 8, shortBelow: 200, shortFactor: 2, stopTypes: [] }, rules: [], jobs: {}, suggest: [], lastMis: null, lines: [], days, people: [], plans: [], stops: [], changes: [], ...o });

test('the line plan is the target only where IE released none; today counts the hours that are entered', () => {
  const [r] = withPlan(sew(), ie([slice()])).rows; assert.deepEqual([r.target, r.due, r.jobNo], [800, 200, '100']);
  const [own] = withPlan(sew(), ie([slice({ hasTarget: true, target: 960, due: 240 })])).rows; assert.deepEqual([own.target, own.due], [960, 240]);
  const past = '2026-12-23', [p] = withPlan(sew({ from: past, to: past }), ie([slice({ date: past })])).rows; assert.equal(p.due, 800);
});
test('two plans that meet on a day are one day of work, shared by output without losing a piece', () => {
  const two = sew({ jobs: [job({ finish: T }), job({ styleId: 'b', jobNo: '101', start: T, dailyTarget: 700 })] }), { rows } = withPlan(two, ie([slice({ output: 200 }), slice({ styleId: 'b', output: 100, hours: { 3: 100 } })]));
  assert.equal(rows.reduce((a, r) => a + r.target, 0), 800); assert.equal(rows.reduce((a, r) => a + r.due, 0), 300);
});
test('a planned line without output: a target today, nothing on a day that has passed or on a holiday', () => {
  assert.deepEqual(withPlan(sew(), ie([])).rows.map((r) => [r.target, r.due]), [[800, 0]]);
  assert.equal(withPlan(sew({ from: '2026-12-23', to: '2026-12-23' }), ie([])).rows.length, 0);
  assert.equal(withPlan(sew({ closed: [T] }), ie([])).rows.length, 0);
  assert.equal(withPlan(sew({ today: '2026-12-27', from: '2026-12-27', to: '2026-12-27' }), ie([])).rows.length, 0); // Sunday
});
test('hours not entered: gaps, lines with pieces and no output, not the overtime of others', () => {
  const rows = build(sew(), ie([slice({ hours: { 1: 9, 3: 9 } }), slice({ key: 'NFL|B1', line: 'B1', hours: { 1: 5, 2: 5, 3: 5, 4: 5, 9: 5 } }), slice({ key: 'NFL|C1', hours: {}, output: 500 })])).rows, wait = [{ key: 'NFL|D1', wip: 10 }, { key: 'NFL|E1', wip: 0 }] as never;
  assert.deepEqual([...missingHours(rows, wait, 8)], [['NFL|A1', [2, 4, 5, 6, 7, 8]], ['NFL|B1', [5, 6, 7, 8]], ['NFL|D1', [1, 2, 3, 4, 5, 6, 7, 8]]]);
  assert.equal(missingHours([], wait, 8).size, 0); assert.equal(hourText([1, 2, 3, 6, 8, 9]), '1-3, 6, 8-9');
});
test('tiles: input in hand, and a filter keeps the lines of its jobs only', () => {
  const d = sew({ lines: [line(), line({ key: 'NFL|A2', line: 'A2', lineId: 'l2', ids: ['l2'], jobs: [{ styleId: 'b', wip: 900, input: T, colors: [{ color: 'Red', wip: 900 }] }] })], jobs: [job(), job({ styleId: 'b', jobNo: '101', buyer: 'Name It', lineId: 'NFL|A2', lineName: 'A2' })] }), b = build(d, ie([slice()]));
  const all = lineTiles(d, b, new Map()); assert.deepEqual(all.map((t) => [t.line, t.wip, t.days, t.hand, isDry(t)]), [['A1', 300, 0.3, 'due', true], ['A2', 900, 1.1, 'done', false]]);
  assert.deepEqual(lineTiles(d, cut(b, { ...NO_FILTER, buyer: 'Name It' }), new Map()).map((t) => t.line), ['A2']);
});
test('a job is found on the line that has its pieces, not on the planned one', () => {
  const b = build(sew({ jobs: [job({ lineId: 'NFL|R', lineName: 'R', floor: 'NFL · F9' })] }), ie([])); assert.deepEqual([b.jobs[0].lineName, b.jobs[0].floor], ['A1', 'NFL · F1']);
  assert.equal(cut(b, { ...NO_FILTER, line: 'NFL|A1' }).jobs.length, 1); assert.equal(cut(b, { ...NO_FILTER, line: 'NFL|R' }).jobs.length, 0);
});
test('report adds up first and divides once', () => {
  const f = [{ date: T, process: 'SEW' as const, key: 'NFL|A1', styleId: 'a', color: 'Black', qty: 190, reject: 10 }, { date: T, process: 'INPUT' as const, key: 'NFL|A1', styleId: 'a', color: 'Black', qty: 500, reject: 0 }];
  assert.equal(rejectPct(f), 5); assert.equal(rejectPct([]), null);
  const [r] = report(build(sew({ flow: f, checks: [{ date: T, key: 'NFL|A1', styleId: 'a', checked: 100, defects: 3 }] }), ie([slice()])), 'line'); assert.deepEqual([r.line, r.output, r.input, r.reject, r.dhu, r.achievement], ['A1', 200, 500, 10, 3, 100]);
});
test('hourly sheet: saved hours, a reversed hour is empty again, typed figures become entries', () => {
  const e = (o: object) => ({ id: 'e1', process: 'SEW', styleId: 'a', color: 'Black', lineId: 'l1b', hour: 1, qty: 50, rejectQty: 2, reversalOfId: null, reversed: false, ...o });
  const [r, ...rest] = hourRows(sew(), build(sew(), ie([])), [e({}), e({ id: 'e2', hour: 2, reversed: true }), e({ id: 'e3', hour: 2, qty: -50, rejectQty: -2, reversalOfId: 'e2' })], T);
  assert.equal(rest.length, 0); assert.deepEqual([Object.keys(r.hours), r.total, r.reject, r.wip, r.perHour], [['1'], 50, 2, 300, 100]);
  assert.deepEqual(typedEntries([r], { [`${r.id}#2`]: '60', [`${r.id}#3`]: '55', [`${r.id}#R`]: '4' }, T).map((x) => x.entry), [{ process: 'SEW', date: T, styleId: 'a', color: 'Black', lineId: 'l1', qty: 60, hour: 2 }, { process: 'SEW', date: T, styleId: 'a', color: 'Black', lineId: 'l1', qty: 55, hour: 3, rejectQty: 4 }]);
  assert.deepEqual(typedEntries([r], { [`${r.id}#R`]: '4' }, T).map((x) => x.entry.qty), [0]);
});
test('hourly sheet: an hour that came from NFL Live is shown, and has no ERP entry to reverse', () => {
  const e = (o: object) => ({ id: 'e1', process: 'SEW', styleId: 'a', color: 'Black', lineId: 'l1', hour: 1, qty: 50, rejectQty: 0, reversalOfId: null, reversed: false, ...o });
  const [r] = hourRows(sew(), build(sew(), ie([])), [e({ id: 'live:production_entries/P1:0' }), e({ id: 'e2', hour: 2 })], T);
  assert.deepEqual(r.hours, { 1: { qty: 50, ids: [] }, 2: { qty: 50, ids: ['e2'] } });
});
