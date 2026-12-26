import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avgFob, buyerTiles, cutJobs, isShipped, jobTone, merchReport, MerchRow, needs, stageTiles, trimsOf } from './merch';
import { NO_FILTER } from './quality';

const T = '2026-12-24';
const job = (x: Partial<MerchRow> = {}): MerchRow => ({ styleId: 'a', jobNo: '48001', buyer: 'ONLY', styleNo: 'S1', item: 'Tee', itemDescription: null, qty: 1000, orderQty: 1000, now: ['Need Cut'], made: {}, merchandiser: 'Rina', mine: false, colors: 1, sized: 1000, pos: ['PO77'], shipped: 0, enteredOn: T, stage: 'CAD / IE work', labDip: 'ALL_APPROVED', checklist: 'READY', trims: { ordered: 'ORDERED', inHouse: 'NOT_RECEIVED', orderedLines: 1, lines: 1 }, trimsStore: null, shipDate: '2027-03-30', fob: 3, orderValue: 3000, printEmbType: null, packingList: null, ...x });

test('what a job needs', () => {
  const all = (r: MerchRow) => (['passed', 'near', 'dip', 'trims', 'size', 'fob', 'mr'] as const).filter((n) => needs(r, n, T));
  assert.deepEqual(all(job()), []);
  assert.deepEqual(all(job({ shipDate: '2027-02-07' })), ['near']); assert.deepEqual(all(job({ shipDate: '2027-02-08' })), []); assert.deepEqual(all(job({ shipDate: '2027-01-01', stage: 'In production' })), []);
  assert.deepEqual(all(job({ labDip: '1/2_APPROVED', trims: null, sized: 900, fob: null, merchandiser: null })), ['dip', 'trims', 'size', 'fob', 'mr']);
  assert.deepEqual(all(job({ stage: 'In production', labDip: 'NOT_STARTED', checklist: 'NOT_STARTED', trims: null })), [], 'a job that is cut needs no lab dip and no trims order');
  assert.deepEqual(all(job({ shipDate: '2026-12-01', fob: null })), ['passed'], 'an old job is only counted as passed');
  assert.deepEqual(all(job({ shipDate: '2026-12-01', shipped: 970 })), []);
});
test('shipped, colours and trims', () => {
  assert.equal(isShipped(job({ shipped: 969 })), false); assert.equal(isShipped(job({ shipped: 970 })), true);
  assert.deepEqual([job(), job({ stage: 'In production' }), job({ shipDate: '2026-12-01', stage: 'In production' }), job({ shipDate: null })].map((r) => jobTone(r, T)), ['mid', 'done', 'due', 'mid']);
  assert.equal(trimsOf(job({ checklist: 'NOT_STARTED', trims: null, trimsStore: { status: 'ACCEPTED', items: 2, inHouse: 2, received: true } })), 'ALL_RECEIVED');
});
test('a PO number, an item or a stage finds the job', () => {
  const rows = [job(), job({ styleId: 'b', jobNo: '48002', pos: ['Q1'], stage: 'PP meeting' })];
  assert.deepEqual(cutJobs(rows, { ...NO_FILTER, q: 'po77' }).map((r) => r.jobNo), ['48001']); assert.deepEqual(cutJobs(rows, { ...NO_FILTER, line: 'PP meeting' }).map((r) => r.jobNo), ['48002']);
});
test('tiles and report add up; the average price leaves out pieces without a price', () => {
  const rows = [job(), job({ qty: 500, sized: 0, fob: null, orderValue: null, buyer: 'OVS', shipDate: '2026-11-05', shipped: 100 }), job({ qty: 1000, fob: 5, orderValue: 5000, shipDate: null })];
  assert.equal(avgFob(rows), 4); assert.equal(avgFob([]), null);
  assert.deepEqual(stageTiles(rows, T).map((t) => [t.name, t.jobs, t.qty]), [['CAD / IE work', 3, 2500]]); assert.deepEqual(buyerTiles(rows, T).map((t) => [t.name, t.qty, t.value]), [['ONLY', 2000, 8000], ['OVS', 500, 0]]);
  assert.deepEqual(merchReport(rows, 'month', T).map((r) => [r.name, r.jobs, r.left, r.passed, r.sizeless]), [['Nov 26', 1, 400, 1, 1], ['Mar 27', 1, 1000, 0, 0], ['No date', 1, 1000, 0, 0]]);
});
