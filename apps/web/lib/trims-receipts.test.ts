import test from 'node:test';
import assert from 'node:assert/strict';
import { applyIssue, applyReceive, type TrimsItem, type TrimsJob } from './trims-store';
import { leftBefore, lotsOf, movesOf } from './trims-lots';

const item = { id: 'i', itemName: 'Main Label', category: 'LABEL', unit: 'PCS', requiredQty: 100, totalOrderQty: 105, receivedQty: 0, deliveredQty: 0, balanceQty: 105, qualityStatus: 'PASS', supplierName: 'S', rackNo: '', shelfNo: '' } as unknown as TrimsItem;
const job = { id: 'J', jobNo: '1', buyer: 'ONLY', styleNo: 'S', orderQty: 100, sewingLine: 'L1', checklistStatus: 'ACCEPTED', items: [item] } as unknown as TrimsJob;
const slip = { day: '2026-12-20', challan: 'TOP' };

test('an item that came three times is three receipts, each with its own day and challan', () => {
  const r = applyReceive(job, { i: { receiveQty: 0, qualityStatus: 'PASS', receipts: [{ qty: 50, day: '2026-12-10', challan: 'A' }, { qty: 40, day: '2026-12-02', challan: 'B' }, { qty: 20, day: '2026-12-20', challan: 'TOP' }, { qty: 0, day: '2026-12-20', challan: '' }] } }, slip);
  const [it] = r.job.items;
  assert.deepEqual([it.receivedQty, it.balanceQty, it.lastUpdated], [110, 0, '2026-12-20']);
  const lots = lotsOf(it, movesOf(r.movements, r.job, it));
  assert.deepEqual(lots.map((l) => [l.no, l.day, l.ref, l.received]), [[1, '2026-12-02', 'B', 40], [2, '2026-12-10', 'A', 50], [3, '2026-12-20', 'TOP', 20]]);
});

test('one receipt still takes the day and the challan of the slip', () => {
  const r = applyReceive(job, { i: { receiveQty: 5, qualityStatus: 'PASS' } }, slip);
  assert.deepEqual(r.movements.map((m) => [m.qty, m.day, m.ref]), [[5, '2026-12-20', 'TOP']]);
});

test('an issue carries its own day, on the gate pass and in the ledger', () => {
  const got = applyReceive(job, { i: { receiveQty: 60, qualityStatus: 'PASS' } }, slip).job;
  const now = new Date(2026, 11, 26, 9, 30, 0);
  const r = applyIssue(got, { i: 10 }, { line: 'L1', receivedBy: '', day: '2026-12-24', now });
  assert.equal(r.movements[0].day, '2026-12-24');
  assert.equal(new Date(r.pass!.issuedAt).getDate(), 24);
  assert.match(r.pass!.no, /^GP-1-261224-093000$/);
  assert.equal(applyIssue(got, { i: 10 }, { line: 'L1', receivedBy: '', now }).movements[0].day, '2026-12-26');
});

test('goods cannot leave before the day they came', () => {
  const r = applyReceive(job, { i: { receiveQty: 60, qualityStatus: 'PASS' } }, slip), [it] = r.job.items, lots = lotsOf(it, movesOf(r.movements, r.job, it));
  assert.equal(leftBefore(lots, { [lots[0].id]: '5' }, '2026-12-19'), true);
  assert.equal(leftBefore(lots, { [lots[0].id]: '5' }, '2026-12-20'), false);
  assert.equal(leftBefore(lots, {}, '2026-12-19'), false);
});
