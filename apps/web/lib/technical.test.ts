import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buyerTiles, countOut, isOut, needs, ownerTiles, pace, pasteMeasures, problemReport, stageTiles, TechRow, techReport, techTone } from './technical';

const today = '2026-12-24';
const row = (x: Partial<TechRow>): TechRow => ({ styleId: 'a', jobNo: '1', buyer: 'ONLY', styleNo: 'S', item: null, qty: 100, merchandiser: null, pos: [], printEmb: 'None', shipDate: '2027-03-01', stage: 'Size set', steps: { FILE_HANDOVER: 'DONE', SIZE_SET: 'READY', PP_MEETING: 'WAIT' }, fileOn: '2026-12-10', fileDue: null, sizeDue: '2026-12-26', ppDue: '2026-12-28', sizeOn: null, preWait: [], checks: 4, checksDone: 1, next: null, problems: [], found: [], out: 0, call: null, heldOn: null, points: [], line: null, sewingStart: null, cutStart: null, ...x });
const held = (x: Partial<TechRow> = {}) => row({ stage: 'In production', steps: { FILE_HANDOVER: 'DONE', SIZE_SET: 'DONE', PP_MEETING: 'DONE' }, sizeOn: '2026-12-20', heldOn: '2026-12-22', ...x }), point = (x = {}) => ({ id: 'p', text: 'Marker', owner: 'CAD', due: '2026-12-23', done: false, doneOn: null, ...x });

test('what is late and what comes close', () => {
  assert.equal(techTone(row({}), today), 'mid'); assert.equal(needs(row({ sizeDue: '2026-12-23' }), 'late', today), true); assert.equal(needs(row({ sizeDue: '2026-12-23', steps: { FILE_HANDOVER: 'DONE', SIZE_SET: 'DONE' } }), 'late', today), false, 'the size set is done, the meeting is not late yet');
  assert.equal(needs(row({ sewingStart: '2026-12-31' }), 'sew', today), true); assert.equal(needs(row({ sewingStart: '2027-01-01' }), 'sew', today), false); assert.equal(needs(held({ sewingStart: '2026-12-25' }), 'sew', today), false);
  const meet = { FILE_HANDOVER: 'DONE', SIZE_SET: 'DONE', PP_MEETING: 'READY' }; assert.equal(needs(row({ steps: meet, call: { date: '2026-12-20', time: '' } }), 'call', today), true, 'a called day that passed'); assert.equal(needs(row({ steps: meet, call: { date: today, time: '' } }), 'call', today), false);
  assert.equal(techTone(held(), today), 'done'); assert.equal(techTone(held({ points: [point()] }), today), 'due'); assert.equal(techTone(held({ points: [point({ due: null })] }), today), 'mid'); assert.equal(techTone(held({ points: [point({ done: true })] }), today), 'done');
});
test('tiles and report', () => {
  const rows = [row({ sizeDue: '2026-12-01' }), row({ buyer: 'OVS', stage: 'PP meeting' }), held({ points: [point(), point({ owner: 'IE', due: null })], found: [{ check: 'Test sewing', problem: 'x', foundOn: '2026-12-11', fixedOn: '2026-12-14' }] })];
  assert.deepEqual(stageTiles(rows, today).map((t) => [t.name, t.jobs, t.late]), [['Size set', 1, 1], ['PP meeting', 1, 0]]); assert.deepEqual(buyerTiles(rows, today).map((t) => t.name), ['ONLY', 'OVS']); assert.deepEqual(ownerTiles(rows, today), [{ name: 'CAD', open: 1, late: 1 }, { name: 'IE', open: 1, late: 0 }]);
  assert.deepEqual(pace(rows), { days: 12, sizeOnTime: 100, meetOnTime: 100 }); assert.equal(pace([]).days, null); assert.deepEqual(problemReport(rows), [{ name: 'Test sewing', problems: 1, open: 0, days: 3 }]);
  assert.deepEqual(techReport(rows, 'month', today).map((r) => [r.id, r.held, r.open]), [['2026-12', 1, 2], ['none', 0, 0]]);
});
test('measurements pasted from Excel', () => {
  const l = pasteMeasures('Point\tTol\tM\ts\nChest\t± 1\t50\t48\nLength\t1,5\t70,5\t\n', ['S', 'M']); assert.deepEqual(l, [{ point: 'Chest', tol: '1', spec: { M: '50', S: '48' }, got: {} }, { point: 'Length', tol: '1.5', spec: { M: '70.5' }, got: {} }]);
  assert.deepEqual(pasteMeasures('Chest\t1\t48\t50', ['S', 'M'])[0].spec, { S: '48', M: '50' });
  const m = { ...l[0], got: { M: '51.2', S: '49' } }; assert.equal(isOut(m, 'M'), true); assert.equal(isOut(m, 'S'), false); assert.equal(countOut([m], ['S', 'M']), 1);
});
