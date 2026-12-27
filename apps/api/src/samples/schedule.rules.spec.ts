import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrack, deliveryState, orderedLine, planYear, sampleKeys, scheduleLines, trackProblem } from './schedule.rules';

const row = { category: 'sms', buyer: ' ONL  JRSY', styleNo: '15400558', types: ['SMS', 'SMS'], color: 'White', qty: 72, stage: 'Fabric due', sewClose: '2026-09-30', deliveredQty: 90, deliveredOn: '2026-10-01' };
test('lines get a key that survives a second import, also when the same line is written twice', () => {
  const a = scheduleLines([row, row]), b = scheduleLines([{ ...row, stage: 'Sewing ok' }]);
  assert.equal(a.errors.length, 0); assert.notEqual(a.lines[0].rowKey, a.lines[1].rowKey); assert.equal(a.lines[0].rowKey, b.lines[0].rowKey);
  assert.equal(a.lines[0].buyer, 'ONL JRSY'); assert.deepEqual(a.lines[0].types, ['SMS']); assert.equal(a.lines[0].deliveredQty, 72); assert.equal(a.lines[0].dueOn?.toISOString().slice(0, 10), '2026-09-30');
});
test('bad lines are named', () => {
  assert.deepEqual(scheduleLines([{ ...row, qty: 0 }, { ...row, stage: 'x' }, { ...row, styleNo: '' }]).errors, ['Line 1: quantity is missing', 'Line 2: status "x" is not known', 'Line 3: style is missing']);
});
test('delivery state', () => {
  const s = (more: any) => deliveryState({ stage: 'Sewing ok', qty: 10, deliveredQty: 0, dueOn: '2026-10-10', ...more }, '2026-10-10');
  assert.equal(s({}), 'PENDING'); assert.equal(s({ deliveredQty: 4 }), 'PARTLY'); assert.equal(s({ dueOn: '2026-10-09', deliveredQty: 4 }), 'LATE'); assert.equal(s({ deliveredQty: 10, dueOn: '2026-10-01' }), 'DELIVERED'); assert.equal(s({ stage: 'Cancelled' }), 'CANCELLED'); assert.equal(s({ stage: 'Approved', dueOn: '2026-10-01' }), 'CLOSED');
});
test('a sample ordered in the ERP stands in the schedule, once', () => {
  const D = (x: string) => new Date(x), o: any = { id: '1', sampleStyleId: 's', sheetNo: 'SMP-1', buyerName: 'ONLY', subBrand: null, styleNo: '15400558', sampleType: 'SMS', coll: null, status: 'APPROVED', createdAt: D('2026-09-20'), requiredDate: D('2026-10-20'), plannedDelivery: D('2026-10-12'), tna: { Sewing: { s: '2026-10-08', e: '2026-10-10' } }, fabric: null, makeStage: null, sewnQty: 3, sewnOn: null, place: null, delayReason: null, makeNote: null, sentAt: null, sentQty: null, result: null, updatedAt: D('2026-09-20'), colors: [{ color: 'White', qty: 4 }, { color: 'Black', qty: 6 }] };
  const l = orderedLine(o, 'Faisal'); assert.equal(l.month, '2026-10'); assert.equal(l.qty, 10); assert.equal(l.stage, 'Fabric due'); assert.equal(l.color, 'White, Black'); assert.equal(l.sewClose?.toISOString().slice(0, 10), '2026-10-10'); assert.equal(l.deliveredQty, 0);
  const sent = orderedLine({ ...o, sentAt: D('2026-10-11'), sentQty: 9 }, null); assert.equal(sent.deliveredQty, 10); assert.equal(sent.stage, 'Sewing ok'); assert.equal(orderedLine({ ...o, result: 'REVISE' }, null).stage, 'Revised');
  assert.deepEqual(sampleKeys(l), sampleKeys({ month: '2026-10', styleNo: ' 15400558', types: ['sms'] }));
});
test('days of the steps: a person is told what is wrong, a wrong day of the Excel is left out', () => {
  const T = '2026-12-25';
  assert.equal(trackProblem({ fabric: '2026-12-20', printOut: '2026-12-21', printIn: '2026-12-21' }, T), ''); assert.match(trackProblem({ cut: '2026-12-26' }, T), /future/); assert.match(trackProblem({ cut: '2026-02-30' }, T), /not valid/); assert.match(trackProblem({ embIn: '2026-12-20' }, T), /sent to embroidery/); assert.match(trackProblem({ printOut: '2026-12-21', printIn: '2026-12-20' }, T), /before/);
  assert.deepEqual(cleanTrack({ fabric: '2026-12-20', cut: '2027-12-01', printIn: '2026-12-20', printTo: 'x', other: 1 }, T), { fabric: '2026-12-20' }); assert.equal(cleanTrack({}, T), undefined); assert.equal(cleanTrack({ printOut: '2026-12-20', printTo: ' NCL ' }, T)?.printTo, 'NCL');
});
test('a planned day that Excel gave the present year belongs to the next one', () => {
  const D = (x: string) => new Date(x), days = (r: any) => ['dyeClose', 'sewStart', 'sewClose', 'dueOn'].map((k) => r[k]?.toISOString().slice(0, 10) ?? null);
  const l = scheduleLines([{ ...row, receivedOn: '2026-12-17', dyeClose: '2026-12-22', sewStart: '2026-12-25', sewClose: '2026-01-01' }]).lines[0]; assert.deepEqual(days(l), ['2026-12-22', '2026-12-25', '2027-01-01', '2027-01-01']);
  assert.deepEqual(days(planYear({ receivedOn: D('2026-12-19'), dueOn: D('2026-12-12') })), [null, null, null, '2026-12-12']); // a week before its order sheet: that is written so in the sheet
  assert.deepEqual(days(planYear({ receivedOn: null, dueOn: D('2026-01-04') })), [null, null, null, '2026-01-04']); assert.deepEqual(days(planYear({ receivedOn: D('2026-12-19'), dueOn: D('2027-01-04') })), [null, null, null, '2027-01-04']);
});
