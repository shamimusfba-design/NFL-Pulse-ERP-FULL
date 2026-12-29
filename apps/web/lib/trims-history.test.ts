import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIssue, applyReceive, cancelGatePass, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { historyRows, jobSteps, qtyText } from './trims-history';

const item = (over: Partial<TrimsItem>): TrimsItem => ({ id: 'a', itemName: 'Zipper', category: 'ZIPPER', unit: 'PCS', consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER', requiredQty: 0, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, balanceQty: 0, deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'YKK', ...over });
const job: TrimsJob = { id: 'J', jobNo: '48460', buyer: 'ONLY', styleNo: '', itemDescription: '', orderQty: 100, merchandiser: 'Imran', shipmentDate: '', tnaSlot: '', sewingLine: '', requestDate: '2026-12-01', acceptedAt: '2026-12-02', checklistStatus: 'ACCEPTED', presentStatus: 'Ordering Due', items: [item({ receivedQty: 30, openingLots: [{ day: '2026-12-05', qty: 30, ref: '77' }] }), item({ id: 'b', itemName: 'Thread', unit: 'CONES' })] };
const got = applyReceive(job, { a: { receiveQty: 10, qualityStatus: 'PASS' }, b: { receiveQty: 4, qualityStatus: 'PASS' } }, { day: '2026-12-20', challan: 'C1' });
const sent = applyIssue(got.job, { a: 35 }, { line: 'Line 4', receivedBy: 'Rahim', day: '2026-12-21' }, { a: [{ lotId: 'OPENING', qty: 30 }, { lotId: got.movements.at(-1)!.id, qty: 5 }] });
const data: StoreData = { jobs: [sent.job], racks: [], gatePasses: [sent.pass!], movements: [...sent.movements, ...got.movements] };

test('receipts hold the Excel ones too, deliveries stand once per gate pass, and nothing is lost in All', () => {
  assert.deepEqual(historyRows(data, 'RECEIPT').map((r) => [r.day, r.itemName, r.qty, r.ref]).sort(), [['2026-12-05', 'Zipper', 30, '77'], ['2026-12-20', 'Thread', 4, 'C1'], ['2026-12-20', 'Zipper', 10, 'C1']]);
  assert.deepEqual(historyRows(data, 'DELIVERY').map((r) => [r.day, r.qty, r.receiver]), [['2026-12-21', 35, 'Line 4 · Rahim']]);
  assert.deepEqual(historyRows(data, 'ALL', '2026-12-21').map((r) => r.qty), [-35]);
  const undone = cancelGatePass(data, sent.pass!.no, 'Wrong job')!;
  assert.deepEqual([historyRows(undone, 'DELIVERY').length, historyRows(undone, 'ALL').length], [0, 5]);
});

test('quantities are added inside a unit only', () => assert.equal(qtyText([{ qty: 1000, unit: 'PCS' }, { qty: 200, unit: 'PCS' }, { qty: 40, unit: 'CONES' }]), '1,200 PCS · 40 CONES'));

test('the steps of a job stand in their order', () => {
  assert.deepEqual(jobSteps(data, data.jobs[0], [{ itemId: 'a', day: '2026-12-03', supplier: 'YKK' }]).map((s) => [s.what, s.day, s.rows.length]), [['REQUISITION', '2026-12-01', 2], ['ACCEPTED', '2026-12-02', 2], ['ORDERED', '2026-12-03', 1], ['OPENING', '2026-12-05', 1], ['RECEIVE', '2026-12-20', 2], ['ISSUE', '2026-12-21', 1]]);
});
