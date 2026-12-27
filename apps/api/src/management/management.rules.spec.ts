import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAct } from '../merch/merch.rules';
import { ahead, daysTo, directLot, furtherLot, jobKey, jobStage, MANAGEMENT_ROLES, presentStatus } from './management.rules';

test('one job is found under every way the departments write it', () => {
  for (const x of ['46804 3rd', 'BS-ONS 46804 3RD', 'BSONS 46804 3rd', ' 46804  3rd ']) assert.equal(jobKey(x), '46804#3');
  for (const x of ['47584', '47584 1st', 'BS-NMT 47584']) assert.equal(jobKey(x), '47584');
  assert.notEqual(jobKey('46804 3rd'), jobKey('46804 13th'));
  assert.notEqual(jobKey('46804'), jobKey('46804 2nd'));
  assert.equal(jobKey('Advance-309'), 'advance-309');
  assert.equal(jobKey('BS-NMT MY0DRJ15'), 'bs-nmt my0drj15');
  assert.equal(jobKey(null), '');
});
test('the stage is the furthest step with an entry', () => {
  const base = { orderQty: 1000, fabricRequired: 200, fabricDelivered: 0, fabricDyed: 0 };
  assert.equal(jobStage(base), 'NOT_STARTED');
  assert.equal(jobStage({ ...base, fabricDyed: 50 }), 'DYEING');
  assert.equal(jobStage({ ...base, fabricDelivered: 197 }), 'FABRIC_READY');
  assert.equal(jobStage({ ...base, CUT: 10 }), 'CUTTING');
  assert.equal(jobStage({ ...base, CUT: 1000, INPUT: 500 }), 'SEWING');
  assert.equal(jobStage({ ...base, SEW: 10, PACK: 5 }), 'PACKING');
  assert.equal(jobStage({ ...base, SHIP: 969 }), 'PART_SHIPPED');
  assert.equal(jobStage({ ...base, SHIP: 970 }), 'SHIPPED');
});
test('days to the closing date', () => {
  assert.equal(daysTo('2026-12-30', '2026-12-23'), 7); assert.equal(daysTo('2026-12-20', '2026-12-23'), -3); assert.equal(daysTo(null, '2026-12-23'), null);
});
test('the company-wide dashboard is for management only', () => {
  for (const r of ['ADMIN', 'MANAGEMENT']) assert.equal(canAct([r], MANAGEMENT_ROLES), true);
  for (const r of ['CAD', 'PLANNING', 'MERCH_BULK', 'SHIPMENT']) assert.equal(canAct([r], MANAGEMENT_ROLES), false);
  assert.equal(canAct([], MANAGEMENT_ROLES), false);
});
test('the present status comes from the entries, and steps that run together stand side by side', () => {
  const at = (made: any, more: any = {}) => presentStatus({ orderQty: 1000, made, needs: { print: true, emb: false }, ...more });
  assert.deepEqual(at({ CUT: 600, PRINT_SEND: 400, INPUT: 100 }), ['Cut Run', 'Print Run', 'Sewing Running']);
  assert.deepEqual(at({ CUT: 1000, PRINT_SEND: 1000, PRINT_RECEIVE: 300 }), ['Print Run']);
  assert.deepEqual([at({ CUT: 990 }), at({ CUT: 989 }), at({ CUT: 950 }), at({ CUT: 949 }), at({ CUT: 960 }, { text: 'Cut Ok' }), at({ CUT: 1000, PRINT_SEND: 1000, PRINT_RECEIVE: 1000 })], [['Cut Ok'], ['Short Cutting Due'], ['Short Cutting Due'], ['Cut Run'], ['Cut Ok'], ['Print Ok']]);
  assert.deepEqual(at({ CUT: 500, INPUT: 1000, SEW: 400 }), ['Sewing Running'], 'all pieces are on the line: cutting and print are behind them');
  assert.deepEqual([at({ SEW: 980 }), at({ SEW: 980, SHIP: 200 }), at({ SHIP: 1000 }), at({}, { shipped: true })], [['Sewing Completed'], ['Sewing Completed', 'Part Shipped'], ['Shipped'], ['Shipped']]);
});
test('Cut Ok and Short Cutting go by what sewing needs, order and extra input; a job past cutting does not fall back', () => {
  const at = (made: any, more: any = {}) => presentStatus({ orderQty: 1200, cutNeed: 1272, made, needs: { print: true, emb: false }, ...more });
  assert.deepEqual([1200, 1208, 1209, 1259, 1260].map((CUT) => at({ CUT })[0]), ['Cut Run', 'Cut Run', 'Short Cutting Due', 'Short Cutting Due', 'Cut Ok']);
  assert.deepEqual([at({ CUT: 1200 }, { text: 'Cut Ok' }), at({ CUT: 1200, PRINT_SEND: 1200 }), at({ CUT: 1200, PRINT_SEND: 1200, PRINT_RECEIVE: 1200 }), at({ CUT: 1200, INPUT: 1200, SEW: 100 })], [['Cut Ok'], ['Print Run'], ['Print Ok'], ['Sewing Running']]);
});
test('before cutting the T&A report speaks, until the steps in the ERP are further', () => {
  const at = (text: string | null, steps: any = {}) => presentStatus({ orderQty: 1000, made: {}, needs: { print: false, emb: false }, text, steps })[0];
  assert.deepEqual([at('Po Sheet Due', { further: true }), at('CAD', { file: true }), at('Ready Test Cut Wash', { file: true }), at('Need Cut FB', { meeting: true }), at('Cut Ok'), at('Cut Run')], ['Po Sheet Due', 'CAD', 'Ready Test Cut Wash', 'Need Cut Fab Due', 'Cut Ok', 'Cut Run']);
  assert.deepEqual(['Report ok,ppm done', 'Direct bulk,need ppm arrenge', 'FABRIC DUE', 'RIB DUE', 'Size set need cut', 'File due (N)'].map((t) => at(t)), ['Need Cut', 'PPM Due', 'Need Test Cut', 'Need Test Cut', 'Ready Test Cut', 'File Due'], 'the notes of the size set report are not shown');
  assert.deepEqual([at('File Due', { file: true }), at('Need Test Cut', { file: true, sizeSet: true }), at('PPM Due', { meeting: true })], ['Need Test Cut', 'PPM Due', 'Need Cut']);
  assert.deepEqual([at(''), at('0'), at(null, { meeting: true })], ['File Due', 'File Due', 'Need Cut']);
});
test('a further lot waits for its PO sheet and goes direct to the PP meeting', () => {
  assert.deepEqual(['50011 20th', 'ONL 47502 2nd', '50013 1st', '50011', 'ONL 50011', ''].map((x) => furtherLot(x)), [true, true, false, false, false, false]);
  assert.deepEqual([directLot('50011 2nd', 'Po Sheet Due'), directLot('50011 2nd', 'Ready Test Cut'), directLot('50011', 'File Due')], [true, false, false], 'the report says that a size set is made');
  const at = (jobNo: string, done: string[], data: any = {}, text = '') => presentStatus({ orderQty: 1000, made: {}, needs: { print: false, emb: false }, text, steps: ahead(['FILE_HANDOVER', 'PRE_PRODUCTION', 'SIZE_SET', 'PP_MEETING'].map((step) => ({ step, status: done.includes(step) ? 'DONE' : 'WAIT', data: data[step] })), jobNo, text) })[0];
  const file = ['FILE_HANDOVER'], pre = [...file, 'PRE_PRODUCTION'], set = [...pre, 'SIZE_SET'];
  assert.deepEqual([at('50011 2nd', []), at('50011 2nd', file), at('50011 2nd', set), at('50011 2nd', [...set, 'PP_MEETING'])], ['Po Sheet Due', 'PPM Due', 'PPM Due', 'Need Cut']);
  assert.deepEqual([at('50011', []), at('50011', file, { FILE_HANDOVER: { departments: ['CAD', 'Cutting'] } }), at('50011', pre), at('50011', set)], ['File Due', 'CAD', 'Need Test Cut', 'PPM Due']);
  assert.deepEqual([at('50011 2nd', pre, { SIZE_SET: { route: 'FULL' } }), at('50011', pre, { SIZE_SET: { route: 'BULK' } })], ['Need Test Cut', 'PPM Due'], 'Technical chooses the way');
});
test('the size set, the fabric and the inspection say where the job is', () => {
  const OK = { result: 'OK' }, size = (checks: any, text = 'Need Test Cut') => presentStatus({ orderQty: 1000, made: {}, needs: { print: true, emb: true }, text, steps: ahead([{ step: 'FILE_HANDOVER', status: 'DONE' }, { step: 'PRE_PRODUCTION', status: 'DONE' }, { step: 'SIZE_SET', status: 'READY', data: { checks } }], '50011', text) })[0];
  const cut = { 'Test cutting': OK, 'Test print': {}, 'Test embroidery': {}, 'Test sewing': {}, Finishing: {} };
  assert.deepEqual([size({ ...cut, 'Test cutting': { result: 'PROBLEM' } }), size(cut), size({ ...cut, 'Test print': OK }), size({ ...cut, 'Test print': OK, 'Test embroidery': OK }), size({ ...cut, 'Test print': OK, 'Test embroidery': OK, 'Test sewing': OK }), size(cut, 'PPM Due')], ['Size Set Run', 'Size Set Run Print Emb', 'Size Set Run Emb', 'Size Set Sewing', 'Size Set Report Due', 'PPM Due']);
  const at = (more: any, made: any = {}) => presentStatus({ orderQty: 1000, made, needs: { print: false, emb: false }, ...more }), file = { file: true }, meeting = { meeting: true };
  assert.deepEqual([at({ steps: file, fabric: false }), at({ steps: file, fabric: true }), at({ steps: file, text: 'Need Test Cut', fabric: true }), at({ steps: meeting, fabric: false }), at({ steps: meeting, fabric: true }), at({ steps: meeting }), at({ text: 'Need Cut FB', fabric: true }), at({ text: 'Need Cut', fabric: false })].map((x) => x[0]), ['Need Test Cut', 'Ready Test Cut', 'Ready Test Cut', 'Need Cut Fab Due', 'Need Cut', 'Need Cut', 'Need Cut', 'Need Cut']);
  assert.deepEqual([at({ stopped: true }, { CUT: 1000, INPUT: 900, SEW: 500 }), at({ packed: 980 }, { SEW: 1000 }), at({ packed: 980, audit: 'FAIL' }, { SEW: 1000 }), at({ audit: 'PASS' }, { SEW: 1000, SHIP: 10 })], [['Sewing Stop'], ['Ready for Inspection'], ['Inspection Fail'], ['Inspection Pass', 'Part Shipped']]);
  const print = (p: any, made: any = { CUT: 500 }) => at({ print: p, needs: { print: true, emb: false } }, made); assert.deepEqual([print('APPROVAL'), print('WASH'), print('WASH_FAILED'), print('READY'), print('OK', { CUT: 1000 }), print('APPROVAL', {})], [['Cut Run', 'Print Approval Due'], ['Cut Run', 'Print Wash Test'], ['Cut Run', 'Print Wash Test Fail'], ['Cut Run'], ['Print Ok'], ['File Due']]);
});
