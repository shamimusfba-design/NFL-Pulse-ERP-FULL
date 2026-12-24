import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecord } from './planning-records.controller';
import { joinSubcontract } from './subcontract';

test('a subcontract work order keeps what was typed and refuses missing or impossible values', () => {
  const ok = { workOrderNo: 'wo-1', vendorName: 'Washer A', processType: 'WASH', sentQty: '500', receivedQty: 200, sentDate: '2026-12-01' };
  const { key, data } = buildRecord('SUBCONTRACT', ok, 's1');
  assert.equal(key, 'WO-1');
  assert.equal(data.sentQty, 500);
  assert.equal(data.expectedReturnDate, '');
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, vendorName: '' }, 's1'), /Vendor is required/);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, sentQty: 0 }, 's1'), /more than 0/);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, receivedQty: 501 }, 's1'), /more than sent/);
  assert.equal('sentQty' in buildRecord('SUBCONTRACT', { ...ok, processType: 'PRINTING', orderQty: 500 }, 's1').data, false);
  assert.throws(() => buildRecord('SUBCONTRACT', { ...ok, sentDate: '01/12/2026' }, 's1'), /not a valid date/);
});

const wo = (more = {}) => ({ styleId: 's1', workOrderNo: 'WO-1', vendorName: 'Printer A', processType: 'PRINTING', orderQty: 100, sentDate: '2026-12-01', expectedReturnDate: '2026-12-10', ...more });
const mv = (process: string, qty: number, more = {}) => ({ styleId: 's1', process, party: 'PRINTER-A', qty, rejectQty: 0, date: '2026-12-02', ...more });

test('a work order takes its pieces from the challans, and its status from the balance and the return date', () => {
  const status = (moves: any[], day: string) => joinSubcontract([wo()], moves, day).map((r) => [r.status, r.sentQty, r.balanceQty, r.toSendQty])[0];
  assert.deepEqual(status([], '2026-12-05'), ['NOT_SENT', 0, 0, 100]);
  assert.deepEqual(status([mv('PRINT_SEND', 60)], '2026-12-05'), ['SENT_TO_VENDOR', 60, 60, 40]);
  assert.deepEqual(status([mv('PRINT_SEND', 100), mv('PRINT_RECEIVE', 40)], '2026-12-05'), ['IN_PROGRESS', 100, 60, 0]);
  assert.deepEqual(status([mv('PRINT_SEND', 100), mv('PRINT_RECEIVE', 40)], '2026-12-11'), ['DELAYED', 100, 60, 0]);
  assert.deepEqual(status([mv('PRINT_SEND', 100), mv('PRINT_RECEIVE', 95, { rejectQty: 5 })], '2026-12-11'), ['COMPLETED', 100, 0, 0]);
  assert.deepEqual(status([mv('PRINT_SEND', 100), mv('PRINT_SEND', -100)], '2026-12-05'), ['NOT_SENT', 0, 0, 100]); // a reversed challan
});

test('two work orders of one supplier share the pieces; other suppliers and processes stay apart', () => {
  const rows = joinSubcontract([wo({ workOrderNo: 'WO-2', sentDate: '2026-12-05' }), wo()], [mv('PRINT_SEND', 130), mv('PRINT_RECEIVE', 110), mv('PRINT_SEND', 7, { party: 'Other' }), mv('EMB_SEND', 9)], '2026-12-06');
  assert.deepEqual(rows.map((r) => [r.workOrderNo, r.vendorName, r.processType, r.sentQty, r.receivedQty]), [['WO-1', 'Printer A', 'PRINTING', 100, 100], ['WO-2', 'Printer A', 'PRINTING', 30, 10], [null, 'Other', 'PRINTING', 7, 0], [null, 'PRINTER-A', 'EMBROIDERY', 9, 0]]);
  assert.equal(rows[2].status, 'NO_WORK_ORDER');
});

test('processes without floor challans keep typed quantities', () => {
  const [r] = joinSubcontract([wo({ processType: 'WASH', sentQty: 80, receivedQty: 30 })], [], '2026-12-05');
  assert.deepEqual([r.sentQty, r.balanceQty, r.status], [80, 50, 'IN_PROGRESS']);
});

test('sample plans are kept per style and sample type; a meeting needs a decision', () => {
  assert.equal(buildRecord('SAMPLE_PLAN', { sampleType: 'PP Sample' }, 's1').key, 's1|PP SAMPLE');
  assert.throws(() => buildRecord('SHIPMENT_MEETING', { bottleneck: 'x' }, 's1'), /Decision is required/);
});
