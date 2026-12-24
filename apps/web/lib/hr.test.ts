import assert from 'node:assert/strict';
import { test } from 'node:test';
import { absentTone, cutHr, deptRows, HrData, HrDay, Paper, paperState, report, sewingCheck, sums } from './hr';
import { NO_FILTER } from './quality';

const day = (date: string, department: string, x: Partial<HrDay> = {}): HrDay => ({ date, factory: 'NFL', department, onRoll: 100, present: 90, leave: 4, late: 2, otHours: 180, joined: 0, quit: 0, remarks: null, by: null, ...x });
const paper = (x: Partial<Paper>): Paper => ({ id: 'p', factoryCode: 'NFL', kind: 'AUDIT', name: 'BSCI', authority: null, referenceNo: null, issuedOn: null, expiresOn: null, appliedOn: null, responsible: null, note: null, findings: [], daysLeft: 20, state: 'SOON', ...x });
const data: HrData = {
  today: '2026-12-24', from: '2026-12-23', to: '2026-12-24', can: true, factories: ['NFL', 'NCL'], lines: [{ date: '2026-12-24', factory: 'NFL', people: 85 }],
  days: [day('2026-12-20', 'Old', { onRoll: 0, present: 0, leave: 0 }), day('2026-12-22', 'Cutting', { onRoll: 40 }), day('2026-12-23', 'Sewing', { quit: 3 }), day('2026-12-24', 'Sewing', { present: 80, otHours: 160 })],
  records: [paper({ findings: [{ id: 'a', point: 'Exit blocked', department: 'Sewing', responsible: null, dueOn: '2026-12-20', doneOn: null, doneNote: null, doneByName: null }, { id: 'b', point: 'Masks', department: 'Cutting', responsible: null, dueOn: '2026-12-10', doneOn: '2026-12-09', doneNote: 'Given', doneByName: null }] })],
};
test('people are averages of a day, overtime is a total', () => { const s = sums(data.days.slice(2)); assert.deepEqual([s.days, s.onRoll, s.present, s.absent, s.ot, s.absentPct, s.pct], [2, 100, 85, 11, 340, 11, 85]); assert.equal(s.otEach, 2); });
test('a department without an entry keeps its roll, a closed one is gone', () => { assert.deepEqual(deptRows(data).map((x) => [x.name, x.roll, x.entered, x.pct]), [['Sewing', 100, true, 85], ['Cutting', 40, false, null]]); });
test('limits', () => { assert.deepEqual([null, 4.9, 5, 8].map(absentTone), ['', 'done', 'mid', 'due']); assert.equal(paperState(paper({ appliedOn: '2026-12-01' })), 'APPLIED'); assert.equal(paperState(paper({ state: 'EXPIRED', appliedOn: '2026-12-01' })), 'EXPIRED'); });
test('filters', () => { const x = cutHr(data, { ...NO_FILTER, floor: 'Cutting' }); assert.deepEqual([x.depts.length, x.papers.length, x.points.map((p) => p.id)], [1, 1, ['b']]); assert.deepEqual(cutHr(data, NO_FILTER).points.map((p) => [p.id, p.late]), [['a', true], ['b', false]]); assert.equal(cutHr(data, { ...NO_FILTER, q: 'exit' }).points.length, 1); assert.equal(cutHr(data, { ...NO_FILTER, buyer: 'NCL' }).depts.length, 0); });
test('report and the count of IE', () => { const r = report(data.days.slice(2), 'department')[0]; assert.deepEqual([r.id, r.quit, r.turnover], ['Sewing', 3, 3]); assert.deepEqual(report(data.days.slice(2), 'day').map((x) => x.id), ['2026-12-23', '2026-12-24']); assert.deepEqual(sewingCheck(data, ''), { hr: 80, ie: 85 }); assert.equal(sewingCheck(data, 'NCL'), null); });
