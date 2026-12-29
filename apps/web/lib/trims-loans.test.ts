import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReceive, inStockQty, mergeJobs, moveSurplus, surplusLines, shortItems, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { byMerchandiser, giveLoan, lendersOf, loanRows, loanState, ownNeed, returnLoan, sameItem, settleLoan } from './trims-loans';
import { closeAccount, closeJob, readyToClose, reopenJob } from './trims-close';
import { applyDelta, diffStore } from './trims-sync';
import { lotsOf, movesOf } from './trims-lots';

const item = (over: Partial<TrimsItem>): TrimsItem => ({ id: 'a', itemName: 'Zipper - Black', baseName: 'Zipper', colour: 'Black', category: 'ZIPPER', unit: 'PCS', consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER', requiredQty: 0, wastagePct: 0, totalOrderQty: 0, receivedQty: 0, balanceQty: 0, deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'YKK', ...over });
const job = (id: string, merchandiser: string, items: TrimsItem[], over: Partial<TrimsJob> = {}): TrimsJob => ({ id, jobNo: id, buyer: 'ONLY', styleNo: '', itemDescription: '', orderQty: 100, merchandiser, shipmentDate: '2026-12-01', tnaSlot: '', sewingLine: '', requestDate: '', checklistStatus: 'ACCEPTED', presentStatus: 'Ordering Due', items, ...over });
const store = (): StoreData => ({ racks: [], gatePasses: [], movements: [], jobs: [
  job('48460', 'Imran', [item({ totalOrderQty: 100, receivedQty: 100, deliveredQty: 0 })]),
  job('47510', 'Basir', [item({ id: 'z', totalOrderQty: 30, receivedQty: 10, balanceQty: 20 }), item({ id: 't', itemName: 'Thread', baseName: 'Thread', colour: '', unit: 'CONES', category: 'THREAD' })]),
] });
const it = (d: StoreData, j: string, id: string) => d.jobs.find((x) => x.id === j)!.items.find((x) => x.id === id)!;
const ask = { fromJobId: '48460', fromItemId: 'a', toJobId: '47510', toItemId: 'z', qty: 20 };

test('a loan is on both jobs; the lender is not short and the borrower still has to buy', () => {
  const d = giveLoan(store(), ask)!, from = it(d, '48460', 'a'), to = it(d, '47510', 'z');
  assert.deepEqual([inStockQty(from), from.balanceQty, inStockQty(to), to.balanceQty], [80, 0, 30, 20]);
  assert.deepEqual(d.movements.map((m) => [m.jobNo, m.qty, m.party]), [['47510', 20, 'Job 48460'], ['48460', -20, 'Job 47510']]);
  assert.deepEqual(lotsOf(to, movesOf(d.movements, d.jobs[1], to)).map((l) => l.left), [10, 20]);
  assert.equal(giveLoan(d, { ...ask, qty: 81 }), null);
  assert.equal(giveLoan(d, { ...ask, toItemId: 't' }), null); // cones are not pieces
});

test('returned in parts, then settled: the lender has to buy what does not come back', () => {
  let d = giveLoan(store(), ask)!;
  const id = d.loans![0].id;
  d = { ...d, jobs: d.jobs.map((j) => (j.id === '47510' ? applyReceive(j, { z: { receiveQty: 20, qualityStatus: 'PASS' } }, { day: '2026-12-20', challan: 'C1' }).job : j)) };
  d = returnLoan(d, id, 5)!;
  assert.deepEqual([d.loans![0].returnedQty, loanState(d.loans![0]), inStockQty(it(d, '48460', 'a')), inStockQty(it(d, '47510', 'z'))], [5, 'OPEN', 85, 45]);
  assert.equal(returnLoan(d, id, 16), null);
  const s = settleLoan(d, id)!, from = it(s, '48460', 'a'), to = it(s, '47510', 'z');
  assert.deepEqual([from.balanceQty, inStockQty(from), from.loanQty, to.receivedQty, inStockQty(to), to.loanQty], [15, 85, 0, 45, 45, 0]);
  assert.equal(settleLoan(s, id), null);
  assert.equal(loanState(returnLoan(d, id, 15)!.loans![0]), 'RETURNED');
});

test('goods the borrower does not have on its list become an item it has to buy', () => {
  const d = giveLoan(store(), { ...ask, toItemId: undefined, qty: 12 })!, added = d.jobs[1].items.at(-1)!;
  assert.deepEqual([added.totalOrderQty, added.receivedQty, inStockQty(added), shortItems(d.jobs[1]).length], [12, 0, 12, 2]);
});

test('who can lend, what the lender needs itself, and the item it goes onto', () => {
  const d = store(), short = it(d, '47510', 'z');
  assert.deepEqual(lendersOf(d.jobs, d.jobs[1], short).map((l) => [l.job.id, l.stock, l.same, ownNeed(l.item)]), [['48460', 100, true, 100]]);
  assert.equal(sameItem(d.jobs[1], it(d, '48460', 'a'))?.id, 'z');
  const l = giveLoan(d, ask)!;
  assert.equal(giveLoan(l, { fromJobId: '47510', fromItemId: 'z', toJobId: '48460', qty: 5 }), null); // it holds borrowed goods itself
  assert.deepEqual(byMerchandiser(loanRows(l, l.loans![0].day)).map((m) => [m.name, m.given, m.taken]), [['Basir', 0, 1], ['Imran', 1, 0]]);
});

test('a sheet imported while a loan is open leaves the loan and the received quantity alone', () => {
  const d = giveLoan(store(), ask)!, out = { ...it(d, '47510', 'z'), deliveredQty: 30 };
  const [, b] = mergeJobs([d.jobs[0], { ...d.jobs[1], items: [out] }], [job('47510', 'Basir', [item({ totalOrderQty: 30, receivedQty: 10 })], { id: 'x' })]);
  assert.deepEqual([b.items[0].receivedQty, b.items[0].loanQty, inStockQty(b.items[0])], [10, 20, 0]);
});

test('closing: a difference needs its reason, the rest goes to Reuse, and the job can be opened again', () => {
  const d = store();
  d.jobs[0].items[0].deliveredQty = 90;
  const lines = closeAccount(d.jobs[0], d.movements);
  assert.deepEqual([lines[0].issued, lines[0].left, lines[0].rest], [90, 10, 'LEFTOVER']);
  const say = { day: '2026-12-29' }, count = (counted: number, over = {}) => [{ ...lines[0], counted, ...over }];
  assert.equal(closeJob(d, '48460', count(8), say), 'A reason is missing');
  assert.equal(closeJob(d, '48460', count(8, { left: 9, note: 'Lost' }), say), 'The stock of this job has changed. Check it again.');
  const shut = closeJob(d, '48460', count(8, { note: 'Lost' }), say) as StoreData, free = surplusLines(shut.jobs);
  assert.deepEqual([shut.jobs[0].closedAt, shut.movements.map((m) => [m.type, m.qty]), free.map((l) => l.availableQty), shortItems(shut.jobs[0]).length], ['2026-12-29', [['COUNT', -2]], [8], 0]);
  const moved = moveSurplus(shut.jobs, free[0], '47510', 8, 'z');
  assert.deepEqual([moved.jobs[1].items[0].receivedQty, surplusLines(moved.jobs).length, moved.jobs[1].items.length], [18, 0, 2]);
  assert.equal(giveLoan(shut, ask), null);
  const gone = closeJob(d, '48460', count(10, { rest: 'DAMAGE', note: 'Wet' }), say) as StoreData;
  assert.deepEqual([gone.movements[0].type, inStockQty(gone.jobs[0].items[0])], ['DAMAGE', 0]);
  const open = reopenJob(shut, '48460')!;
  assert.deepEqual([open.jobs[0].closedAt, open.jobs[0].items[0].leftoverQty, inStockQty(open.jobs[0].items[0])], [undefined, 0, 8]);
});

test('ready to close: shipped in the ERP; a job the ERP does not know counts by its ship date', () => {
  const j = store().jobs[0];
  assert.deepEqual([readyToClose(j, true, '2026-11-01'), readyToClose(j, false, '2026-12-29'), readyToClose(j, undefined, '2026-12-29'), readyToClose(j, undefined, '2026-11-01'), readyToClose({ ...j, closedAt: '2026-12-02' }, true, '2026-12-29')], [true, false, true, false, false]);
});

test('loans and a closed job reach the other screens', () => {
  const before = store(), after = giveLoan(before, ask)!, change = diffStore(before, after)!;
  assert.deepEqual([change.loans.length, change.jobs.map((j) => j.items[0].loanQty)], [1, [-20, 20]]);
  const seen = applyDelta(before, { revision: 2, canWrite: true, full: false, ...change });
  assert.deepEqual([seen.loans!.length, inStockQty(it(seen, '47510', 'z'))], [1, 30]);
  assert.equal(diffStore(after, settleLoan(after, after.loans![0].id)!)!.loans[0].settledDay !== undefined, true);
});
