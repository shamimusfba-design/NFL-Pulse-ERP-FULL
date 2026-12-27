import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CenterRow, defectStages, Input, NeedleRow, QUALITY_REPORTS, QualityCenter, qualityReport } from './quality-reports';
import { Report, totalOf, valueOf } from './report-center';

const D = '2026-12-24', row = (x: Partial<CenterRow>): CenterRow => ({ date: D, kind: 'END_LINE', styleId: 's1', jobNo: '48001', buyer: 'Buyer A', styleNo: 'S1', merchandiser: 'M', ccd: '2027-01-10', orderQty: 1000, color: 'Black', lineId: 'NFL|A1', lineName: 'A1', floor: 'NFL · Floor 1', place: null, checks: 1, checked: 100, defective: 3, total: 4, defects: { 'Skip stitch': 3, 'Oil spot': 1 }, lot: 0, passed: 0, failed: 0, held: 0, rectified: 0, pointsKg: 0, hours: {}, ...x });
const needle = (x: Partial<NeedleRow>): NeedleRow => ({ id: 'n', date: D, line: 'A1', floor: 'NFL · Floor 1', machines: 40, changed: 2, broken: 1, missing: 0, machine: null, size: null, remarks: null, by: null, ...x });
const now = [
  row({ hours: { 1: [60, 4], 8: [40, 0] } }), row({ lineId: 'NFL|A2', lineName: 'A2', checked: 300, defective: 2, total: 2, defects: { Pleat: 2 } }), row({ kind: 'KNIT', lineId: null, lineName: null, floor: null, checked: 200, defective: 5, total: 1, defects: { Hole: 1 }, passed: 1 }),
  row({ kind: 'LINE_AUDIT', checks: 2, checked: 160, defective: 8, total: 9, defects: { Pleat: 9 }, lot: 1000, passed: 1, failed: 1, hours: { 2: [80, 8], 9: [80, 1] } }), row({ kind: 'FINAL', lineId: null, lineName: null, floor: null, checks: 1, checked: 125, defective: 2, total: 2, defects: { 'Poor iron': 2 }, passed: 1 }),
  row({ kind: 'CUT_FEEDBACK', checked: 500, defective: 10, total: 10, defects: { 'Notch missing': 10 }, rectified: 7 }),
];
const data: QualityCenter = { today: D, from: D, to: D, limits: { dhu: 4, oql: 4.5 }, stitching: ['Broken stitch', 'Skip stitch', 'Pleat'], sheets: { PRINT: ['Smudge / spread', 'Pinhole'] }, rows: now, needles: [] };
const x: Input = { data, now, was: [row({ date: '2026-12-23', checked: 200, total: 20 })], needles: [needle({})], needlesWas: [], span: { from: D, to: D } };
const cell = (r: Report, key: string, i = 0) => valueOf(r.columns.find((c) => c.key === key)!, r.rows[i]), total = (r: Report, key: string) => totalOf(r.columns.find((c) => c.key === key)!, r.rows);

test('every report opens, also when nothing was entered', () => { for (const [id] of QUALITY_REPORTS.flatMap((g) => g.items)) for (const empty of [false, true]) { const r = qualityReport(id, empty ? { ...x, now: [], was: [], needles: [] } : x); assert.equal(new Set(r.columns.map((c) => c.key)).size, r.columns.length, id); assert.equal(new Set(r.rows.map((l) => l.id)).size, r.rows.length, id); if (empty) assert.equal(r.rows.length, 0, id); } });
test('end line: stitching and other defects apart, the total from the sums', () => {
  const r = qualityReport('END_LINE', x); assert.deepEqual(r.rows.map((l) => l.line), ['A1', 'A2']); assert.deepEqual([cell(r, 'sdhu'), cell(r, 'odhu'), cell(r, 'dhu')], [3, 1, 4]); assert.equal(total(r, 'dhu'), 1.5); assert.deepEqual([r.kpis[0].value, r.kpis[0].prev], [1.5, 10]);
  assert.equal(r.columns.some((c) => c.header === 'Broken stitch'), false); assert.equal(qualityReport('END_LINE', { ...x, full: true }).columns.some((c) => c.header === 'Broken stitch'), true);
});
test('cutting, print and embroidery have the shape of the end line report: place first, hours, their own defect list', () => {
  const p = [row({ kind: 'PRINT', lineId: null, lineName: null, floor: null, place: 'Table 2', checked: 200, defective: 3, total: 5, defects: { Pinhole: 5 }, hours: { 1: [100, 1], 2: [100, 4] } }), row({ kind: 'PRINT', lineId: null, lineName: null, floor: null, place: 'Table 1', checked: 100, defective: 1, total: 1, defects: { Streak: 1 }, hours: { 1: [100, 1] } })];
  const r = qualityReport('PRINT', { ...x, now: p }), full = qualityReport('PRINT', { ...x, now: p, full: true }); assert.deepEqual(r.columns.slice(0, 4).map((c) => c.key), ['place', 'buyer', 'job', 'color']); assert.deepEqual(r.rows.map((l) => l.place), ['Table 1', 'Table 2']); assert.deepEqual([total(r, 'good'), total(r, 'defective'), total(r, 'dhu')], [296, 4, 2]);
  assert.deepEqual(r.charts[0].data.map((d) => [d.name, d.v]), [['1', 1], ['2', 4]]); assert.deepEqual(full.columns.filter((c) => c.key.startsWith('d:')).map((c) => c.header), ['Smudge / spread', 'Pinhole', 'Streak']);
});
test('the history of a job names every defect and the stage that found it', () => { const h = defectStages(now); assert.deepEqual(h.stages, ['CUT_FEEDBACK', 'END_LINE', 'LINE_AUDIT', 'FINAL']); assert.deepEqual(h.rows[0], { defect: 'Pleat', total: 11, at: { CUT_FEEDBACK: 0, END_LINE: 2, LINE_AUDIT: 9, FINAL: 0 } }); assert.equal(h.totals.END_LINE, 6); });
test('a yearly report is drawn by month', () => { const year = qualityReport('END_LINE', { ...x, now: [...now, row({ date: '2026-03-01', checked: 100, total: 10 })], span: { from: '2026-01-01', to: '2026-12-31' } }); assert.equal(year.charts[0].title, 'DHU % by month'); assert.deepEqual(year.charts[0].data, [{ name: 'Mar 26', v: 10 }, { name: 'Dec 26', v: 1.5 }]); });
test('line audit: lots, OQL, first and last hour', () => { const r = qualityReport('audit', x); assert.deepEqual([cell(r, 'checks'), cell(r, 'oql'), cell(r, 'failp'), cell(r, 'first'), cell(r, 'last')], [2, 5.625, 50, 10, 1.25]); });
test('knitting is judged in kg, cutting faults show what is left to alter', () => { assert.equal(cell(qualityReport('KNIT', x), 'bad'), 2.5); assert.equal(cell(qualityReport('CUT_FEEDBACK', x), 'alter'), 3); });
test('the summary compares every section with its own limit and never adds kg to pcs', () => { const r = qualityReport('summary', x); assert.equal(r.total, false); assert.deepEqual(r.rows.map((l) => [l.id, l.measure, l.limit]), [['KNIT', 'Defect %', null], ['CUT_FEEDBACK', 'DHU %', 4], ['END_LINE', 'DHU %', 4], ['LINE_AUDIT', 'OQL %', 4.5], ['FINAL', 'OQL %', 4.5]]); });
test('the KPI sheet has a column for every floor and the factory', () => { const r = qualityReport('kpi', x), end = r.rows.find((l) => l.name === 'End line')!; assert.deepEqual([end['f:NFL · Floor 1'], end.all, end.before], [1.5, 1.5, 10]); assert.equal(r.rows.find((l) => l.name === 'Final inspections passed')!.all, 100); });
test('one job carries the figure of every section', () => { const r = qualityReport('jobs', x); assert.equal(r.rows.length, 1); assert.deepEqual([r.rows[0].KNIT, r.rows[0].END_LINE, r.rows[0].FINAL, r.rows[0].result], [2.5, 1.5, 1.6, 'Pass']); });
