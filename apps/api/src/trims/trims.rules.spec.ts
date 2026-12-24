import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGatePasses, checkJob, checkMovement, factoryToday, type JobStock, type MovementLine } from './trims.rules';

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
  assert.equal(factoryToday(Date.parse('2026-12-23T19:00:00Z')), '2026-12-24');
});

test('a gate pass and the ledger must agree', () => {
  const pass = { no: 'GP', lines: [{ itemId: 'A', qty: 4 }] };
  assert.equal(checkGatePasses([pass], [move('ISSUE', -4)]), null);
  assert.match(checkGatePasses([pass], [move('ISSUE', -3)])!, /does not match/);
  assert.match(checkGatePasses([], [move('ISSUE', -4)])!, /does not match/);
});
