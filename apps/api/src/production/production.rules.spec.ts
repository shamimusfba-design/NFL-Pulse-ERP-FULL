import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRow, balances, checkEntry, checkReceive, holders, checkReversal, correctRoles, dhu, emptyTotals, needsOf, oql, defectivePct, Process, isDay } from './production.rules';

const none = { print: false, emb: false };
const ledger = (...rows: Array<[Process, number, number?]>) => rows.reduce((t, [process, qty, rejectQty]) => addRow(t, { process, qty, rejectQty }), emptyTotals());

test('pieces move step by step and every balance adds up to the cut quantity', () => {
  const t = ledger(['CUT', 1000], ['PRINT_SEND', 600], ['PRINT_RECEIVE', 480, 20], ['INPUT', 700], ['SEW', 500, 10], ['FINISH', 400, 5], ['PACK', 300], ['SHIP', 250]);
  const b = balances(t);
  assert.deepEqual(b, { atPrint: 100, atEmb: 0, inCutting: 180, readyForInput: 180, sewingWip: 190, finishingWip: 95, packingWip: 100, packedStock: 50 });
  const rejects = 20 + 10 + 5;
  assert.equal(b.atPrint + b.inCutting + b.sewingWip + b.finishingWip + b.packingWip + b.packedStock + rejects + 250, 1000);
});

test('an entry above the available balance is refused with the available quantity', () => {
  const t = ledger(['CUT', 100]);
  assert.equal(checkEntry(t, none, { process: 'INPUT', qty: 100 }), null);
  assert.match(checkEntry(t, none, { process: 'INPUT', qty: 101 })!, /only 100 pcs ready for input, entry is 101/);
  assert.match(checkEntry(ledger(['CUT', 100], ['INPUT', 50]), none, { process: 'SEW', qty: 48, rejectQty: 3 })!, /only 50 pcs/);
  assert.match(checkEntry(emptyTotals(), none, { process: 'SHIP', qty: 1 })!, /only 0 pcs packed/);
  for (const process of ['CUT', 'INPUT', 'PACK'] as Process[]) assert.match(checkEntry(t, none, { process, qty: 60, rejectQty: 40 })!, /rejects are entered at/);
});

test('a printed style is ready for input only for pieces that came back good', () => {
  const t = ledger(['CUT', 1000], ['PRINT_SEND', 400], ['PRINT_RECEIVE', 300, 10]);
  assert.equal(balances(t, none).readyForInput, 900); // 1000 cut − 90 still at the printer − 10 rejected there
  assert.equal(balances(t, { print: true, emb: false }).readyForInput, 300);
  assert.match(checkEntry(t, { print: true, emb: false }, { process: 'INPUT', qty: 301 })!, /only 300 pcs/);
});

test('reversal is refused when later steps used the pieces', () => {
  const t = ledger(['CUT', 100], ['INPUT', 80]);
  assert.match(checkReversal(t, none, { process: 'CUT', qty: 100, rejectQty: 0 })!, /Later steps/);
  assert.equal(checkReversal(t, none, { process: 'INPUT', qty: 80, rejectQty: 0 }), null);
  // sending to print can be reversed until something is received
  assert.equal(checkReversal(ledger(['CUT', 100], ['PRINT_SEND', 50]), none, { process: 'PRINT_SEND', qty: 50, rejectQty: 0 }), null);
  assert.match(checkReversal(ledger(['CUT', 100], ['PRINT_SEND', 50], ['PRINT_RECEIVE', 10]), none, { process: 'PRINT_SEND', qty: 50, rejectQty: 0 })!, /Later steps/);
});

test('DHU and OQL count all defects, the defective % counts pieces, and no data is null', () => {
  assert.equal(dhu([{ checkedQty: 100, totalDefects: 9 }, { checkedQty: 300, totalDefects: 3 }]), 3); // 12/400, not the average of 9% and 1%
  assert.equal(oql([{ checkedQty: 200, totalDefects: 9 }]), 4.5);
  assert.equal(defectivePct([{ checkedQty: 200, defectiveQty: 5 }]), 2.5);
  assert.equal(dhu([]), null);
  assert.equal(oql([]), null);
});

test('print / embroidery need comes from the order first, then the imported section data', () => {
  assert.deepEqual(needsOf({ printEmbType: 'Both' }), { print: true, emb: true });
  assert.deepEqual(needsOf({ printEmbType: 'None', sourceMetadata: { sectionData: { printing: { applicable: true, requiredQty: 5 } } } }), none);
  assert.deepEqual(needsOf({ sourceMetadata: { sectionData: { embroidery: { applicable: true, requiredQty: 5 } } } }), { print: false, emb: true });
});

test('only real calendar dates are accepted', () => {
  for (const x of ['2026-12-24', '2028-02-29']) assert.equal(isDay(x), true);
  for (const x of ['2026-13-01', '2026-02-30', '24-12-2026', '', undefined]) assert.equal(isDay(x), false);
});

test('a supplier returns only what it holds; the spelling of its name does not matter', () => {
  const r = (process: string, party: string, qty: number, rejectQty = 0) => ({ process, party, qty, rejectQty });
  const h = holders([r('PRINT_SEND', 'Sky Print', 300), r('PRINT_SEND', 'Star', 100), r('PRINT_RECEIVE', 'SKY-PRINT', 140, 10), r('EMB_SEND', 'Sky Print', 999)], 'PRINT');
  assert.deepEqual([...h.values()], [{ party: 'Sky Print', qty: 150 }, { party: 'Star', qty: 100 }]);
  assert.equal(checkReceive(h, 'PRINT_RECEIVE', 'sky print', 150), null);
  assert.match(checkReceive(h, 'PRINT_RECEIVE', 'Star', 120)!, /Star has 100 pcs, entry is 120 pcs \(at Sky Print 150\)/);
  assert.match(checkReceive(h, 'PRINT_RECEIVE', 'New House', 1)!, /New House has 0 pcs/);
});

test('an entry is corrected by the section that made it; an import belongs to the first section', () => {
  assert.deepEqual(correctRoles('PRINT_SEND', ['PRINTING']), ['PRINTING']); assert.deepEqual(correctRoles('PRINT_SEND', ['CUTTING']), ['CUTTING']);
  assert.deepEqual(correctRoles('EMB_SEND', ['ADMIN']), ['CUTTING']); assert.deepEqual(correctRoles('CUT', ['PLANNING']), ['CUTTING']);
});
