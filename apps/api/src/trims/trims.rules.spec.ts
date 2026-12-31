import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGatePasses, checkJob, checkLoan, checkLoanSums, checkMovement, checkReversal, factoryToday, mergeChecklist, storeUnit, type ChecklistLine, type JobStock, type LoanLine, type MovementLine, type StoreItem } from './trims.rules';

const job = (receivedQty: number, deliveredQty = 0, qualityStatus = 'PASS', id = 'A'): JobStock => ({ id: 'J', jobNo: '48552', items: [{ id, itemName: 'Zipper', receivedQty, deliveredQty, qualityStatus }] });
const move = (type: string, qty: number, over: Partial<MovementLine> = {}): MovementLine => ({ type, qty, jobId: 'J', itemId: 'A', itemName: 'Zipper', day: '2026-12-24', ref: 'GP', ...over });

test('stock changes only by the ledger lines sent with it', () => {
  assert.equal(checkJob('CHANGE', job(10), job(25), [move('RECEIVE', 15)]), null);
  assert.equal(checkJob('CHANGE', job(10), job(10, 4), [move('ISSUE', -4)]), null);
  assert.equal(checkJob('CHANGE', job(10), job(7), [move('COUNT', -3)]), null);
  assert.match(checkJob('CHANGE', job(10), job(25), [])!, /does not match the ledger/);
  assert.match(checkJob('CHANGE', job(10), job(10, 4), [move('ISSUE', -3)])!, /issued quantity/);
  assert.match(checkJob('CHANGE', null, job(5), [])!, /does not match the ledger/);
});

test('impossible stock is refused in every kind of save', () => {
  for (const kind of ['CHANGE', 'IMPORT', 'RESTORE'] as const) assert.match(checkJob(kind, null, job(5, 6), [])!, /more issued/);
  assert.match(checkJob('CHANGE', job(10, 0, 'FAIL'), job(10, 4, 'FAIL'), [move('ISSUE', -4)])!, /failed goods/);
  assert.match(checkJob('CHANGE', job(10), { ...job(10), items: [] }, [])!, /cannot be removed/);
  assert.match(checkJob('CHANGE', job(10), job(10), [move('RECEIVE', 5, { itemId: 'X' })])!, /item not found/);
});

test('a fail needs its reason', () => {
  const failed = (failRemarks?: string) => ({ ...job(10), items: [{ ...job(10).items[0], qualityStatus: 'FAIL', failRemarks }] });
  assert.match(checkJob('CHANGE', job(10), failed(' '), [])!, /needs its reason/);
  assert.equal(checkJob('CHANGE', job(10), failed('Wrong shade'), []), null);
  assert.match(checkJob('CHANGE', failed('Wrong shade'), failed(), [])!, /needs its reason/);
  assert.equal(checkJob('CHANGE', failed(), failed(), []), null); // saved before the rule
});

test('a workbook may raise received stock without a ledger line, never the issued', () => {
  assert.equal(checkJob('IMPORT', job(10), job(25), []), null);
  assert.match(checkJob('IMPORT', job(10), job(10, 2), [])!, /issued quantity/);
});

test('ledger lines: sign, date and owner', () => {
  assert.equal(checkMovement(move('RECEIVE', 5), '2026-12-24'), null);
  assert.match(checkMovement(move('RECEIVE', -5), '2026-12-24')!, /wrong quantity/);
  assert.match(checkMovement(move('ISSUE', 5), '2026-12-24')!, /wrong quantity/);
  assert.match(checkMovement(move('RECEIVE', 5, { day: '2026-12-25' }), '2026-12-24')!, /future/);
  assert.match(checkMovement(move('RECEIVE', 5, { itemId: undefined }), '2026-12-24')!, /missing/);
  assert.match(checkMovement(move('RECEIVE', 5, { ref: ' ' }), '2026-12-24')!, /challan number is missing/);
  assert.equal(factoryToday(Date.parse('2026-12-23T19:00:00Z')), '2026-12-24');
});

test('a gate pass and the ledger must agree', () => {
  const pass = { no: 'GP', lines: [{ itemId: 'A', qty: 4 }] };
  assert.equal(checkGatePasses([pass], [move('ISSUE', -4)]), null);
  assert.match(checkGatePasses([pass], [move('ISSUE', -3)])!, /does not match/);
  assert.match(checkGatePasses([], [move('ISSUE', -4)])!, /does not match/);
});

test('delivery all: goods that left before need no gate pass, failed goods stay, and it can be undone', () => {
  assert.equal(checkJob('CHANGE', job(10, 4), job(10, 10), [move('DELIVERED', -6, { ref: '' })]), null);
  assert.equal(checkJob('CHANGE', job(10, 10), job(10, 4), [move('DELIVERED', 6, { ref: '' })]), null);
  assert.equal(checkGatePasses([], [move('DELIVERED', -6, { ref: '' })]), null);
  assert.equal(checkMovement(move('DELIVERED', 6), '2026-12-24'), null);
  assert.match(checkJob('CHANGE', job(10, 0, 'FAIL'), job(10, 10, 'FAIL'), [move('DELIVERED', -10)])!, /failed goods/);
  assert.match(checkJob('CHANGE', job(10), job(10, 10), [move('DELIVERED', -6)])!, /issued quantity/);
});

test('goods back from the line and a cancelled gate pass lower the issued quantity', () => {
  assert.equal(checkJob('CHANGE', job(10, 6), job(10, 4), [move('LINE_RETURN', 2)]), null);
  assert.equal(checkJob('CHANGE', job(10, 6), job(10, 0), [move('CANCEL', 6)]), null);
  assert.match(checkJob('CHANGE', job(10, 6), job(10, 3), [move('LINE_RETURN', 2)])!, /issued quantity/);
  assert.match(checkMovement(move('LINE_RETURN', -2), '2026-12-24')!, /wrong quantity/);
  const pass = { no: 'GP', lines: [{ itemId: 'A', qty: 6 }] };
  assert.equal(checkGatePasses([], [move('CANCEL', 6)], [pass]), null);
  assert.match(checkGatePasses([], [move('CANCEL', 5)], [pass])!, /cancelled gate pass/);
  assert.match(checkGatePasses([], [move('CANCEL', 6)])!, /cancelled gate pass/);
});

test('goods given to another job leave the received or count as issued, never both', () => {
  const out = [move('TRANSFER', -3)];
  assert.equal(checkJob('CHANGE', job(12, 5), job(9, 5), out), null); // surplus
  assert.equal(checkJob('CHANGE', job(12, 5), job(12, 8), out), null); // left over from the line
  assert.equal(checkJob('CHANGE', job(12, 5), job(10, 6), out), null); // some of each
  assert.match(checkJob('CHANGE', job(12, 5), job(9, 8), out)!, /does not match the ledger/);
  assert.match(checkJob('CHANGE', job(12, 5), job(12, 5), out)!, /does not match the ledger/);
});

const lent = (receivedQty: number, loanQty: number, deliveredQty = 0): JobStock => ({ id: 'J', jobNo: '48552', items: [{ id: 'A', itemName: 'Zipper', receivedQty, deliveredQty, loanQty, qualityStatus: 'PASS' }] });
const loan = (over: Partial<LoanLine> = {}): LoanLine => ({ id: 'L', day: '2026-12-24', fromJobId: 'J', fromItemId: 'A', toJobId: 'K', toItemId: 'B', qty: 20, returnedQty: 0, ...over });

test('a loan changes the stock, not the received quantity; only a settled one does', () => {
  assert.equal(checkJob('CHANGE', lent(100, 0), lent(100, -20), [move('LOAN', -20)]), null);
  assert.equal(checkJob('CHANGE', lent(100, -20), lent(100, -15), [move('LOAN_RETURN', 5)]), null);
  assert.equal(checkJob('CHANGE', lent(100, -15), lent(85, 0), [], new Map([['A', -15]])), null);
  assert.equal(checkJob('CHANGE', lent(10, 20, 30), lent(30, 0, 30), [], new Map([['A', 20]])), null);
  assert.match(checkJob('CHANGE', lent(100, 0), lent(80, 0), [move('LOAN', -20)])!, /loan does not match/);
  assert.match(checkJob('CHANGE', lent(100, 0), lent(100, -20), [])!, /loan does not match/);
  assert.match(checkJob('CHANGE', lent(100, 0, 90), lent(100, -20, 90), [move('LOAN', -20)])!, /more issued/);
  assert.equal(checkLoanSums(lent(100, -20), [loan()]), null);
  assert.match(checkLoanSums(lent(100, 0), [loan()])!, /does not match its loans/);
});

test('a loan is written once, then only returned or settled', () => {
  const open = () => false;
  assert.equal(checkLoan(null, loan(), open), null);
  assert.match(checkLoan(null, loan(), (id) => id === 'K')!, /closed job/);
  assert.equal(checkLoan(loan(), loan({ returnedQty: 5 }), open), null);
  assert.match(checkLoan(loan({ returnedQty: 5 }), loan({ returnedQty: 4 }), open)!, /More returned/);
  assert.match(checkLoan(loan(), loan({ qty: 30 }), open)!, /cannot be changed/);
  assert.match(checkLoan(loan({ settledDay: '2026-12-25' }), loan({ returnedQty: 5 }), open)!, /finished/);
});

test('a closed job takes and gives no goods, but its rest may go to another job', () => {
  const shut = (receivedQty: number, deliveredQty = 0) => ({ ...job(receivedQty, deliveredQty), closed: true });
  assert.match(checkJob('CHANGE', shut(10), shut(15), [move('RECEIVE', 5)])!, /is closed/);
  assert.match(checkJob('CHANGE', shut(10), shut(10, 4), [move('ISSUE', -4)])!, /is closed/);
  assert.match(checkJob('IMPORT', shut(10), shut(15), [])!, /is closed/);
  assert.equal(checkJob('CHANGE', shut(10), shut(10, 4), [move('TRANSFER', -4)]), null);
  assert.equal(checkJob('CHANGE', job(10), shut(7), [move('DAMAGE', -3, { note: 'Wet' })]), null);
  assert.match(checkMovement(move('DAMAGE', -3), '2026-12-24')!, /needs its reason/);
});

const line = (id: string, name: string, over: Partial<ChecklistLine> = {}): ChecklistLine => ({ id, name, spec: null, unit: 'pcs', perPc: 1, wastePct: 3, requiredQty: 1030, orderQty: 1000, ...over });
const held = (id: string, itemName: string, over: Partial<StoreItem> = {}): StoreItem => ({ id, itemName, baseName: null, colour: null, size: null, unit: 'PCS', category: 'LABEL', receivedQty: 0, rackNo: 'RACK-01A', shelfNo: 'S-01', locationConfirmed: false, checklistLineId: null, ...over });

test('the trims list of merchandising takes over what the store entered itself', () => {
  const items = [held('T1', 'MAIN LABEL', { receivedQty: 400 }), held('T2', 'Gum Tape')];
  const r = mergeChecklist(items, [line('L1', 'Main label', { spec: 'Woven' }), line('L2', 'Thread', { unit: 'cone' })], new Set());
  assert.deepEqual(r.fromList.map(({ item, old }) => [item.id, item.itemName, item.unit, item.requiredQty, item.totalOrderQty, item.rackNo, old?.receivedQty]), [['T1', 'Main label - Woven', 'PCS', 1000, 1030, 'RACK-01A', 400], ['C-L2', 'Thread', 'CONES', 1000, 1030, '', undefined]]);
  assert.deepEqual(r.others.map((i) => i.id), ['T2']);
});

test('a corrected list: same line same item, removed lines go unless goods came in', () => {
  const items = [held('A', 'Zipper', { checklistLineId: 'L1' }), held('B', 'Button', { checklistLineId: 'gone' }), held('C', 'Elastic', { checklistLineId: 'gone2', receivedQty: 5 }), held('D', 'Tape', { checklistLineId: 'otherStyle' })];
  const r = mergeChecklist(items, [line('L1', 'Zipper', { spec: '20 cm' })], new Set(['L1', 'otherStyle']));
  assert.deepEqual([r.fromList[0].item.id, r.fromList[0].item.itemName, r.fromList[0].item.rackNo], ['A', 'Zipper - 20 cm', '']);
  assert.deepEqual(r.others.map((i) => [i.id, i.checklistLineId]), [['C', null], ['D', 'otherStyle']]);
  assert.deepEqual(['pcs', 'm', 'yds', 'cone', 'kg', 'set'].map(storeUnit), ['PCS', 'METER', 'YARDS', 'CONES', 'KG', 'PCS']);
});

test('a reversal takes back one line, once, with its reason', () => {
  const back = (qty: number, over = {}) => move('REVERSAL', qty, { reversesId: 'm1', note: 'Wrong job', ...over }), m = back(-5), was = { type: 'RECEIVE', jobId: m.jobId!, itemId: m.itemId!, qty: 5 };
  assert.equal(checkMovement(m, '2026-12-24'), null);
  assert.match(checkMovement(back(-5, { note: '' }), '2026-12-24')!, /reason/);
  assert.match(checkMovement(back(-5, { reversesId: undefined }), '2026-12-24')!, /missing/);
  assert.equal(checkReversal(m, was, false), null);
  assert.match(checkReversal(m, was, true)!, /already cancelled/);
  assert.match(checkReversal(back(-4), was, false)!, /quantity is wrong/);
  assert.match(checkReversal(m, { ...was, type: 'COUNT' }, false)!, /cannot be cancelled/);
  assert.match(checkReversal(m, { ...was, itemId: 'other' }, false)!, /cannot be cancelled/);
  assert.equal(checkJob('CHANGE', job(10), job(5), [{ ...m, reversed: 'RECEIVE' }]), null);
  assert.equal(checkJob('CHANGE', job(10, 2), job(10, 7), [{ ...m, reversed: 'LINE_RETURN' }]), null);
  assert.match(checkJob('CHANGE', job(10, 8), job(5, 8), [{ ...m, reversed: 'RECEIVE' }])!, /more issued than received/);
});
