import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IE_DEFAULTS as S, lineDay, minutesBetween, planTarget, qcoStandard, targetPerHour } from './floor.rules';

const people = (operators: number, more = {}) => ({ operators, helpers: 0, finishing: 0, overtimePeople: null, workedHours: null, ...more });
const target = (more = {}) => ({ styleId: 'a', jobNo: '1', smv: 5, manpower: 40, plannedHours: 8, targetPerHour: 240, finalTarget: 1920, ...more });
const hours = (styleId: string, from: number, to: number, qty: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ styleId, hour: from + i, qty }));
const run = (x: any) => lineDay({ today: false, sewn: [], targets: [], people: people(40), smvOf: () => 5, ...x }, S);
const eff = (l: any[]) => (l.reduce((a, r) => a + (r.earned || 0), 0) / l.reduce((a, r) => a + (r.available || 0), 0)) * 100;

test('target and efficiency are the factory examples', () => {
  assert.equal(targetPerHour(6.5, 40, 65), 240);
  assert.equal(eff(run({ sewn: hours('a', 1, 8, 240) })), 50);
  assert.deepEqual(planTarget({ smv: 5, people: 40, efficiency: 50, hours: 8 }, S), { factor: 1, perHour: 240, target: 1920 });
  assert.deepEqual(planTarget({ smv: 5, people: 40, efficiency: 50, hours: 8, balance: 150 }, S), { factor: 2, perHour: 120, target: 150 });
});

test('two jobs in one hour use the minutes of that hour once', () => {
  const l = run({ sewn: [...hours('a', 1, 4, 240), { styleId: 'b', hour: 4, qty: 120 }, ...hours('b', 5, 8, 240)] });
  assert.equal(l.length, 2);
  assert.ok(Math.abs(l.reduce((a: number, r: any) => a + r.available, 0) - 40 * 8 * 60) < 1e-6);
});

test('an empty hour inside the day still counts, and overtime may have fewer people', () => {
  assert.equal(run({ sewn: [{ styleId: 'a', hour: 1, qty: 240 }, { styleId: 'a', hour: 3, qty: 240 }] })[0].available, 40 * 3 * 60);
  const ot = run({ sewn: hours('a', 1, 10, 100), people: people(40, { overtimePeople: 20 }) })[0];
  assert.deepEqual([ot.available, ot.overtime], [40 * 8 * 60 + 20 * 2 * 60, 2400]);
  assert.equal(run({ sewn: hours('a', 1, 8, 100), people: people(40, { workedHours: 7 }) })[0].available, 40 * 7 * 60);
});

test('who counts as manpower is a setting', () => {
  const p = people(30, { helpers: 8, finishing: 2 }), sewn = hours('a', 1, 1, 240);
  assert.equal(run({ sewn, people: p })[0].available, 2400);
  assert.equal(lineDay({ today: false, sewn, targets: [], people: p, smvOf: () => 5 }, { ...S, countHelpers: false, countFinishing: false })[0].available, 1800);
});

test('without people, SMV or hours the efficiency is unknown, not 0', () => {
  const sewn = hours('a', 1, 2, 100);
  assert.deepEqual([run({ sewn, people: null })[0].available, run({ sewn, smvOf: () => null })[0].earned, run({ sewn: [{ styleId: 'a', hour: null, qty: 900 }] })[0].available], [null, null, null]);
  assert.equal(run({ sewn: [{ styleId: 'a', hour: null, qty: 1920 }], targets: [target()] })[0].available, 19200);
  assert.equal(run({ sewn, people: null, targets: [target()] })[0].available, 40 * 2 * 60); // planned people until the real ones are entered
});

test('today only the hours worked so far are due; a reversed entry leaves no hour behind', () => {
  const two = [target({ plannedHours: 4, finalTarget: 960 }), target({ styleId: 'b', plannedHours: 4, finalTarget: 960 })];
  assert.deepEqual(run({ today: true, sewn: hours('a', 1, 5, 200), targets: two }).map((r: any) => r.due), [960, 240]);
  assert.deepEqual(run({ sewn: hours('a', 1, 5, 200), targets: two }).map((r: any) => r.due), [960, 960]);
  const back = run({ sewn: [...hours('a', 1, 2, 200), { styleId: 'a', hour: 9, qty: 50 }, { styleId: 'a', hour: 9, qty: -50 }] })[0];
  assert.deepEqual([back.available, back.output], [4800, 400]);
});

test('changeover standard and time', () => {
  const rules = [{ minSmv: 0, maxSmv: 8, standardMin: 60 }, { minSmv: 8.000001, maxSmv: 12, standardMin: 100 }];
  assert.deepEqual([8, 8.005, 12, 13, 0].map((v) => qcoStandard(v, rules)), [60, 100, 100, null, null]);
  assert.deepEqual([minutesBetween('08:15', '10:00'), minutesBetween('23:30', '00:20'), minutesBetween('x', '10:00')], [105, 50, null]);
});
