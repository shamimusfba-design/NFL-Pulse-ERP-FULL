import { closedDays, dayColumns, dayPart, dayWidth, fitText, floorLoads, isOff, itemMix, planOn, spreadTargets, suitOf } from './gantt';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lateAfter, lateBefore, newTrial, lineBars, lineGaps, withTrial } from './gantt';

test('jobs of a line stand one after another; more than one day together is a clash with a lane of its own', () => {
  const bar = (id: string, start: number, finish: number, shared = false) => ({ id, start: `1970-01-0${start}`, finish: `1970-01-0${finish}`, shared }), place = (...b: ReturnType<typeof bar>[]) => { const p = lineBars(b, (x) => x); return [p.bars.map((x) => [x.row.id, x.from, x.to, x.lane].join()).join(' '), p.clashes.map(([a, c]) => a.id + c.id).join(' '), p.lanes]; };
  assert.deepEqual(place(bar('b', 5, 8), bar('a', 1, 5), bar('c', 9, 9)), ['a,0,4.5,0 b,4.5,8,0 c,8,9,0', '', 1]);
  assert.deepEqual(place(bar('a', 1, 4), bar('b', 3, 7)), ['a,0,4,0 b,2,7,1', 'ab', 2]);
  assert.deepEqual(place(bar('a', 1, 4, true), bar('b', 3, 7, true)), ['a,0,4,0 b,2,7,1', '', 2]);
  assert.deepEqual(place(bar('a', 1, 4), bar('b', 2, 2)), ['a,0,4,0 b,1,2,1', 'ab', 2]); assert.deepEqual(place(), ['', '', 1]);
  const day = place(bar('a', 2, 2), bar('b', 2, 2), bar('c', 2, 3)); assert.deepEqual([day[1], day[2]], ['', 1]);
});
test('a gap counts working days only', () => {
  // Sunday 3 January and the closed 5 January do not count.
  assert.deepEqual(lineGaps([{ start: '2027-01-07', finish: '2027-01-08' }, { start: '2027-01-09', finish: '2027-01-09' }], '2027-01-02', new Set(['2027-01-05'])), [{ start: '2027-01-02', finish: '2027-01-06', days: 3 }]);
});
test('a trial lies over the saved rows and never changes them', () => {
  const rows = [{ styleId: 'a', ganttPlan: { risk: 'CRITICAL', actualQty: 5 } }, { styleId: 'b', ganttPlan: { risk: 'ON_TRACK' } }], t = newTrial();
  assert.equal(withTrial(rows, t), rows);
  t.saved.set('a', rows[0]); t.saved.set('c', { styleId: 'c', ganttPlan: { risk: 'ON_TRACK' } });
  for (const id of ['a', 'c']) t.plans.set(id, { styleId: id, ganttPlan: { risk: 'ON_TRACK', actualQty: 0 }, follow: { days: 0, steps: [] } });
  const seen = withTrial(rows, t); assert.deepEqual(seen.map((r) => [r.styleId, !!r.trial]), [['a', true], ['b', false], ['c', true]]); assert.equal(seen[0].ganttPlan.actualQty, 5);
  assert.equal(rows[0].ganttPlan.risk, 'CRITICAL'); assert.deepEqual([lateBefore(t), lateAfter(t)], [1, 0]);
});

test('days off on the line plan: an opened Sunday works, on its floor only', () => {
  const l = [{ date: '2027-01-10', factor: 1, work: 'OT' as const, floor: 'S1' }, { date: '2027-01-12', factor: 0 }];
  assert.equal(isOff('2027-01-10', closedDays(l, 'S1')), false); assert.equal(isOff('2027-01-10', closedDays(l, 'S2')), true); assert.equal(isOff('2027-01-12', closedDays(l)), true); assert.equal(isOff('2027-01-11', closedDays(l)), false);
});
test('a day off has no column; a bar over it is drawn without it', () => {
  const c = dayColumns('2027-01-07', 7, (d) => isOff(d, new Set())), n = (d: string) => Date.parse(d) / 864e5; // Thursday to Wednesday, the 10th is a Sunday
  assert.equal(c.days.length, 6); assert.ok(!c.days.includes('2027-01-10'));
  assert.deepEqual([c.at(n('2027-01-07')), c.at(n('2027-01-10')), c.at(n('2027-01-11')), c.at(n('2027-01-11') + 0.5), c.at(n('2027-02-01')), c.at(n('2026-12-01'))], [0, 3, 3, 3.5, 6, 0]);
});
test('an opened Sunday has its hours; its pieces and the next days follow', () => {
  const cal = closedDays([{ date: '2027-01-10', factor: 0.5, hours: 4, work: 'OT' }]);
  assert.equal(isOff('2027-01-10', cal), false); assert.equal(dayPart('2027-01-10', cal, 8), 0.5); assert.equal(dayPart('2027-01-11', cal, 8), 1); assert.equal(dayPart('2027-01-10', cal, 2), 1);
  assert.deepEqual(spreadTargets([100, 200, 300], [1, 0.5, 1, 1]), [100, 100, 250, 150]);
});
test('floor load: lines added up, two jobs on one line on a day count once', () => {
  const j = (line: string, machines: number, start: string, finish: string) => ({ floor: 'F', line, machines, start, finish }), l = floorLoads([j('A', 30, '2027-01-04', '2027-01-06'), j('A', 20, '2027-01-06', '2027-01-08'), j('B', 10, '2027-01-06', '2027-01-20')], '2027-01-05', '2027-01-09');
  assert.deepEqual(['04', '05', '06', '07', '09', '10'].map((d) => l.get(`F~2027-01-${d}`)), [undefined, 30, 40, 30, 10, undefined]);
});
test('the chosen days fill the width, and a bar shows whole words only', () => {
  assert.equal(dayWidth(1000, 6, 7), 166.6); assert.equal(dayWidth(1000, 52, 60), 19.2); assert.equal(dayWidth(250, 52, 60), 10); assert.equal(dayWidth(0, 0, 30), 20);
  const parts = ['48515 2nd', '', 'T-shirt', '2,000 pcs']; assert.equal(fitText(parts, 1000, 7), '48515 2nd · T-shirt · 2,000 pcs'); assert.equal(fitText(parts, 140, 7), '48515 2nd · T-shirt'); assert.equal(fitText(parts, 40, 7), '48515'); assert.equal(fitText(parts, 20, 7), ''); assert.equal(fitText([], 99, 7), '');
});
test('items of a line, dates per line and how a line suits', () => {
  assert.equal(itemMix([{ itemGroup: 'Polo' }, { itemGroup: 'T-shirt' }, { itemGroup: 'T-shirt' }, {}]), 'T-shirt 2, Other 1, Polo 1');
  const g = { startDate: '2027-01-01', finishDate: '2027-01-20', lineDates: { 'NFL|B1': ['2027-01-10', '2027-01-12'] } }; assert.equal(planOn(g, 'NFL', 'b1').finishDate, '2027-01-12'); assert.equal(planOn(g, 'NFL', 'A1'), g);
  const line = (spare: number | null, got: number, barred = false) => suitOf({ spare, barred, parts: [{ key: 'item', got, max: 20 }] }); assert.deepEqual([line(3, 20), line(3, 14), line(3, 8), line(-1, 20), line(null, 20), line(3, 20, true)], ['g', 'g', 'a', 'x', 'g', 'x']);
});
