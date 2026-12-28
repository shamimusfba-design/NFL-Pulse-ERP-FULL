import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoTna, cleanSampleLead, DEFAULT_SAMPLE_LEAD, keepAnswers, sectionsFor, tnaProblem, tnaState } from './sample-lead.rules';

const ask = (x = {}) => ({ group: 'SMS' as const, from: '2027-01-01', due: '2027-03-01', print: true, aop: false, ...x });

test('the T&A counts back from the delivery date with the days of each section', () => {
  const { tna, missing } = autoTna(ask(), DEFAULT_SAMPLE_LEAD);
  assert.equal(missing, 0); assert.equal(tna.Sewing!.e, '2027-03-01'); assert.equal(tna.Sewing!.s, '2027-02-23'); assert.equal(tna.Print!.e, tna.Sewing!.s); assert.equal(tna.Knitting!.s, '2027-01-24'); // 36 days before the delivery
  assert.equal(tna.AOP, undefined); assert.equal(tnaProblem(tna, '2027-03-01'), '');
  assert.ok(autoTna(ask({ aop: true }), DEFAULT_SAMPLE_LEAD).tna.AOP); assert.equal(autoTna(ask({ print: false }), DEFAULT_SAMPLE_LEAD).tna.Print, undefined);
});
test('too few days: every section is pressed, nothing starts before the first day, and the shortage is told', () => {
  const { tna, missing } = autoTna(ask({ due: '2027-01-19' }), DEFAULT_SAMPLE_LEAD);
  assert.equal(missing, 18); assert.equal(tna.Knitting!.s, '2027-01-01'); assert.equal(tna.Sewing!.e, '2027-01-19'); assert.equal(tnaProblem(tna, '2027-01-19'), '');
});
test('embroidery has its own days and may end before the print; sewing waits for both', () => {
  const { tna } = autoTna(ask({ emb: true }), DEFAULT_SAMPLE_LEAD); assert.equal(tna.Embroidery!.e, tna.Sewing!.s); assert.equal(tna.Print!.e, tna.Embroidery!.s);
  const x = { Print: { s: '2027-01-02', e: '2027-01-08' }, Embroidery: { s: '2027-01-02', e: '2027-01-05' } }; assert.equal(tnaProblem({ ...x, Sewing: { s: '2027-01-08', e: '2027-01-09' } }, '2027-01-10'), ''); assert.match(tnaProblem({ ...x, Sewing: { s: '2027-01-06', e: '2027-01-07' } }, '2027-01-10'), /ends before Print/);
});
test('days that stand in the report are kept, and knitting never starts before the order', () => {
  const plan = { dyeClose: '2027-01-20', sewStart: '2027-01-25', sewClose: '2027-01-28' }, a = autoTna(ask({ plan }), DEFAULT_SAMPLE_LEAD);
  assert.deepEqual(a.tna.Sewing, { s: '2027-01-25', e: '2027-01-28' }); assert.equal(a.tna.Dyeing!.e, '2027-01-20'); assert.equal(a.missing, 0);
  const b = autoTna(ask({ plan, ordered: '2027-01-10' }), DEFAULT_SAMPLE_LEAD); assert.equal(b.tna.Knitting!.s, '2027-01-10'); assert.equal(b.missing, 13);
  assert.equal(autoTna(ask({ plan: { ...plan, dyeClose: '2027-02-02' } }), DEFAULT_SAMPLE_LEAD).tna.Sewing!.e, '2027-03-01'); // dyeing after sewing: the report is wrong, the lead times count
});
test('a T&A with a mistake is not approved', () => {
  const sew = { s: '2027-01-05', e: '2027-01-06' };
  assert.match(tnaProblem({}, '2027-01-10'), /Sewing/); assert.match(tnaProblem({ Sewing: { s: '2027-01-06', e: '2027-01-05' } }, '2027-01-10'), /before the start/); assert.match(tnaProblem({ Sewing: sew }, '2027-01-05'), /after the delivery/);
  assert.match(tnaProblem({ Cutting: { s: '2027-01-07', e: '2027-01-08' }, Sewing: sew }, '2027-01-10'), /ends before Cutting/); assert.match(tnaProblem({ Packing: sew, Sewing: sew }, '2027-01-10'), /Unknown/); assert.match(tnaProblem({ Cutting: { s: '2027-01-02' }, Sewing: sew }, '2027-01-10'), /start and the end/);
});
test('every section answers for itself, the sample section for cutting and sewing', () => {
  assert.deepEqual(sectionsFor(['EMBROIDERY']), ['Embroidery']); assert.deepEqual(sectionsFor(['DYEING_PLANNER']), ['Dyeing', 'AOP']); assert.deepEqual(sectionsFor(['SAMPLE']), ['Cutting', 'Sewing']); assert.equal(sectionsFor(['ADMIN']).length, 7); assert.deepEqual(sectionsFor(['MERCH_HEAD']), []);
});
test('the state follows the answers, and a changed day asks that section again', () => {
  const tna = { Cutting: { s: '2027-01-01', e: '2027-01-02' }, Sewing: { s: '2027-01-03', e: '2027-01-04' } }, yes = { status: 'ACCEPTED' as const, at: '', by: null }, no = { ...yes, status: 'RETURNED' as const };
  assert.equal(tnaState({ approved: false, tna, answers: null }), 'TO_APPROVE'); assert.equal(tnaState({ approved: true, tna, answers: { Cutting: yes } }), 'WITH_SECTIONS'); assert.equal(tnaState({ approved: true, tna, answers: { Cutting: yes, Sewing: no } }), 'RETURNED'); assert.equal(tnaState({ approved: true, tna, answers: { Cutting: yes, Sewing: yes } }), 'ACCEPTED');
  assert.deepEqual(Object.keys(keepAnswers(tna, { ...tna, Sewing: { s: '2027-01-03', e: '2027-01-05' } }, { Cutting: yes, Sewing: yes })), ['Cutting']); assert.deepEqual(keepAnswers(tna, tna, { Cutting: no }), {});
});
test('lead times outside 0 to 90 days fall back to the averages', () => {
  assert.deepEqual(cleanSampleLead(null), DEFAULT_SAMPLE_LEAD); const t = cleanSampleLead({ SMS: { Knitting: 5, Dyeing: -1, Sewing: 'x' } }); assert.equal(t.SMS.Knitting, 5); assert.equal(t.SMS.Dyeing, 12); assert.equal(t.SMS.Sewing, 6);
});
