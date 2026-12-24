import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecord, subcontractView } from './planning-records.controller';

test('a subcontract work order keeps what was typed and refuses missing or impossible values', () => {
  const ok = { workOrderNo: 'wo-1', vendorName: 'Printer A', sentQty: '500', receivedQty: 200, sentDate: '2026-12-01' };
  const { key, data } = buildRecord('SUBCONTRACT', ok, 's1');
  assert.equal(key, 'WO-1');
  assert.equal(data.sentQty, 500);
  assert.equal(data.expectedReturnDate, '');
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, vendorName: '' }, 's1'), /Vendor is required/);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, sentQty: 0 }, 's1'), /more than 0/);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, receivedQty: 501 }, 's1'), /more than sent/);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, sentDate: '01/12/2026' }, 's1'), /not a valid date/);
});

test('work order status follows balance and return date', () => {
  const d = { sentQty: 100, receivedQty: 0, rejectQty: 0, expectedReturnDate: '2026-12-10' };
  assert.equal(subcontractView(d, '2026-12-09').status, 'SENT_TO_VENDOR');
  assert.equal(subcontractView(d, '2026-12-11').status, 'DELAYED');
  assert.equal(subcontractView({ ...d, receivedQty: 40 }, '2026-12-09').status, 'IN_PROGRESS');
  assert.deepEqual([subcontractView({ ...d, receivedQty: 95, rejectQty: 5 }, '2026-12-11')].map((x) => [x.status, x.balanceQty]), [['COMPLETED', 0]]);
});

test('sample plans are kept per style and sample type; a meeting needs a decision', () => {
  assert.equal(buildRecord('SAMPLE_PLAN', { sampleType: 'PP Sample' }, 's1').key, 's1|PP SAMPLE');
  assert.throws(() => buildRecord('SHIPMENT_MEETING', { bottleneck: 'x' }, 's1'), /Decision is required/);
});
