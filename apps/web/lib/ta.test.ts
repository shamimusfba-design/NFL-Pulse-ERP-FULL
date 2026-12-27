import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endsOf, isTa, NO_DATE, OVER, slotName, slotOf, taChoices, TaJobs, slotBars } from './ta';
import { filterQuality, NO_FILTER, isFiltered, choices } from './quality';

const today = '2026-12-26';
const d: TaJobs = { today, jobs: [
  { id: 'a', jobNo: '1', ccd: '2026-12-24', shipped: false, steps: { cutting: ['2026-12-10', 0], sewing: ['2027-01-05', 0] } },
  { id: 'b', jobNo: '2', ccd: '2026-12-24', shipped: false, steps: { cutting: ['2026-12-20', 1], sewing: ['2026-12-26', 0] } },
  { id: 'c', jobNo: '3', ccd: '2026-12-24', shipped: false, steps: {} },
  { id: 'd', jobNo: '4', ccd: '2026-12-24', shipped: true, steps: { cutting: ['2026-11-02', 0], sewing: ['2026-11-30', 0] } },
] };
const rows = [{ styleId: 'a', jobNo: '1', buyer: 'ONLY' }, { jobNo: '2', buyer: 'ONLY' }, { jobNo: '3', buyer: 'OVS' }, { jobNo: '4', buyer: 'OVS' }, { jobNo: '9', buyer: 'OVS' }, { buyer: 'stock' }];
const got = (step: string, pick: string) => rows.filter((r) => isTa(r, { pick, today, ends: endsOf(d, step) })).map((r) => r.jobNo);

test('ten-day slots and their names', () => {
  assert.deepEqual(['2027-01-01', '2027-01-10', '2027-01-11', '2027-01-20', '2027-01-21', '2027-01-31'].map(slotOf).map(slotName), ["Jan-1st'27", "Jan-1st'27", "Jan-2nd'27", "Jan-2nd'27", "Jan-3rd'27", "Jan-3rd'27"]);
});
test('over: the last day has passed and work is left; today itself is not over', () => {
  assert.deepEqual(got('cutting', OVER), ['1']); assert.deepEqual(got('sewing', OVER), []); assert.deepEqual(got('sewing', '2026-12-3'), ['2']);
});
test('a job without a date is found, a finished or shipped one is not missed there', () => {
  assert.deepEqual(got('cutting', NO_DATE), ['3', '9']);
});
test('a shipment without a T&A date has the date of the buyer', () => { assert.deepEqual(got('exFactory', OVER), ['1', '2', '3']); assert.deepEqual(got('exFactory', NO_DATE), ['9']); });
test('without a step the first open step counts', () => {
  assert.deepEqual(got('', '2026-12-1'), ['1']); assert.deepEqual(got('', '2026-12-3'), ['2']); assert.deepEqual(got('', OVER), ['1']);
});
test('a line with a date of its own keeps to it', () => {
  assert.equal(isTa({ jobNo: '1', taEnd: { end: '2027-02-01', done: false } }, { pick: OVER, today, ends: endsOf(d, 'cutting') }), false);
});
test('choices count jobs, the present slot first and the past ones after it', () => {
  const c = taChoices([...rows, rows[0]], endsOf(d, 'sewing'), today);
  assert.deepEqual([c.over, c.none], [0, 2]); assert.deepEqual(c.slots, [{ slot: '2026-12-3', jobs: 1 }, { slot: '2027-01-1', jobs: 1 }]); assert.deepEqual(c.past, [{ slot: '2026-11-3', jobs: 1 }]);
});
test('it works together with the other filters', () => {
  const f = { ...NO_FILTER, ta: { pick: NO_DATE, today, ends: endsOf(d, 'cutting') } };
  assert.equal(isFiltered(f), true); assert.deepEqual(filterQuality(rows, f).map((r) => r.jobNo), ['3', '9']); assert.deepEqual(choices(rows, f, 'buyer'), ['OVS']);
});
test('work left by the end of its T&A: over first, the coming slots, then without a date', () => {
  const r = (jobNo: string, end: string | null, kg: number) => ({ jobNo, taEnd: { end, done: false }, kg }), rows = [r('A', '2026-12-20', 10), r('A', '2026-12-26', 5), r('B', '2026-12-27', 7), r('C', '2027-01-11', 3), r('D', null, 2), r('E', '2026-12-01', 0)];
  assert.deepEqual(slotBars(rows, (x) => x.kg, '2026-12-27').map((b) => [b.id, b.name, b.kg, b.jobs, b.late]), [['over', 'T&A overdue', 15, 1, true], ['2026-12-3', "Dec-3rd'26", 7, 1, false], ['2027-01-2', "Jan-2nd'27", 3, 1, false], ['none', 'No T&A date', 2, 1, false]]);
});
