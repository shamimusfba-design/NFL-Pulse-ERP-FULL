import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIssue, applyLineReturn, applyReceive, inStockQty, mergeJobs, moveSurplus, returnToSupplier, surplusLines, withQty, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { cancelMovement, moveReceipt, takeBackImport, withHistory } from './trims-correct';
import { historyRows } from './trims-history';
import { applyDelta, diffStore } from './trims-sync';
import { lotsOf, movesOf } from './trims-lots';

const item = (over: Partial<TrimsItem> = {}): TrimsItem => withQty({ id: 'a', itemName: 'Zipper - Black', baseName: 'Zipper', colour: 'Black', category: 'ZIPPER', unit: 'PCS', consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER', requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, balanceQty: 0, deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'YKK', ...over }, over.receivedQty ?? 0, over.deliveredQty ?? 0);
const job = (id: string, items = [item()], over: Partial<TrimsJob> = {}): TrimsJob => ({ id, jobNo: id, buyer: 'ONLY', styleNo: '', itemDescription: '', orderQty: 100, merchandiser: '', shipmentDate: '2026-12-01', tnaSlot: '', sewingLine: '', requestDate: '', checklistStatus: 'ACCEPTED', presentStatus: 'Ordering Due', items, ...over });
const store = (...jobs: TrimsJob[]): StoreData => ({ racks: [], gatePasses: [], movements: [], jobs });
const it = (d: StoreData, j: string, id = 'a') => d.jobs.find((x) => x.id === j)!.items.find((x) => x.id === id)!;
const on = (d: StoreData, id: string, fn: (j: TrimsJob) => { job: TrimsJob; movements: StoreData['movements']; pass?: StoreData['gatePasses'][number] | null }): StoreData => { const r = fn(d.jobs.find((j) => j.id === id)!); return { ...d, jobs: d.jobs.map((j) => (j.id === id ? r.job : j)), movements: [...r.movements, ...d.movements], gatePasses: r.pass ? [r.pass, ...d.gatePasses] : d.gatePasses }; };
const receive = (d: StoreData, id: string, qty: number, day = '2026-12-10') => on(d, id, (j) => applyReceive(j, { a: { receiveQty: qty, qualityStatus: 'PASS' } }, { day, challan: `C${qty}` }));
const ok = (r: StoreData | string): StoreData => { if (typeof r === 'string') throw new Error(r); return r; };

test('a wrong receipt is taken back: the stock is right, both lines stay, and it cannot be done twice', () => {
  let d = receive(receive(store(job('1')), '1', 40, '2026-12-08'), '1', 500);
  const wrong = d.movements[0];
  d = ok(cancelMovement(d, wrong.id, 'Typed 500 for 50'));
  assert.deepEqual([it(d, '1').receivedQty, it(d, '1').balanceQty, it(d, '1').lastUpdated], [40, 60, '2026-12-08']);
  assert.deepEqual(d.movements.map((m) => [m.type, m.qty, m.note]), [['REVERSAL', -500, 'Typed 500 for 50'], ['RECEIVE', 500, undefined], ['RECEIVE', 40, undefined]]);
  assert.deepEqual(lotsOf(it(d, '1'), movesOf(d.movements, d.jobs[0], it(d, '1'))).map((l) => [l.received, l.left]), [[40, 40]]);
  assert.match(cancelMovement(d, wrong.id, 'x') as string, /already cancelled/);
  assert.deepEqual(historyRows(d, 'RECEIPT').map((r) => r.qty), [40]);
  assert.deepEqual(historyRows(d, 'ALL').map((r) => [r.type, r.cancelled ?? false]).sort(), [['RECEIVE', false], ['RECEIVE', true], ['REVERSAL', false]]);
});

test('goods that were issued: the issue is cancelled first, then the receipt', () => {
  let d = receive(store(job('1')), '1', 50);
  const receipt = d.movements[0].id;
  d = on(d, '1', (j) => applyIssue(j, { a: 20 }, { line: 'L1', receivedBy: '' }, { a: [{ lotId: receipt, qty: 20 }] }));
  assert.match(cancelMovement(d, receipt, 'x') as string, /Cancel its issue/);
  d = ok(cancelMovement(d, d.movements[0].id, 'Wrong line'));
  assert.equal(d.gatePasses[0].cancelReason, 'Wrong line');
  d = ok(cancelMovement(d, receipt, 'Wrong challan'));
  assert.deepEqual([it(d, '1').receivedQty, it(d, '1').deliveredQty, inStockQty(it(d, '1'))], [0, 0, 0]);
});

test('a return from the line and a return to the supplier are taken back', () => {
  let d = on(receive(store(job('1')), '1', 50), '1', (j) => applyIssue(j, { a: 50 }, { line: 'L1', receivedBy: '' }));
  d = on(d, '1', (j) => applyLineReturn(j, { a: 10 }, { line: 'L1', note: '' }));
  d = ok(cancelMovement(d, d.movements[0].id, 'x'));
  assert.deepEqual([it(d, '1').deliveredQty, it(d, '1').leftoverQty, inStockQty(it(d, '1'))], [50, 0, 0]);
  let f = on(receive(store(job('1')), '1', 30), '1', (j) => applyReceive(j, { a: { receiveQty: 0, qualityStatus: 'FAIL', failRemarks: 'Colour' } }, { day: '', challan: '' }));
  f = on(f, '1', (j) => returnToSupplier(j, 'a'));
  f = ok(cancelMovement(f, f.movements[0].id, 'Not sent'));
  assert.deepEqual([it(f, '1').receivedQty, it(f, '1').qualityStatus, it(f, '1').failRemarks], [30, 'FAIL', 'Colour']);
});

test('a receipt on the wrong job goes to the right one, with its day and challan', () => {
  let d = receive(store(job('1'), job('2', [item({ id: 'z' }), item({ id: 'y', itemName: 'Button', baseName: 'Button', colour: '' })])), '1', 30);
  const id = d.movements[0].id;
  const moved = ok(moveReceipt(d, id, '2', undefined, 'Job 2 goods'));
  assert.deepEqual([it(moved, '1').receivedQty, it(moved, '2', 'z').receivedQty], [0, 30]);
  assert.deepEqual(moved.movements.slice(0, 2).map((m) => [m.type, m.jobNo, m.qty, m.ref, m.day, m.party, m.note]), [
    ['RECEIVE', '2', 30, 'C30', '2026-12-10', 'YKK', 'Moved from job 1: Job 2 goods'], ['REVERSAL', '1', -30, 'C30', moved.movements[1].day, 'Job 2', 'Job 2 goods']]);
  assert.equal(it(ok(moveReceipt(d, id, '2', 'y', 'x')), '2', 'y').receivedQty, 30);
  assert.equal(ok(moveReceipt(d, id, '2', '', 'x')).jobs[1].items.length, 3);
  assert.equal(moveReceipt(d, id, '1', 'a', 'x'), 'Choose another item.');
  d = { ...d, jobs: d.jobs.map((j) => (j.id === '2' ? { ...j, closedAt: '2026-12-11' } : j)) };
  assert.match(moveReceipt(d, id, '2', undefined, 'x') as string, /is closed/);
});

test('goods reused in the wrong job go back and are free again', () => {
  const d0 = store(job('1', [item({ receivedQty: 100, deliveredQty: 90, leftoverQty: 10 })]), job('2', [item({ id: 'z' })]));
  const r = moveSurplus(d0.jobs, surplusLines(d0.jobs)[0], '2', 10, 'z'), d = { ...d0, jobs: r.jobs, movements: r.movements };
  for (const m of d.movements) {
    const back = ok(cancelMovement(d, m.id, 'x'));
    assert.deepEqual([inStockQty(it(back, '1')), surplusLines(back.jobs).map((l) => l.availableQty), it(back, '2', 'z').receivedQty], [10, [10], 0]);
    assert.match(cancelMovement(back, r.movements[0].id, 'x') as string, /already/);
  }
});

test('a changed figure leaves its old value; filling in a blank does not', () => {
  const d = store(job('1', [item({ colour: 'Black' })], { shipmentDate: '' })), next = { ...d, jobs: [job('1', [item({ itemName: 'Zipper - Navy', colour: 'Navy', totalOrderQty: 120 }), item({ id: 'b', itemName: 'Tape' })], { orderQty: 110, shipmentDate: '2027-01-02' })] };
  const h = withHistory(d, next, 'CHANGE', { reason: 'Buyer changed' }, 'Rahim');
  assert.deepEqual(h.edits!.map((e) => [e.field, e.from, e.to, e.reason, e.by]), [['Order pcs', '100', '110'], ['Colour', 'Black', 'Navy'], ['Required', '100', '120'], ['Item', '', 'Added']].map((x) => [...x, 'Buyer changed', 'Rahim']));
  assert.equal(diffStore(d, h)!.edits.length, 4);
  assert.deepEqual(withHistory(d, { ...d, jobs: [] }).edits!.map((e) => [e.jobNo, e.to]), [['1', 'Deleted']]);
});

test('an import is taken back; what was worked on since stays and is named', () => {
  const old = store(job('1', [item({ receivedQty: 10 }), item({ id: 'b', itemName: 'Button', baseName: 'Button', colour: '' })]), job('9'));
  const file = [job('1', [item({ receivedQty: 70 }), item({ id: 'x', itemName: 'Tape', baseName: 'Tape', colour: '' })]), job('5'), job('6')];
  let d = withHistory(old, { ...old, jobs: mergeJobs(old.jobs, file) }, 'IMPORT', { file: 'wrong.xlsx' }, 'Rahim');
  assert.deepEqual([d.imports![0].newJobs, d.imports![0].changedJobs, it(d, '1').receivedQty], [2, 1, 70]);
  assert.equal(diffStore(old, d, 'IMPORT')!.imported!.file, 'wrong.xlsx');
  d = { ...receive(d, '6', 5), imports: d.imports!.map((i) => ({ ...i, at: '2026-01-01T00:00:00.000Z' })) };
  const back = takeBackImport(d, d.imports![0].id, d.imports![0].jobs!, 'Wrong file', 'Rahim');
  assert.deepEqual(back.jobs.map((j) => [j.id, j.items.map((x) => `${x.id}${x.receivedQty}`).join()]), [['1', 'a10,b0'], ['9', 'a0'], ['6', 'a5']]);
  assert.deepEqual([back.imports![0].kept, back.imports![0].reason, back.edits![0].to], [['Job 6 Zipper - Black'], 'Wrong file', 'Taken back, 1 kept']);
  assert.deepEqual(diffStore(d, back, 'IMPORT')!.takeBack, { id: d.imports![0].id, reason: 'Wrong file', kept: ['Job 6 Zipper - Black'] });
  assert.equal(takeBackImport(back, d.imports![0].id, [], 'x'), back);
});

test('corrections reach another screen', () => {
  const d = applyDelta(store(job('1')), { revision: 2, canWrite: true, full: false, jobs: [], deletedJobIds: [], racks: [], gatePasses: [], movements: [], edits: [{ id: 'e', at: '', jobNo: '1', buyer: 'ONLY', itemName: '', field: 'Buyer', from: 'A', to: 'B' }], imports: [{ id: 'i', at: '', file: 'f', newJobs: 1, changedJobs: 0 }] });
  assert.deepEqual([d.edits!.length, d.imports!.length], [1, 1]);
});
