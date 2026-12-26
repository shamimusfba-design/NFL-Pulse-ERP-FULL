import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DATE_FORMATS, dateOrder, DEFAULT_FORMATS, fmtDate, fmtDay, fmtTime, setFormats, WEEK_FORMATS } from './format';
import { label, setLabels } from './labels';
import { monthOf, monthText, weekEnd, weekName, weekOf, weekText } from './week';

test('weeks have the number of the T&A report', () => {
  // ship date and week as they stand in the report of the factory
  for (const [d, w] of [['2026-11-16', 47], ['2026-12-23', 52], ['2026-12-28', 53], ['2027-01-11', 3], ['2027-02-01', 6], ['2027-02-20', 8]] as [string, number][]) assert.equal(weekName(d), `W${w}`, d);
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map(weekName), ['W51', 'W52', 'W53', 'W1', 'W1', 'W2']);
});
test('a week runs Sunday to Saturday and is cut at New Year', () => {
  assert.deepEqual(['2026-12-26', '2026-12-27', '2026-12-31', '2027-01-01', '2027-01-03'].map(weekOf), ['2026-12-20', '2026-12-27', '2026-12-27', '2027-01-01', '2027-01-03']);
  assert.deepEqual(['2026-12-20', '2026-12-27', '2027-01-01'].map(weekEnd), ['2026-12-26', '2026-12-31', '2027-01-02']);
  assert.deepEqual([weekText('2026-12-20'), weekText('none'), weekText('none', 'No date'), weekName(null)], ['W52 (20-Dec to 26-Dec)', 'No shipment date', 'No date', '']);
});
test('dates: the standard, the others, and back when nothing fits', () => {
  const d = '2026-12-05T00:00:00';
  assert.deepEqual([fmtDate(d), fmtDay(d), fmtDate(''), fmtDate('soon'), fmtTime('2026-12-25T18:05:00Z')], ['05-Dec-26', '05-Dec', '', 'soon', '26-Dec-26 00:05']);
  assert.deepEqual(DATE_FORMATS.map((f) => { setFormats({ date: f }); return [fmtDate(d), fmtDay(d), dateOrder(fmtDate(d))]; }), [['05-Dec-26', '05-Dec', 20261205], ['05-Dec-2026', '05-Dec', 20261205], ['05 Dec 2026', '05 Dec', 20261205], ['05.12.26', '05.12', 20261205], ['05/12/2026', '05/12', 20261205], ['2026-12-05', '12-05', 20261205]]);
  assert.deepEqual(WEEK_FORMATS.map((week) => { setFormats({ week }); return weekName('2027-01-11'); }), ['W3', 'W03', 'Week 3', '3W']);
  assert.equal(setFormats({ date: 'x' }), true); assert.equal(setFormats(null), false); assert.equal(fmtDate(d), '05-Dec-26');
  assert.ok(dateOrder('05-Jan-27')! > dateOrder('26-Dec-26')!); assert.deepEqual(['ONL 48001', '12-34-56', 'S-1-2', ''].map(dateOrder), [null, null, null, null]);
});
test('own names of labels', () => {
  assert.equal(label('Buyer'), 'Buyer'); assert.equal(setLabels({ Buyer: 'Customer', Job: ' ', x: 3 }), true);
  assert.deepEqual(['Buyer', 'Job', 'toString'].map(label), ['Customer', 'Job', 'toString']); assert.equal(setLabels({ Buyer: 'Customer' }), false); setLabels(null); assert.equal(label('Buyer'), 'Buyer');
});
test('the server knows the same formats', () => {
  const api = readFileSync(new URL('../../api/src/settings/formats.ts', import.meta.url), 'utf8');
  for (const f of [...DATE_FORMATS, ...WEEK_FORMATS]) assert.ok(api.includes(`'${f}'`), f); assert.equal(DEFAULT_FORMATS.date, DATE_FORMATS[0]);
});

test('months of the shipment filters', () => {
  assert.deepEqual(['2026-12-31', '2027-01-01T18:00:00.000Z', '', null, 'soon'].map(monthOf), ['2026-12', '2027-01', 'none', 'none', 'none']);
  assert.deepEqual([monthText('2026-12'), monthText('none'), monthText('none', 'No date')], ['Dec-26', 'No shipment date', 'No date']);
});
