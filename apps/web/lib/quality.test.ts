import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byLine, Check, choices, dhuTone, factoryOf, filterQuality, inFactory, followUps, kpis, NO_FILTER, sheetToChecks } from './quality';

let n = 0;
const row = (x: Partial<Check>): Check => ({ id: `c${++n}`, date: '2026-12-24', checkType: 'END_LINE', styleId: 's1', jobNo: '48515', buyer: 'ONLY', styleNo: 'A', ccd: '2027-01-06', merchandiser: 'Imran', color: 'Black', lineId: 'l1', lineName: 'L1', floor: 'NFL · 1', hour: 1, lotQty: null, checkedQty: 200, defectiveQty: 4, totalDefects: 6, defects: [{ name: 'Hole', qty: 6 }], result: null, remarks: null, releasedAt: null, releaseNote: null, releasedByName: null, voidedAt: null, voidReason: null, createdByName: null, ...x });
const LIMITS = { dhu: 4, oql: 4.5 };

test('DHU and OQL never mix, and sums are divided once', () => {
  const rows = [row({}), row({ checkType: 'AUDIT', lineId: null, checkedQty: 50, defectiveQty: 5, totalDefects: 5, result: 'FAIL' })];
  const k = kpis(rows, LIMITS);
  assert.deepEqual([k.dhu, k.oql, k.checked, k.passed, k.audits], [3, 10, 200, 0, 1]); // the factory's own example
  assert.equal(kpis([], LIMITS).dhu, null);
  assert.deepEqual([2.9, 3, 4, null].map((v) => dhuTone(v, 4)), ['done', 'mid', 'due', '']);
});

test('a filter changes the rows, and offers only choices that exist', () => {
  const rows = [row({}), row({ buyer: 'OVS', styleId: 's2', jobNo: '50001', lineId: 'l2', lineName: 'L2', ccd: null })];
  assert.equal(filterQuality(rows, { ...NO_FILTER, week: '2027-01-03' }).length, 1);
  assert.equal(filterQuality(rows, { ...NO_FILTER, month: '2027-01' }).length, filterQuality(rows, { ...NO_FILTER }).filter((r) => r.ccd?.startsWith('2027-01')).length);
  assert.deepEqual(choices(rows, { ...NO_FILTER, buyer: 'OVS' }, 'line'), ['l2']);
  assert.equal(filterQuality(rows, { ...NO_FILTER, q: 'ovs l2' })[0].jobNo, '50001');
  assert.equal(byLine(rows).length, 2);
});

test('the factory is where the pieces are, else where the job is planned', () => {
  assert.deepEqual([{ lineId: 'NCL|1', factory: 'NFL' }, { floor: 'NCL · S-01', factory: 'NFL' }, { lineId: 'cl9x', floor: 'S-01', factory: 'NCL' }, { factory: null }].map(factoryOf), ['NCL', 'NCL', 'NCL', '']);
  const rows = [row({ lineId: 'NFL|A1', floor: 'NFL · Sewing-01' }), row({ lineId: 'NCL|1', floor: 'NCL · S-01' }), row({ lineId: null, floor: null })], ncl = { ...NO_FILTER, factory: 'NCL' };
  assert.deepEqual([filterQuality(rows, ncl).map((r) => r.lineId), choices(rows, ncl, 'floor'), choices(rows, ncl, 'line')], [['NCL|1'], ['NCL · S-01'], ['NCL|1']]);
  assert.deepEqual(inFactory({ ...ncl, buyer: 'ONLY', floor: 'NCL · S-01', line: 'NCL|1' }, 'NFL'), { ...NO_FILTER, factory: 'NFL', buyer: 'ONLY' });
});

test('a line-day at the limit and a failed audit ask for an action; an old open action stays', () => {
  const bad = row({ totalDefects: 8 }), fail = row({ checkType: 'AUDIT', lineId: null, result: 'FAIL' });
  const old = { id: 'a', refKey: 'LINE|2026-11-01|l9', kind: 'LINE' as const, date: '2026-11-01', styleId: null, lineId: 'l9', lineName: 'L9', floor: null, cause: 'x', action: 'y', owner: 'z', dueDate: '2026-11-02', doneAt: null, doneNote: null, doneByName: null };
  assert.deepEqual(followUps([bad, fail, row({ lineId: 'l3' })], [old], LIMITS, '2026-12-24').map((f) => [f.kind, f.state]), [['LINE', 'LATE'], ['LINE', 'NEW'], ['AUDIT', 'NEW']]);
});

test('a sheet: known columns by name, all others are defects', () => {
  const c = sheetToChecks([['Daily quality'], ['Date', 'Job No', 'Line', 'Hour', 'Checked', 'Defective', 'DHU %', 'Hole', 'Oil spot'], ['24.12.26', 48515, 'L1', 2, '1,200', 3, 0.3, 2, 1], [null, null], ['24.12.26', 48515, 'L1', 3, 100, null, 0, null, null]]);
  assert.deepEqual(c[0], { checkType: 'END_LINE', defects: [{ name: 'Hole', qty: 2 }, { name: 'Oil spot', qty: 1 }], date: '2026-12-24', jobNo: '48515', line: 'L1', hour: 2, checkedQty: 1200, defectiveQty: 3 });
  assert.equal(c[1].defectiveQty, 0);
  assert.throws(() => sheetToChecks([['Date', 'Job No', 'Checked', 'Defective'], ['24.12.26', '1', 'x', 0]]), /whole number/);
});
