import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapDays, lineJobs, machinePlan, PlanJob, seats, skillPlan } from './ie-plan';

const OL = { key: 'overlock', name: 'Overlock' }, job = (x: Partial<PlanJob>): PlanJob => ({ styleId: 'a', jobNo: '91001', buyer: 'A', styleNo: 'S', item: null, merchandiser: null, qty: 1000, ccd: '2027-02-20', lines: [{ line: 'A1', floor: 'F1', factory: 'NFL', pct: 100 }], start: '2027-02-01', finish: '2027-02-03', days: [['2027-02-01', 400], ['2027-02-02', 400], ['2027-02-03', 200]], smv: 5, released: true, manpower: 30, perHour: 50, hours: 8, efficiency: 60, dailyTarget: 400, changeover: 60, machineQty: 20, machines: [{ ...OL, qty: 8 }], untyped: 0, operations: [], operationsOf: null, ...x });

test('jobs stand on their line one after the other, with free days, overlap and days to ship', () => {
  assert.deepEqual([gapDays('2027-02-06', '2027-02-08'), gapDays('2027-02-03', '2027-02-05'), gapDays('2027-02-03', '2027-02-03'), gapDays('2027-02-08', '2027-02-06')], [0, 1, -1, -2], '7 February is a Sunday');
  const rows = lineJobs([job({ styleId: 'c', start: '2027-02-05', finish: '2027-02-24' }), job({}), job({ styleId: 'b', start: '2027-02-03', finish: '2027-02-04', lines: [{ line: 'A1', floor: 'F1', factory: 'NFL', pct: 75 }, { line: 'A2', floor: 'F1', factory: 'NFL', pct: 25 }] })]);
  assert.deepEqual(rows.map((r) => [r.styleId, r.line, r.gap, r.margin, r.linePcs]), [['a', 'A1', null, 17, 1000], ['b', 'A1', -1, 16, 750], ['c', 'A1', 0, -4, 1000], ['b', 'A2', null, 16, 250]]); assert.deepEqual(rows[3].lineDays[0], ['2027-02-01', 133], 'the smaller share of the day');
});
test('machines of a week are those of its heaviest day, and two jobs on one line share them', () => {
  const rows = lineJobs([job({}), job({ styleId: 'b', machines: [{ ...OL, qty: 10 }], untyped: 3 }), job({ styleId: 'c', lines: [{ line: 'A2', floor: 'F1', factory: 'NFL', pct: 100 }], days: [['2027-02-03', 10], ['2027-02-08', 10]] })]), { weeks, types } = machinePlan(rows, [{ ...OL, factory: 'NFL', have: 12 }, { ...OL, factory: 'NCL', have: 50 }], ['NFL']);
  assert.deepEqual([weeks, types.map((t) => [t.name, t.have, t.most, t.short, t.weeks])], [['2027-02-01', '2027-02-08'], [['Overlock', 12, 18, 6, { '2027-02-01': 18, '2027-02-08': 8 }], ['Type not given', null, 3, 0, { '2027-02-01': 3 }]]]); assert.deepEqual([machinePlan(rows, [], ['NFL']).types[0].short, machinePlan(rows, [], ['NFL'], '2027-02-08').weeks], [0, ['2027-02-08']]);
});
test('skilled people of the line cover the operators that the bulletin asks', () => {
  const op = { ...OL, code: '1.1', operation: 'Shoulder join', people: 2 }, s = (person: string, level: number, line = 'A1') => ({ ...OL, factory: 'NFL', person, who: person, line, operation: 'shoulder  join', level });
  const [r, ...more] = skillPlan(lineJobs([job({ operations: [op, { ...op, operation: 'Side seam', people: 1 }] })]), [s('Rina', 4), s('Rina', 3), s('Mita', 2), s('Asha', 5, 'A2')]); assert.equal(more.length, 0);
  assert.deepEqual([r.need, r.have, r.short, r.operations.map((o) => o.known)], [3, 1, 2, [['Rina'], []]]); assert.deepEqual(skillPlan(lineJobs([job({ operations: [op] })]), []).map((x) => [x.have, x.short]), [[null, 0]]);
});
test('each seat gets the best person once, first where few know the operation', () => {
  const op = (operation: string, people = 1) => ({ ...OL, code: '', operation, people }), s = (person: string, operation: string, level: number) => ({ ...OL, factory: 'NFL', person, who: person, line: 'A1', operation, level }), names = (x: ReturnType<typeof seats>) => x.map((l) => l.map((b) => `${b.who}${b.exact ? '' : '*'}`));
  assert.deepEqual(names(seats([op('Join', 2), op('Tape')], [s('Rina', 'Join', 5), s('Rina', 'Tape', 3), s('Mita', 'Join', 4), s('Asha', 'Hem', 5), s('Lima', 'Join', 2)])), [['Mita', 'Asha*'], ['Rina']]);
});
