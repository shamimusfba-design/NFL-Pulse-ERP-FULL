import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanMeasure, cleanPoints, mayTick, outOf, readSizeSet, saveSizeSet, sizeSetOpen } from './technical.rules';

const ok = { result: 'OK' }, all = { 'Test cutting': ok, 'Test sewing': ok, Finishing: ok, 'Measurement check': ok };
test('a check saved as true or false in the old way is still read', () => {
  const x = readSizeSet({ checks: { 'Test cutting': true, 'Test sewing': false } }, null); assert.equal(x.checks['Test cutting'].result, 'OK'); assert.equal(x.checks['Test sewing'].result, ''); assert.equal(Object.keys(readSizeSet({}, 'Print').checks).includes('Test print'), true);
});
test('a problem needs a note, blocks the end and stays in the log', () => {
  const start = readSizeSet({}); assert.match(saveSizeSet(start, { checks: { 'Test sewing': { result: 'PROBLEM' } } }, '2026-12-20').error!, /write what/);
  const a = saveSizeSet(start, { checks: { ...all, 'Test sewing': { result: 'PROBLEM', note: 'Neck waves' } }, note: 'Report' }, '2026-12-20').next; assert.match(sizeSetOpen(a)!, /Solve first: Test sewing/);
  const b = saveSizeSet(a, { checks: { 'Test sewing': ok } }, '2026-12-22').next; assert.equal(sizeSetOpen(b), null); assert.deepEqual(b.log, [{ check: 'Test sewing', problem: 'Neck waves', foundOn: '2026-12-20', fixedOn: '2026-12-22' }]); assert.equal(b.checks['Test cutting'].on, '2026-12-20');
  const c = saveSizeSet(b, { checks: { 'Test sewing': { result: 'PROBLEM', note: 'Again' } } }, '2026-12-23').next; assert.equal(c.log.length, 2); assert.equal(a.log[0].fixedOn, null, 'the saved record is not changed');
});
test('measurements against the sheet', () => {
  const m = cleanMeasure([{ point: 'Chest', tol: 1, spec: { S: 48, M: 50 }, got: { S: '48.9', M: 51.2 } }, { point: '', spec: {}, got: {} }]); assert.equal(m.measure.length, 1); assert.deepEqual(outOf(m.measure[0]), ['M']);
  assert.match(cleanMeasure([{ point: 'Chest', got: { S: 4 } }]).error!, /size on the sheet/); assert.match(cleanMeasure([{ point: 'A', spec: { S: 1 } }, { point: 'a', spec: { S: 1 } }]).error!, /twice/);
  const x = saveSizeSet(readSizeSet({}), { checks: all, measure: m.measure, note: 'R' }, '2026-12-20').next; assert.match(sizeSetOpen(x)!, /1 measurement is outside/); assert.equal(sizeSetOpen({ ...x, accepted: 'Buyer QC, mail' }), null); assert.match(sizeSetOpen({ ...x, accepted: 'a', note: '' })!, /report/);
});
test('points of the meeting', () => {
  const day = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v); assert.match(cleanPoints([{ text: 'Marker', owner: 'Nobody' }], day).error!, /Who does it/); assert.match(cleanPoints([{ text: 'x', owner: 'IE', due: '5' }], day).error!, /date/);
  assert.deepEqual(cleanPoints([{ text: ' ' }, { text: 'New marker', owner: 'CAD', due: '2026-12-30' }], day).points, [{ text: 'New marker', owner: 'CAD', due: '2026-12-30' }]);
});
test('a further lot goes direct to bulk: only the report is corrected', () => {
  const x = readSizeSet({}, 'Print', true); assert.deepEqual([x.route, Object.keys(x.checks)], ['BULK', ['Report correction']]); assert.match(sizeSetOpen(x)!, /Report correction/);
  assert.equal(sizeSetOpen(saveSizeSet(x, { checks: { 'Report correction': ok } }, '2026-12-26').next), null, 'no size set report is asked for');
  assert.equal(readSizeSet({ checks: { 'Test cutting': ok } }, null, true).route, 'FULL', 'a size set that has begun stays one'); assert.equal(readSizeSet({ route: 'FULL' }, null, true).route, 'FULL');
});
test('CAD alone ticks that CAD has the file; Planning ticks for the others', () => {
  assert.deepEqual([mayTick(['CAD'], 'CAD'), mayTick(['PLANNING'], 'CAD'), mayTick(['PLANNING'], 'Cutting'), mayTick(['PRINTING'], 'Cutting'), mayTick(['ADMIN'], 'CAD')], [true, false, true, false, true]);
});
