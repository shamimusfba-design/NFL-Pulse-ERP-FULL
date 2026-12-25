import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balance, byDay, byJob, byLine, findOperations, IeData, isMachine, join, newJobs, PlanRow, Slice, Stop, toDo, topReasons, totals, toneOf } from './ie';
import { filterQuality, NO_FILTER } from './quality';

const jobs = { a: { jobNo: '48515', buyer: 'ONLY', styleNo: 'A', ccd: '2027-01-06', merchandiser: 'Imran', smvOk: true }, b: { jobNo: '48600', buyer: 'OVS', styleNo: 'B', ccd: null, merchandiser: null, smvOk: false } } as unknown as IeData['jobs'];
const slice = (x: Partial<Slice> = {}): Slice => ({ key: 'NFL|A1', line: 'A1', floor: 'NFL · 1', date: '2026-12-24', styleId: 'a', jobText: null, output: 1920, hours: { 1: 240, 2: 180 }, smv: 5, earned: 9600, available: 19200, overtime: 0, target: 1920, due: 1920, hasTarget: true, people: 40, source: 'LIVE', ...x });
const plan = (x: Partial<PlanRow> = {}) => ({ id: 'p', date: '2026-12-24', key: 'NFL|A1', styleId: 'a', jobNo: '48515', smv: 5, efficiency: 50, hours: 8, balance: null, perHour: 240, target: 1920, by: null, ...x });

test('sums first, one division: the average of two percentages is wrong', () => {
  const t = totals([slice(), slice({ date: '2026-12-23', output: 100, earned: 500, available: 5000, due: 200, target: 200 })]);
  assert.deepEqual([t.efficiency, t.output, t.achievement, t.smv], [41.7, 2020, 95.3, 5]); // (50 + 10) / 2 would say 30
  assert.equal(totals([]).efficiency, null);
});

test('a line without a target does not lift the achievement, and one without people does not lower the efficiency', () => {
  const t = totals([slice(), slice({ key: 'NFL|A2', hasTarget: false, due: 0, target: 0, output: 500, earned: null, available: null })]);
  assert.deepEqual([t.achievement, t.efficiency, t.output], [100, 50, 2420]);
  assert.deepEqual([100, 80, 79.9, null].map(toneOf), ['done', 'mid', 'due', '']);
});

test('the shared filter works on line rows, and tiles show hours for a day and days for a period', () => {
  const rows = join([slice(), slice({ styleId: 'b', key: 'NFL|A2', line: 'A2' })], jobs);
  assert.deepEqual(filterQuality(rows, { ...NO_FILTER, buyer: 'OVS' }).map((r) => r.jobNo), ['48600']);
  assert.deepEqual(byLine(rows, [plan()])[0].boxes.map((b) => [b.label, b.tone]), [['1', 'done'], ['2', 'due']]);
  assert.deepEqual(byLine(join([slice(), slice({ date: '2026-12-23' })], jobs), [plan()])[0].boxes.map((b) => b.label), ['23', '24']);
  assert.equal(byDay(rows).length, 1);
});

test('what is still to be entered', () => {
  const rows = join([slice({ date: '2026-12-23' }), slice({ styleId: 'b', hasTarget: false })], jobs);
  assert.equal(newJobs(rows)[0].before, '48515');
  assert.deepEqual(toDo(rows, [{ date: '2026-12-23', key: 'NFL|A1', operators: 30, helpers: 0, finishing: 0, overtimePeople: null, workedHours: null, counted: 30 }], []).map((t) => t.kind).sort(), ['CHANGE', 'PEOPLE', 'SMV', 'TARGET']);
});

test('cancelled stoppages and the machine details are not added', () => {
  const stop = (x: Partial<Stop>): Stop => ({ id: 's', key: 'NFL|A1', line: 'A1', floor: '', date: '2026-12-24', detail: false, hour: null, type: 'Input shortage', minutes: 10, people: 40, lost: 400, styleId: 'a', machine: null, waiting: null, repair: null, responsible: null, remarks: null, by: null, voidedAt: null, voidReason: null, ...x });
  const list = [stop({}), stop({ voidedAt: 'x' }), stop({ detail: true }), stop({ type: 'Machine breakdown', lost: 900 })];
  assert.deepEqual(topReasons(list).map((r) => [r.name, r.lost]), [['Machine breakdown', 900], ['Input shortage', 400]]);
  assert.equal(byJob(join([slice()], jobs), join(list, jobs))[0].lost, 1300);
});

test('line balance comes from the slowest operation', () => {
  const b = balance([{ operation: 'Shoulder', machineType: '4T', smv: 0.5, manpower: 1 }, { operation: 'Neck', machineType: 'FL', smv: 1.5, manpower: 2 }]);
  assert.deepEqual([b.smv, b.slow?.operation, b.perHour, b.balance], [2, 'Neck', 80, 88.9]);
});

test('bundle handling has no people of its own and does not hide the line balance', () => {
  const ops = [{ operation: 'Shoulder', machineType: 'O/L', smv: 0.5, manpower: 1 }, { operation: 'Hem', machineType: 'F/L', smv: 0.5, manpower: 1 }];
  assert.equal(balance([...ops, { operation: 'Bundle handling time', machineType: '', smv: 0.08, manpower: 0 }]).balance, 100); assert.equal(balance([...ops, { operation: 'Label', machineType: 'SND', smv: 0.2, manpower: 0 }]).balance, null);
});
test('an operation of the data bank is found by code first, then by its words', () => {
  const op = (code: string, operation: string, machineType = 'O/L') => ({ id: code, code, part: 'SEWING' as const, groupName: '', operation, machineType, fabric: 'S/J 160', item: '', stitchLength: '', smv: 0.3, estimated: false, studiedOn: null, remarks: '', by: null, used: 0, average: null }), bank = [op('1.1', 'Shoulder join'), op('1.10', 'Shoulder tape', 'SND'), op('4.2', 'Side seam')];
  assert.deepEqual(findOperations(bank, '1.10').map((o) => o.code), ['1.10']); assert.deepEqual(findOperations(bank, '1.1').map((o) => o.code), ['1.1', '1.10']);
  assert.deepEqual(findOperations(bank, 'shoulder snd').map((o) => o.code), ['1.10']); assert.deepEqual(findOperations(bank, ' '), []);
  assert.deepEqual(['SND', 'IR', 'Q.I', 'H/W', 'Manual', 'Ironman', ''].map(isMachine), [true, false, false, false, false, false, false]);
});
