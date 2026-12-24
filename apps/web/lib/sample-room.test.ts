import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ScheduleRow } from '../components/sample/schedule';
import { NO_FILTER } from './quality';
import { buyerTiles, cutLines, daysToMake, leftOf, lineTone, needs, NEEDS, onTime, readyOf, sampleReport, stageTiles, stylesOf, waiting } from './sample-room';

const T = '2026-12-24';
const row = (x: Partial<ScheduleRow> = {}): ScheduleRow => ({ id: 'a', month: '2026-12', category: 'SMS', buyer: 'ONL-JRSY', brand: null, merchandiser: 'Faisal', styleNo: '15400558', types: ['SMS'], color: 'White', coll: null, finish: null, qty: 10, receivedOn: '2026-12-01', dyeClose: null, sewStart: null, sewClose: null, dueOn: '2027-01-20', sewnQty: 0, sewnOn: null, deliveredQty: 0, deliveredOn: null, stage: 'Need cut', place: null, delayReason: null, note: null, delivery: 'PENDING', updatedByName: null, editedAt: null, ...x });
test('what a sample needs', () => {
  const all = (x: Partial<ScheduleRow>) => NEEDS.filter((n) => needs(row(x), n, T));
  assert.deepEqual(all({}), []); assert.deepEqual(all({ dueOn: '2026-12-31' }), ['soon']); assert.deepEqual(all({ dueOn: '2027-01-01' }), []); assert.deepEqual(all({ dueOn: T }), ['soon']);
  assert.deepEqual(all({ delivery: 'LATE', dueOn: '2026-12-20', stage: 'Fabric due' }), ['late', 'wait']); assert.deepEqual(all({ sewnQty: 6, deliveredQty: 4, delivery: 'PARTLY', dueOn: null }), ['ready', 'nodate']);
  assert.deepEqual(all({ delivery: 'CLOSED', stage: 'Approved', dueOn: '2026-12-20', sewnQty: 5 }), []);
  assert.deepEqual([{}, { dueOn: T }, { delivery: 'LATE' }, { delivery: 'CLOSED' }, { delivery: 'CANCELLED' }].map((x) => lineTone(row(x), T)), ['', 'mid', 'due', 'done', '']);
  assert.equal(readyOf(row({ sewnQty: 6, deliveredQty: 4 })), 2); assert.equal(leftOf(row({ delivery: 'CLOSED' })), 0);
});
test('tiles and filters', () => {
  const rows = [row(), row({ color: 'Black', delivery: 'LATE' }), row({ stage: 'Fabric due', buyer: 'OVS', styleNo: 'X' }), row({ stage: 'Approved', delivery: 'CLOSED' })];
  assert.deepEqual(stageTiles(rows).map((t) => [t.name, t.lines, t.styles, t.left, t.late]), [['Fabric due', 1, 1, 10, 0], ['Need cut', 2, 1, 20, 1]]);
  assert.deepEqual(buyerTiles(rows).map((t) => t.name), ['ONL-JRSY', 'OVS']); assert.equal(stylesOf(rows), 2);
  assert.equal(cutLines(rows, { ...NO_FILTER, q: '15400558 sms black' }).length, 1); assert.equal(cutLines(rows, { ...NO_FILTER, week: '2027-01-18' }).length, 4); assert.equal(cutLines(rows, { ...NO_FILTER, line: 'Fabric due' }).length, 1);
});
test('report: on time and days count only what is delivered in full', () => {
  const done = (x: Partial<ScheduleRow>) => row({ deliveredQty: 10, sewnQty: 10, delivery: 'DELIVERED', ...x }), rows = [done({ dueOn: '2026-12-10', deliveredOn: '2026-12-10' }), done({ dueOn: '2026-12-10', deliveredOn: '2026-12-13', delayReason: 'Fabric Delay' }), row({ dueOn: '2026-12-10', deliveredQty: 2, deliveredOn: '2026-12-09', delivery: 'LATE' }), row({ delivery: 'CANCELLED' })];
  assert.equal(onTime(rows), 50); assert.equal(onTime([row()]), null); assert.equal(daysToMake(rows), 10.5);
  const [w] = sampleReport(rows, 'week'); assert.deepEqual([w.id, w.lines, w.qty, w.delivered, w.left, w.late], ['2026-12-07', 3, 30, 22, 8, 1]);
  assert.deepEqual(sampleReport(rows, 'reason').map((r) => [r.id, r.lines]), [['Fabric Delay', 1]]);
});
test('styles that wait for a step outside the sample room', () => {
  assert.deepEqual([{ stage: 'DESIGN' }, { stage: 'PROTO', state: 'PLANNING' }, { stage: 'PROTO', state: 'MAKING' }, { stage: 'DECISION', state: null }].map((r) => waiting(r as any)), ['Design to make', 'Dates to give', null, 'With buyer']);
});
