import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIssue, applyReceive, cancelGatePass, deliverAll, inStockQty, mergeJobs, setOpeningLots, type Movement, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { OPENING, isLocked, lastUpdate, ledgerOf, lotName, lotsOf, movesOf, oldestFirst, typeLot } from './trims-lots';
import { lotsOfCell } from './trims-workbook-parser';
import { wireJob, wireMovement } from './trims-sync';

const item = (over: Partial<TrimsItem> = {}): TrimsItem => ({
  id: 'i1', itemName: 'Sewing Thread - Black', category: 'THREAD', unit: 'CONES', consumption: 1, consumptionUnit: '', consumptionSource: 'MERCHANDISER',
  requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, balanceQty: 100, deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PASS', supplierName: 'S', ...over,
});
const job = (it: TrimsItem): TrimsJob => ({
  id: 'j1', jobNo: '50001', buyer: 'NAME IT', styleNo: 'S', itemDescription: '', orderQty: 10, merchandiser: 'M', shipmentDate: '2026-12-30', tnaSlot: '', sewingLine: '', requestDate: '',
  checklistStatus: 'ACCEPTED', presentStatus: 'Ordering Due', items: [it],
});
/** The store after thread came in three lots of 30, 30 and 40. */
const receive = (d: StoreData, day: string, receiveQty: number, challan: string): StoreData => {
  const r = applyReceive(d.jobs[0], { i1: { receiveQty, qualityStatus: 'PASS' } }, { day, challan });
  return { ...d, jobs: [r.job], movements: [...r.movements, ...d.movements] };
};
const empty = (it = item()): StoreData => ({ jobs: [job(it)], racks: [], gatePasses: [], movements: [] });
const three = (it?: TrimsItem) => receive(receive(receive(empty(it), '2026-12-01', 30, 'C1'), '2026-12-08', 30, 'C2'), '2026-12-15', 40, 'C3');
const issue = (d: StoreData, plan: { lotId: string; qty: number }[], now = new Date(2026, 11, 20, 10, 0, 0)): StoreData => {
  const r = applyIssue(d.jobs[0], { i1: plan.reduce((n, p) => n + p.qty, 0) }, { line: 'L1', receivedBy: '', now }, { i1: plan });
  return { ...d, jobs: [r.job], gatePasses: [r.pass!, ...d.gatePasses], movements: [...r.movements, ...d.movements] };
};
const lots = (d: StoreData) => lotsOf(d.jobs[0].items[0], movesOf(d.movements, d.jobs[0], d.jobs[0].items[0]));
const left = (d: StoreData) => lots(d).map((l) => [l.day, l.ref, l.received, l.left]);
const ledger = (d: StoreData) => ledgerOf(d.jobs[0].items[0], movesOf(d.movements, d.jobs[0], d.jobs[0].items[0]));

test('an item shows what came on which date, and a quantity is taken from the oldest', () => {
  const d = three();
  assert.deepEqual(left(d), [['2026-12-01', 'C1', 30, 30], ['2026-12-08', 'C2', 30, 30], ['2026-12-15', 'C3', 40, 40]]);
  const plan = oldestFirst(lots(d), 45);
  assert.deepEqual(plan.map((p) => p.qty), [30, 15]);
  assert.deepEqual(left(issue(d, plan)).map((l) => l[3]), [0, 15, 40]);
});

test('goods taken from a newer receipt stay counted there, and a cancelled gate pass gives them back to it', () => {
  const d = three(), [, , c] = lots(d);
  const out = issue(d, [{ lotId: c.id, qty: 25 }]);
  assert.deepEqual(left(out).map((l) => l[3]), [30, 30, 15]);
  assert.deepEqual(left(cancelGatePass(out, out.gatePasses[0].no, 'Wrong line')!).map((l) => l[3]), [30, 30, 40]);
});

test('stock from the workbook has no date and counts as the oldest', () => {
  const d = three(item({ receivedQty: 12, deliveredQty: 2 }));
  assert.deepEqual(left(d)[0], ['', '', 10, 10]);
  assert.equal(lots(d)[0].id, OPENING);
  assert.equal(oldestFirst(lots(d), 5)[0].lotId, OPENING);
});

test('what left without naming a receipt is counted from the oldest', () => {
  const d = three();
  const r = deliverAll({ ...d, jobs: d.jobs }, d.jobs);
  assert.deepEqual(left(r).map((l) => l[3]), [0, 0, 0]);
  const move = { ...d.movements[0], id: 'x', type: 'ISSUE', qty: -40, ref: 'GP', lotId: undefined } as Movement;
  const old = { ...d, jobs: [job({ ...d.jobs[0].items[0], deliveredQty: 40 })], movements: [move, ...d.movements] };
  assert.deepEqual(left(old).map((l) => l[3]), [0, 20, 40]);
});

test('the receipts always add up to the stock, also after a workbook changed a quantity', () => {
  for (const receivedQty of [70, 100, 130]) {
    const d = three(), changed = { ...d, jobs: [job({ ...d.jobs[0].items[0], receivedQty })] };
    assert.equal(lots(changed).reduce((n, l) => n + l.left, 0), inStockQty(changed.jobs[0].items[0]));
    assert.equal(ledger(changed).at(-1)!.balance, receivedQty);
  }
});

test('the bin card has one line per entry with the balance, one line for a gate pass over two receipts', () => {
  const d = three(), out = issue(d, oldestFirst(lots(d), 45));
  assert.deepEqual(ledger(out).map((l) => [l.type, l.inQty, l.outQty, l.balance]), [['RECEIVE', 30, 0, 30], ['RECEIVE', 30, 0, 60], ['RECEIVE', 40, 0, 100], ['ISSUE', 0, 45, 55]]);
  assert.equal(lastUpdate(out.jobs[0].items, out.movements), '2026-12-20');
});

test('the receipt of an issue goes to the server', () => {
  const d = three(), out = issue(d, oldestFirst(lots(d), 45));
  assert.deepEqual(out.movements.slice(0, 2).map((m) => wireMovement(m).lotId).sort(), lots(d).slice(0, 2).map((l) => l.id).sort());
});

test('goods that came in three lots are the 1st, 2nd and 3rd lot, and a newer one opens when the older are taken', () => {
  const list = lots(three());
  assert.deepEqual(list.map((l) => lotName(l.no)), ['1st lot', '2nd lot', '3rd lot']);
  assert.deepEqual([11, 12, 13, 21, 22, 23, 4].map(lotName), ['11th lot', '12th lot', '13th lot', '21st lot', '22nd lot', '23rd lot', '4th lot']);
  const [a, b, c] = list;
  assert.deepEqual(list.map((l) => isLocked(list, {}, l)), [false, true, true]);
  let typed = typeLot(list, {}, a, '30');
  assert.deepEqual([isLocked(list, typed, b), isLocked(list, typed, c)], [false, true]);
  typed = typeLot(list, typed, b, '10');
  assert.deepEqual(typed, { [a.id]: '30', [b.id]: '10' });
  assert.deepEqual(typeLot(list, typed, a, '20'), { [a.id]: '20' });
  const after = lots(issue(three(), [{ lotId: a.id, qty: 30 }]));
  assert.deepEqual(after.map((l) => isLocked(after, {}, l)), [false, false, true]);
});

test('the lots of the workbook stock count as lots, with a date once the store writes it', () => {
  const file = item({ receivedQty: 60, openingLots: [{ qty: 40 }, { qty: 20 }] });
  const d = receive(empty(file), '2026-12-15', 40, 'C3');
  assert.deepEqual(left(d), [['', '', 40, 40], ['', '', 20, 20], ['2026-12-15', 'C3', 40, 40]]);
  const out = issue(d, oldestFirst(lots(d), 50));
  assert.deepEqual(left(out).map((l) => l[3]), [0, 10, 40]);
  // Written anew after goods left: what left still counts from the oldest.
  const r = setOpeningLots(out.jobs[0], 'i1', [{ day: '2026-12-20', qty: 15 }, { day: '2026-11-02', qty: 45, ref: 'C1' }]);
  assert.deepEqual(left({ ...out, jobs: [r.job] }), [['2026-11-02', 'C1', 45, 0], ['2026-12-15', 'C3', 40, 40], ['2026-12-20', '', 15, 10]]);
  assert.deepEqual(ledger(d).map((l) => [l.inQty, l.balance]), [[40, 40], [20, 60], [40, 100]]);
  assert.deepEqual(wireJob(r.job).items[0].openingLots, [{ day: '2026-11-02', qty: 45, ref: 'C1' }, { day: '2026-12-20', qty: 15 }]);
});

test('goods entered in the ERP that the workbook counts too are one lot', () => {
  const d = receive(empty(item({ receivedQty: 60 })), '2026-12-15', 40, 'C3');
  const again = { ...d, jobs: mergeJobs(d.jobs, [job(item({ receivedQty: 100, openingLots: [{ qty: 60 }, { qty: 40 }] }))]) };
  assert.deepEqual(left(again), [['', '', 60, 60], ['2026-12-15', 'C3', 40, 40]]);
});

test('a workbook read again keeps the dates of the store and adds what came since', () => {
  const dated = setOpeningLots(job(item({ receivedQty: 100 })), 'i1', [{ day: '2026-11-02', qty: 30 }, { day: '2026-11-09', qty: 70 }]).job;
  const merged = (it: Partial<TrimsItem>) => mergeJobs([dated], [job(item(it))])[0].items[0].openingLots;
  assert.deepEqual(merged({ receivedQty: 100 }), [{ day: '2026-11-02', qty: 30 }, { day: '2026-11-09', qty: 70 }]);
  assert.deepEqual(merged({ receivedQty: 100, openingLots: [{ qty: 30 }, { qty: 70 }] }), [{ day: '2026-11-02', qty: 30 }, { day: '2026-11-09', qty: 70 }]);
  assert.deepEqual(merged({ receivedQty: 125 }), [{ day: '2026-11-02', qty: 30 }, { day: '2026-11-09', qty: 70 }, { qty: 25 }]);
  assert.deepEqual(merged({ receivedQty: 125, openingLots: [{ qty: 30 }, { qty: 70 }, { qty: 25 }] })?.map((l) => l.day), ['2026-11-02', '2026-11-09', undefined]);
});

test('a received cell that adds up arrivals gives a lot for each', () => {
  assert.deepEqual(lotsOfCell('2754+600', '3345', 3354, ''), [{ qty: 2754 }, { qty: 600 }]);
  assert.deepEqual(lotsOfCell('2754+600', '3345', 3354, '2026-11-02'), [{ qty: 2754 }, { qty: 600 }]);
  assert.equal(lotsOfCell('3218+32', '3218+32', 3250, ''), undefined);
  assert.equal(lotsOfCell('386*12', '386*12', 4632, ''), undefined);
  assert.equal(lotsOfCell('2754+600', '3345', 3000, ''), undefined);
  assert.deepEqual(lotsOfCell('', '100', 100, '2026-11-02'), [{ day: '2026-11-02', qty: 100 }]);
});
