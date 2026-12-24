import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIssue, applyReceive, cancelGatePass, deliverAll, inStockQty, type Movement, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';
import { OPENING, lastUpdate, ledgerOf, lotsOf, movesOf, oldestFirst } from './trims-lots';
import { wireMovement } from './trims-sync';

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
