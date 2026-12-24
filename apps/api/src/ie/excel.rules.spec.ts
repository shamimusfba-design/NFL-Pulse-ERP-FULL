import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { dayOf, readIeWorkbook } from './excel.rules';
import { QCO_DEFAULTS } from './floor.rules';

const book = (sheets: Record<string, any[][]>) => { const wb = XLSX.utils.book_new(); for (const [n, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer; };
const day = (r: any) => r.date.toISOString().slice(0, 10);

test('dates are day first, a month above 12 is no date', () => {
  assert.equal(dayOf('05.12.26')!.toISOString().slice(0, 10), '2026-12-05');
  assert.equal(dayOf('5/12/2026')!.toISOString().slice(0, 10), '2026-12-05');
  assert.equal(dayOf('12/24/2026'), null);
  assert.equal(dayOf('Line A'), null);
});

test('daily MIS: line rows are read, sub totals and empty lines are not', () => {
  const row = (line: string, v: Record<number, any>) => { const r: any[] = Array(50).fill(''); r[1] = line; for (const [k, x] of Object.entries(v)) r[Number(k)] = x; return r; };
  const first = row('A1', { 2: 12.5, 3: 36, 4: 28, 15: 17280, 17: '48299', 20: 0.6, 22: 800, 23: 80, 24: 90, 38: 700, 40: 0.506, 44: 8750 }); first[0] = 'Sewing-01';
  const r = readIeWorkbook(book({ MIS: [['Production Date: 23.12.26'], [''], [''], [''], [''], first, row('A2', {}), row('Sub Total', { 38: 700 })].map((x) => (x.length > 1 ? x : [...x, 'x'])) }), QCO_DEFAULTS);
  assert.equal(r.kind, 'MIS'); assert.equal(r.rows.length, 1); assert.equal(r.skipped, 1);
  const a = r.rows[0]; assert.equal(day(a), '2026-12-23'); assert.equal(a.floorCode, 'Sewing-01'); assert.equal(a.totalOutput, 700); assert.equal(a.targetEfficiencyPct, 60); assert.equal(a.efficiencyPct, 50.6); assert.deepEqual(a.hourlyOutput.slice(0, 3), [80, 90, 0]);
});

test('line people: two rows of one line on one day are added', () => {
  const r = readIeWorkbook(book({ Day: [['Date: 23.12.26'], ['Line', 'Operator Present', 'Helper Present', 'Ironman Present'], ['A1', 20, 4, 2], ['A1', 6, 1, 1], ['B', '', '', ''], ['Total', 26, 5, 3]] }), QCO_DEFAULTS);
  assert.equal(r.kind, 'PEOPLE'); assert.equal(r.rows.length, 1); assert.equal(r.skipped, 1);
  assert.deepEqual([r.rows[0].operatorPresent, r.rows[0].helperPresent, r.rows[0].finishingPresent, r.rows[0].totalPresent], [26, 5, 3, 34]); assert.equal(day(r.rows[0]), '2026-12-23');
});

test('stoppages: the machine list is kept apart as detail', () => {
  const r = readIeWorkbook(book({ 'All NPT': [['Date', 'Line', 'Type'], ['23.12.26', 'a 1', 'Input shortage', '', '', '', 300], ['23.12.26', 'A1', 'Power', '', '', '', 0]], 'Machine Breakdown': [['x'], ['x'], ['x'], ['A1', '23.12.26', 'Hem', 'Flat lock', '', '', '', 5, 10, 15]] }), QCO_DEFAULTS);
  assert.equal(r.kind, 'NPT'); assert.deepEqual(r.rows.map((x) => [x.recordKind, x.lineCode, x.totalMinutes]), [['NPT', 'A1', 300], ['MACHINE_BREAKDOWN', 'A1', 15]]); assert.equal(r.skipped, 1);
});

test('changeover: a missing standard comes from the SMV table', () => {
  const r = readIeWorkbook(book({ QCO: [['Date', 'Line', 'Buyer', 'Job', 'Item', 'SMV', 'Machine', 'Standard', 'Actual'], ['23.12.26', 'K1', 'ONLY', '48299', 'Tee', 10, 22, '', 150]] }), QCO_DEFAULTS);
  assert.equal(r.kind, 'QCO'); assert.equal(r.rows[0].standardMinutes, 100); assert.equal(r.rows[0].lossMinutes, 50);
});

test('any other workbook is refused', () => { assert.throws(() => readIeWorkbook(book({ Sheet1: [['a', 'b'], [1, 2]] }), QCO_DEFAULTS), /not a daily MIS/); });
