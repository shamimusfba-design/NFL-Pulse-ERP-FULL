import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bySupplier, dueOf, Holding, isLate, OrderRow, OutJob, placed, placeJobs, rejectPct, startTone, stateOf, supplierLoads, waiting } from './outside';

const T = '2026-12-24';
const job = (o: Partial<OutJob> = {}): OutJob => ({ id: 'a|Red', styleId: 'a', jobNo: '100', buyer: 'Only', styleNo: 'S', merchandiser: null, ccd: null, orderQty: 500, item: null, artwork: null, needed: true, both: false, floor: null, lineId: null, lineName: null, sewingStart: '2026-12-26', color: 'Red', cut: 500, toSend: 0, sent: 500, back: 500, reject: 0, out: 0, ...o });
const hold = (o: Partial<Holding> = {}): Holding => ({ styleId: 'a', color: 'Red', party: 'Sky', partyKey: 'SKY', sent: 300, back: 190, reject: 10, out: 100, since: '2026-12-20', due: null, workOrderNo: null, ...o });

test('goods are late after the return date of the work order, else after seven days', () => {
  assert.equal(dueOf(hold()), '2026-12-27'); assert.equal(isLate(hold(), T), false); assert.equal(isLate(hold({ since: '2026-12-16' }), T), true); assert.equal(isLate(hold({ due: '2026-12-23' }), T), true); assert.equal(isLate(hold({ due: '2026-12-24' }), T), false); assert.equal(isLate(hold({ due: '2026-12-01', out: 0 }), T), false);
});
test('a supplier: load, late pieces, rejects and days of work', () => {
  const jobs = [job(), job({ id: 'b|Red', styleId: 'b' })], rows = placed([hold(), hold({ styleId: 'b', out: 60, due: '2026-12-20' }), hold({ party: 'Star', partyKey: 'STAR', out: 0 }), hold({ styleId: 'zz' })], placeJobs(jobs)), [sky, star] = bySupplier(rows, { SKY: 50 }, T);
  assert.deepEqual([sky.out, sky.late, sky.rejectPct, sky.days, sky.tone, sky.jobs.length, sky.next], [160, 60, 5, 4, 'due', 2, '2026-12-20']); assert.deepEqual([star.out, star.days, star.tone], [0, null, 'done']); assert.equal(rejectPct({ back: 0, reject: 0 }), null);
});
test('what waits to be sent, the nearest sewing start first', () => {
  const w = waiting([job({ toSend: 5 }), job({ color: 'Navy', toSend: 7 }), job({ styleId: 'b', toSend: 9, sewingStart: T }), job({ styleId: 'c' })], T);
  assert.deepEqual(w.map((x) => [x.styleId, x.toSend, x.tone]), [['b', 9, 'due'], ['a', 12, 'mid']]); assert.equal(startTone(null, T), '');
});
test('the state of a job is the first thing that still has to happen', () => {
  assert.deepEqual([stateOf(job(), [], T), stateOf(job({ cut: 0, back: 0 }), [], T), stateOf(job({ toSend: 5 }), [], T), stateOf(job({ toSend: 5, out: 100 }), [hold()], T), stateOf(job({ out: 100 }), [hold({ due: '2026-12-01' })], T), stateOf(job({ back: 480 }), [], T)], ['DONE', 'CUT', 'SEND', 'OUT', 'LATE', 'SHORT']);
});

test('suppliers: late first, one supplier written two ways is one', () => {
  const row = (vendorName: string, sentQty: number, receivedQty: number, rejectQty: number, status: string, expectedReturnDate = '') => ({ vendorName, sentQty, receivedQty, rejectQty, balanceQty: sentQty - receivedQty - rejectQty, status, expectedReturnDate }) as OrderRow;
  const l = supplierLoads([row('Star Print', 100, 0, 0, 'SENT_TO_VENDOR', '2026-12-25'), row('A Wash', 100, 90, 10, 'COMPLETED'), row('Moon', 50, 10, 0, 'DELAYED', '2026-12-20'), row('STAR-PRINT', 100, 95, 5, 'COMPLETED')], '2026-12-24');
  assert.deepEqual(l.map((x) => [x.party, x.orders, x.out, x.late, x.tone, x.rejectPct]), [['Moon', 1, 40, 40, 'due', 0], ['Star Print', 2, 100, 0, 'mid', 5], ['A Wash', 1, 0, 0, '', 10]]);
});
