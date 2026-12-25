import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFactory } from './places';
import { resultOf, sectionProblem, SectionInput, STAGES, sumChecks, One } from './section.rules';

const c = (o: Partial<SectionInput>): SectionInput => ({ stage: 'CUT_PANEL', checkedQty: 100, defectiveQty: 2, defects: [{ name: 'Hole', qty: 3 }], ...o });
test('a section check must add up', () => {
  assert.equal(sectionProblem(c({}), 4.5), null);
  assert.match(sectionProblem(c({ defectiveQty: 101 }), 4.5)!, /more than checked/);
  assert.match(sectionProblem(c({ defects: [] }), 4.5)!, /at least one defect/);
  assert.match(sectionProblem(c({ checkedQty: 10.5 }), 4.5)!, /whole number/);
  assert.match(sectionProblem(c({ stage: 'CUT_FEEDBACK', rectifiedQty: 4 }), 4.5)!, /Rectified/);
  assert.match(sectionProblem(c({ stage: 'LINE_AUDIT', lotQty: 50 }), 4.5)!, /more than the lot/);
});
test('fabric is counted in kg and decided by the inspector', () => {
  assert.match(sectionProblem(c({ stage: 'FABRIC' }), 4.5)!, /pass, hold or fail/);
  assert.match(sectionProblem(c({ stage: 'FABRIC', result: 'HOLD', defects: [], defectiveQty: 0 }), 4.5)!, /reason/);
  const f = c({ stage: 'FABRIC', checkedQty: 210.5, defectiveQty: 4.5, result: 'PASS' }); assert.equal(sectionProblem(f, 4.5), null); assert.equal(resultOf(f, 4.5), 'PASS');
});
test('the limit decides the line audit and the pre-final, not the DHU checks', () => {
  assert.equal(resultOf(c({ stage: 'LINE_AUDIT', checkedQty: 80, defectiveQty: 4 }), 4.5), 'FAIL');
  assert.equal(resultOf(c({ stage: 'PRE_FINAL', checkedQty: 200, defectiveQty: 9 }), 4.5), 'PASS');
  assert.equal(resultOf(c({ stage: 'PRE_FINAL', defectiveQty: 1, result: 'FAIL' }), 4.5), 'FAIL');
  assert.match(sectionProblem(c({ stage: 'PRE_FINAL', defectiveQty: 1, defects: [{ name: 'Hole', qty: 1 }], result: 'FAIL' }), 4.5)!, /why it fails/);
  assert.equal(resultOf(c({ stage: 'PRINT' }), 4.5), null);
});
test('checks of the same day, job, colour and line are added up, with the hours kept', () => {
  const o = (x: Partial<One>): One => ({ date: '2026-12-24', kind: 'END_LINE', styleId: 's', color: 'Black', lineId: 'l', lineName: 'A1', place: null, checked: 100, defective: 2, total: 3, defects: [{ name: 'Skip stitch', qty: 3 }], ...x });
  const r = sumChecks([o({ hour: 1 }), o({ hour: 1, color: 'black' }), o({ hour: 8, total: 1, defects: [{ name: 'Pleat', qty: 1 }] }), o({ kind: 'LINE_AUDIT', result: 'FAIL' }), o({ kind: 'LINE_AUDIT', result: 'PASS' })]);
  assert.equal(r.length, 2); assert.deepEqual([r[0].checks, r[0].checked, r[0].total, r[0].hours, r[0].defects], [3, 300, 7, { 1: [200, 6], 8: [100, 1] }, { 'Skip stitch': 6, Pleat: 1 }]); assert.deepEqual([r[1].passed, r[1].failed], [1, 1]);
});
test('every stage has its own defects and people', () => { for (const s of Object.values(STAGES)) { assert.ok(s.defects.length > 5 && s.roles.length); assert.equal(new Set(s.defects).size, s.defects.length); } });
test('the factory of a line plan', () => { assert.deepEqual([{ factoryCode: 'ncl', lineCode: '1' }, { lineCode: 'A1' }, { factoryCode: null, lineCode: '' }, null].map(planFactory), ['NCL', 'NFL', null, null]); });
