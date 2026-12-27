import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFactory } from './places';
import { lineFindings, resultOf, sectionProblem, SectionInput, STAGES, sumChecks, One } from './section.rules';

const c = (o: Partial<SectionInput>): SectionInput => ({ stage: 'CUT_PANEL', checkedQty: 100, defectiveQty: 2, defects: [{ name: 'Hole', qty: 3 }], ...o });
test('a section check must add up', () => {
  assert.equal(sectionProblem(c({})), null);
  assert.match(sectionProblem(c({ defectiveQty: 101 }))!, /more than checked/);
  assert.match(sectionProblem(c({ defects: [] }))!, /at least one defect/);
  assert.match(sectionProblem(c({ checkedQty: 10.5 }))!, /whole number/);
  assert.match(sectionProblem(c({ stage: 'CUT_FEEDBACK', rectifiedQty: 4 }))!, /Rectified/);
  assert.match(sectionProblem(c({ stage: 'LINE_AUDIT', lotQty: 50 }))!, /more than the lot/);
});
test('fabric is counted in kg and decided by the inspector', () => {
  assert.match(sectionProblem(c({ stage: 'FABRIC' }))!, /pass, hold or fail/);
  assert.match(sectionProblem(c({ stage: 'FABRIC', result: 'HOLD', defects: [], defectiveQty: 0 }))!, /reason/);
  const f = c({ stage: 'FABRIC', checkedQty: 210.5, defectiveQty: 4.5, result: 'PASS' }); assert.equal(sectionProblem(f), null); assert.equal(resultOf(f), 'PASS');
});
test('AQL decides the line audit (1.5) and the pre-final (2.5), not the DHU checks', () => {
  assert.equal(resultOf(c({ stage: 'LINE_AUDIT', checkedQty: 80, defectiveQty: 4 })), 'FAIL');
  assert.equal(resultOf(c({ stage: 'PRE_FINAL', checkedQty: 200, defectiveQty: 10 })), 'PASS');
  assert.equal(resultOf(c({ stage: 'PRE_FINAL', checkedQty: 200, defectiveQty: 11 })), 'FAIL');
  assert.equal(resultOf(c({ stage: 'PRE_FINAL', defectiveQty: 1, result: 'FAIL' })), 'FAIL');
  assert.match(sectionProblem(c({ stage: 'PRE_FINAL', defectiveQty: 1, defects: [{ name: 'Hole', qty: 1 }], result: 'FAIL' }))!, /why it fails/);
  assert.equal(resultOf(c({ stage: 'PRINT' })), null);
});
test('checks of the same day, job, colour and line are added up, with the hours kept', () => {
  const o = (x: Partial<One>): One => ({ date: '2026-12-24', kind: 'END_LINE', styleId: 's', color: 'Black', lineId: 'l', lineName: 'A1', place: null, checked: 100, defective: 2, total: 3, defects: [{ name: 'Skip stitch', qty: 3 }], ...x });
  const r = sumChecks([o({ hour: 1 }), o({ hour: 1, color: 'black' }), o({ hour: 8, total: 1, defects: [{ name: 'Pleat', qty: 1 }] }), o({ kind: 'LINE_AUDIT', result: 'FAIL' }), o({ kind: 'LINE_AUDIT', result: 'PASS' })]);
  assert.equal(r.length, 2); assert.deepEqual([r[0].checks, r[0].checked, r[0].total, r[0].hours, r[0].defects], [3, 300, 7, { 1: [200, 6], 8: [100, 1] }, { 'Skip stitch': 6, Pleat: 1 }]); assert.deepEqual([r[1].passed, r[1].failed], [1, 1]);
});
test('every stage has its own defects and people', () => { for (const s of Object.values(STAGES)) { assert.ok(s.defects.length > 5 && s.roles.length); assert.equal(new Set(s.defects).size, s.defects.length); } });
test('the factory of a line plan', () => { assert.deepEqual([{ factoryCode: 'ncl', lineCode: '1' }, { lineCode: 'A1' }, { factoryCode: null, lineCode: '' }, null].map(planFactory), ['NCL', 'NFL', null, null]); });
test('operators, repair and spots of the line entries', () => {
  const r = lineFindings([{ defectSent: 5, defectReceived: 3, spotSent: '2', inline: { defectiveOperators: [{ name: 'A', process: 'Hem', defects: 2, defectType: 'Skip' }, { name: ' ', defects: 9 }] } }, { defectiveOperators: [{ name: 'a', process: 'hem', defects: 3, defectType: 'Open seam' }, { name: 'B', process: 'Neck', defects: 1 }] }, null]);
  assert.deepEqual(r, { operators: [{ name: 'A', process: 'Hem', defects: 5, types: 'Skip, Open seam' }, { name: 'B', process: 'Neck', defects: 1, types: '' }], repair: { sent: 5, back: 3, spotSent: 2, spotBack: 0 } });
});
