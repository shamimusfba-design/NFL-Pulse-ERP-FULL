import { test } from 'node:test';
import assert from 'node:assert/strict';
import { causeName, defectName, describe, Entry, hourOf, inErp, jobNumber, lineDayOf, matchJob, samePlace, sectionOf, stopMinutes, takeColours, unitName } from './live.rules';
import { plain } from './live.source';

const on = '2026-12-24', e = (kind: Entry['kind'], data: any, unit = 'A1', id = `${kind}-${unit}-${data.hourSlot || data.startTimeMillis || ''}`): Entry => ({ id, unit, kind, data }), ms = (t: string) => Date.parse(`${on}T${t}:00+06:00`);
const job = (jobNo: string, hours: number, more = {}) => ({ jobNo, styleNo: '', smv: 10, hours, targetPct: 60, operators: 30, helpers: 5, finishing: 5, ...more });

test('the hour of a slot follows the clock of the line', () => {
  assert.equal(hourOf('A1', '08:00 - 09:00'), 1); assert.equal(hourOf('A1', '14:00 - 15:00'), 6); assert.equal(hourOf('A1', '1:00 PM - 2:00 PM'), null);
  assert.equal(hourOf('D1A', '06:00 - 07:00'), 1); assert.equal(hourOf('FB', '15:00 - 16:00'), 9); assert.equal(hourOf('ZA1B', '10:00 PM - 11:00 PM'), 16); assert.equal(hourOf('B', '08:00 - 09:00'), 1);
});
test('sections, names and causes', () => {
  assert.deepEqual([sectionOf('CUT-Table-3', 'Cutting'), sectionOf('PRT-Manual', 'Print'), sectionOf('X', 'Embroidery'), sectionOf('IRON-1', 'Sew 1'), sectionOf('A1', 'Sew-1')], ['CUT_PANEL', 'PRINT', 'EMB', 'FINISHING', 'SEW']);
  assert.equal(unitName('CUT-Table-3'), 'Table 3'); assert.equal(defectName('Rawedge'), 'Raw edge'); assert.equal(defectName('Broken Stitch'), 'Broken stitch'); assert.equal(defectName('Zip wave'), 'Zip wave'); assert.equal(causeName('POWER_FAILURE'), 'Power or air failure'); assert.equal(causeName('SCREEN_PREP'), 'Screen prep');
});
test('deleted and demo records are left out, the kind follows the record', () => {
  const q = (d: any, id = 'x') => describe('quality_entries', { id, data: { lineId: 'A1', floor: 'Sew 1', date: on, hourSlot: '08:00 - 09:00', ...d } });
  assert.equal(q({ isDeleted: true }), null); assert.equal(q({}, 'demo-1'), null); assert.equal(q({ date: 'today' }), null);
  assert.deepEqual([q({})!.kind, q({ entryType: 'INLINE' })!.kind, q({ entryType: 'AUDIT' })!.kind, q({ hourSlot: '08:00 - 10:00' })!.kind, q({ lineId: 'CUT-Table-1', floor: 'Cutting' })!.kind, q({ entryType: 'PRE-FINAL', floor: 'Finishing' })!.kind], ['END_LINE', 'IN_LINE', 'LINE_AUDIT', 'LINE_AUDIT', 'CUT_PANEL', 'PRE_FINAL']);
  assert.deepEqual(describe('factory_alerts', { id: 'n', data: { lineId: 'A1', floor: 'Sew 1', startTimeMillis: ms('00:30') } }), { workDate: on, unit: 'A1', kind: 'STOP' }); assert.equal(describe('production_entries', { id: 'p', data: { lineId: 'IRON-1', floor: 'Sew 1', date: on } })!.kind, 'OTHER');
});
test('a check belongs to the job sewn in its hour, then to the plan', () => {
  const d = lineDayOf(on, [
    e('PLAN', { targetDailyPcs: 144 * 3 + 144 * 5, jobs: [job('48515', 3), job('48600', 5)] }), e('OUTPUT', { hourSlot: '08:00 - 09:00', outputQty: 120 }), e('OUTPUT', { hourSlot: '09:00 - 10:00', outputQty: 90, jobNo: '48600' }), e('OUTPUT', { hourSlot: '10:00 - 11:00', outputQty: 0 }),
    e('END_LINE', { hourSlot: '09:00 - 10:00', checkedGarments: 100, defectiveGarments: 3, totalDefects: 5, defects: [{ defectType: 'Skip Stitch', count: 4 }] }), e('IN_LINE', { hourSlot: 'In line 11:00 to 12:00', checkedGarments: 0, inline: { hourSlot: '11:00 - 12:00', checkedGarments: 20, defectiveGarments: 1, totalDefects: 1, defects: [{ defectType: 'Oil Spot', count: 1 }] } }),
  ]);
  assert.deepEqual(d.sew.map((r) => [r.hour, r.qty, r.job.jobNo]), [[1, 120, '48515'], [2, 90, '48600']]);
  assert.deepEqual(d.checks.map((c) => [c.kind, c.hour, c.job.jobNo, c.total]), [['END_LINE', 2, '48600', 5], ['IN_LINE', 4, '48600', 1]]); assert.deepEqual(d.checks[0].defects, [{ name: 'Skip stitch', qty: 4 }, { name: 'Others', qty: 1 }]);
  assert.deepEqual(d.targets.map((t) => [t.job.jobNo, t.perHour, t.target]), [['48515', 144, 432], ['48600', 144, 720]]); assert.deepEqual([d.people!.operators, d.people!.helpers, d.people!.secondShift], [30, 5, false]);
});
test('an audit passes by AQL 1.5 unless the auditor said so', () => {
  const a = (defectiveGarments: number, more = {}) => lineDayOf(on, [e('LINE_AUDIT', { hourSlot: '08:00 - 09:00', checkedGarments: 80, defectiveGarments, ...more })]).checks[0].result;
  assert.deepEqual([a(3), a(4), a(0, { auditResult: 'FAIL' })], ['PASS', 'FAIL', 'FAIL']);
});
test('two shifts of a line are one line with sixteen hours', () => {
  const set = (o: number) => ({ targetDailyPcs: 100, totalShiftHours: 8, jobNo: '48515', smv: 10, operatorsCount: o, helpersCount: 4, finishingStaffCount: 2, targetHourlyPcs: 13, targetEfficiencyPct: 60 });
  const d = lineDayOf(on, [e('PLAN', set(30), 'D1A'), e('PLAN', set(20), 'D1B'), e('OUTPUT', { hourSlot: '06:00 - 07:00', outputQty: 10 }, 'D1A'), e('OUTPUT', { hourSlot: '15:00 - 16:00', outputQty: 20 }, 'D1B')]);
  assert.deepEqual(d.sew.map((r) => r.hour), [1, 9]); assert.deepEqual([d.people!.operators, d.people!.late, d.people!.secondShift, d.targets.length], [30, 26, true, 2]);
});
test('a stoppage counts only the working minutes of its day, and only when it is over', () => {
  assert.equal(stopMinutes('A1', on, ms('12:30'), ms('14:15'), 8), 45); // the break is left out
  assert.equal(stopMinutes('A1', on, ms('16:30'), ms('16:30') + 40 * 3600_000, 8), 30);
  const s = (more: any) => lineDayOf(on, [e('STOP', { category: 'MACHINE_BREAKDOWN', startTimeMillis: ms('10:10'), affectedManpower: 12, ...more })]).stops;
  assert.equal(s({}).length, 0); assert.deepEqual(s({ endTimeMillis: ms('10:40') }).map((x) => [x.hour, x.minutes, x.people, x.type]), [[3, 30, 12, 'Machine breakdown']]);
});
test('a job is found by its number; two that fit are left to a person', () => {
  const l = [{ id: 'a', jobNo: 'VRN 48515', styleNo: 'S1' }, { id: 'b', jobNo: '48600 1st', styleNo: 'S2' }, { id: 'c', jobNo: '48600 2nd', styleNo: 'S3' }], m = (jobNo: string, styleNo = '', chosen = {}) => matchJob({ jobNo, styleNo }, l, chosen);
  assert.equal(jobNumber('48515 1st'), '48515'); assert.deepEqual([m('48515'), m('48600'), m('48600 2nd'), m('48600', 's-3'), m('4851'), m(''), m('48600', '', { '48600|': 'b' })], ['a', null, 'c', 'c', null, null, 'b']);
});
test('pieces go to the colours that the line got first, and never get lost', () => {
  const line = [{ color: 'Black', left: 50 }, { color: 'Red', left: 30 }], order = [{ color: 'Black', left: 100 }, { color: 'Red', left: 200 }];
  assert.deepEqual(takeColours(60, line, order), [{ color: 'Black', qty: 50 }, { color: 'Red', qty: 10 }]); assert.deepEqual(takeColours(60, line, order), [{ color: 'Red', qty: 60 }]);
  assert.deepEqual(takeColours(5, [], []), [{ color: 'All colours', qty: 5 }]); assert.equal(takeColours(9999, [], [{ color: 'Black', left: 10 }]).reduce((s, x) => s + x.qty, 0), 9999);
});
test('Firestore values become plain ones', () => assert.deepEqual(plain({ mapValue: { fields: { a: { integerValue: '5' }, b: { arrayValue: { values: [{ stringValue: 'x' }, { booleanValue: false }] } }, c: { nullValue: null }, d: { doubleValue: 1.5 }, e: { arrayValue: {} } } } }), { a: 5, b: ['x', false], c: null, d: 1.5, e: [] }));

test('the same hour in both places is one figure; without an hour it is the same job', () => {
  assert.ok(inErp([{ hour: 3, styleId: 'a' }], 3, 'b')); assert.ok(!inErp([{ hour: 3, styleId: 'a' }], 4, 'a')); assert.ok(inErp([{ hour: null, styleId: 'a' }], 4, 'a')); assert.ok(!inErp([{ hour: null, styleId: 'a' }], 4, 'b')); assert.ok(inErp([{ hour: 3, styleId: 'a' }], null, 'a')); assert.ok(!inErp([{ hour: null, styleId: null }], 4, null)); assert.ok(!inErp([], 3, 'a'));
});
test('a table is the same table however it is written', () => {
  for (const [a, b] of [['2', 'Table 2'], ['T-02', 'Table 2'], ['table2', 'Table 2'], ['iron 1', 'Iron 1']]) assert.ok(samePlace(a, b), `${a} ${b}`); for (const [a, b] of [['3', 'Table 2'], ['12', 'Table 2'], ['Packing 1', 'Iron 1'], ['Big table', 'Table 2']]) assert.ok(!samePlace(a, b), `${a} ${b}`);
});
