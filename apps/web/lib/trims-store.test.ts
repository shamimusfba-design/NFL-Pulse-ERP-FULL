import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import workbook from '../data/trims-consolidated-default.json';
import { parseTrimsWorkbook } from './trims-workbook-parser';
import {
  allocateJobs, applyDelivery, applyReceive, buildShelfContents, defaultRacks, findJob, inHouseState, inStockQty,
  mergeJobs, migrateV13Jobs, moveSurplus, shelfKey, surplusLines, tnaState, type TrimsItem, type TrimsJob,
} from './trims-store';

const all = workbook.jobs as TrimsJob[];
const item = (over: Partial<TrimsItem> = {}): TrimsItem => ({
  id: 'i1', itemName: 'Sewing Thread - Black', category: 'THREAD', unit: 'CONES', consumption: 1, consumptionUnit: '',
  consumptionSource: 'MERCHANDISER', requiredQty: 100, wastagePct: 0, totalOrderQty: 100, receivedQty: 0, balanceQty: 100,
  deliveredQty: 0, deliveryBalance: 0, rackNo: '', shelfNo: '', qualityStatus: 'PENDING', supplierName: 'S', ...over,
});
const job = (items: TrimsItem[], over: Partial<TrimsJob> = {}): TrimsJob => ({
  id: 'j1', jobNo: '50001', buyer: 'NAME IT', styleNo: 'S', itemDescription: '', orderQty: 10, merchandiser: 'M',
  shipmentDate: '2026-12-30', tnaSlot: 'Dec 26', sewingLine: '', requestDate: '', checklistStatus: 'ACCEPTED',
  presentStatus: 'Ordering Due', items, ...over,
});
const receive = { receiveQty: 0, qualityStatus: 'PASS' as const, rackNo: 'RACK-05A', shelfNo: 'S-01' };

test('every rack whose buyer has goods holds items, each on a shelf planned for them', () => {
  const contents = buildShelfContents(all);
  const buyersInData = ['MAURICES', 'New Look', 'BS-ONLY', 'BS-Name It', 'OVS SPA', 'UTG'];
  for (const rack of defaultRacks().filter((r) => buyersInData.includes(r.dedicatedBuyer))) {
    assert.ok(rack.shelves.some((s) => contents.get(shelfKey(rack.rackId, s.shelfNo))?.stored.length), `${rack.rackId} is empty`);
  }
  const thread = all.flatMap((j) => j.items).filter((it) => it.category === 'THREAD' && it.rackNo);
  const planned = new Map(defaultRacks().flatMap((r) => r.shelves.map((s) => [shelfKey(r.rackId, s.shelfNo), s.plannedItems])));
  assert.ok(thread.length > 400);
  for (const it of thread) assert.match(planned.get(shelfKey(it.rackNo, it.shelfNo))!.join(), /thread/i);
});

test('re-allocating keeps valid places, and never moves a place chosen by hand', () => {
  assert.deepEqual(allocateJobs(all, defaultRacks()), all);
  const byHand = job([item({ rackNo: 'RACK-20B', shelfNo: 'S-03', locationConfirmed: true })]);
  assert.equal(allocateJobs([byHand], defaultRacks())[0].items[0].rackNo, 'RACK-20B');
});

test('goods with no shelf in the layout stay unassigned', () => {
  const [j] = allocateJobs([job([item({ itemName: 'Carton' })])], defaultRacks());
  assert.equal(j.items[0].rackNo, '');
});

test('receiving adds to stock and never reduces an over-received quantity', () => {
  const j = job([item({ receivedQty: 120, balanceQty: 0 })]);
  const { job: after } = applyReceive(j, { i1: { ...receive, receiveQty: 5 } }, '2026-12-23');
  assert.equal(after.items[0].receivedQty, 125);
  assert.equal(after.items[0].locationConfirmed, true);
});

test('failed goods are not issued and issue never exceeds stock', () => {
  const j = job([item({ receivedQty: 50, qualityStatus: 'FAIL' }), item({ id: 'i2', receivedQty: 50, qualityStatus: 'PASS' })]);
  const { job: after, lines } = applyDelivery(j, { i1: 50, i2: 80 });
  assert.equal(lines.length, 1);
  assert.deepEqual(after.items.map(inStockQty), [50, 0]);
});

test('surplus moves between jobs without creating or losing quantity', () => {
  const a = job([item({ receivedQty: 130, qualityStatus: 'PASS' })]);
  const b = job([], { id: 'j2', jobNo: '50002' });
  const [line] = surplusLines([a, b]);
  assert.equal(line.availableQty, 30);
  const after = moveSurplus([a, b], line, 'j2', 20, '2026-12-23');
  assert.deepEqual(after.map((j) => j.items.reduce((s, it) => s + it.receivedQty, 0)), [110, 20]);
});

test('importing the workbook again keeps issues and shelf places', () => {
  const old = job([item({ id: 'x', receivedQty: 100, deliveredQty: 40, qualityStatus: 'PASS', rackNo: 'RACK-05A', shelfNo: 'S-01', locationConfirmed: true })]);
  const inc = job([item({ receivedQty: 100, qualityStatus: 'PASS' }), item({ id: 'x', itemName: 'Elastic' })]);
  const [m] = mergeJobs([old], [inc]);
  assert.equal(m.items[0].deliveredQty, 40);
  assert.equal(m.items[0].rackNo, 'RACK-05A');
  assert.equal(new Set(m.items.map((it) => it.id)).size, 2);
});

test('data saved by the previous release keeps hand-entered places and drops guessed ones', () => {
  const saved = job([
    item({ receivedQty: 5, qualityStatus: 'PASS', rackNo: 'RACK-01A', shelfNo: 'S-01', lastUpdated: '2026-11-03' }),
    item({ id: 'i2', receivedQty: 5, qualityStatus: 'PASS', rackNo: 'RACK-02A', shelfNo: 'S-02', lastUpdated: '2026-12-20' }),
  ], { id: 'CHK-IMP-50001-0', sewingLine: 'Line 01' });
  const [m] = migrateV13Jobs([saved], []);
  assert.deepEqual(m.items.map((it) => it.rackNo), ['', 'RACK-02A']);
  assert.equal(m.sewingLine, '');
});

test('a workbook row with only a challan quantity shows that quantity as due', () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Buyer', 'Job No', 'Name of Item', 'Required Qty', 'Challan Qty', 'Received Qty', 'Balance Qty'],
    ['OVS', '48576', 'Care Label', '', 5051, '', -5051],
  ]);
  const [j] = parseTrimsWorkbook({ SheetNames: ['S'], Sheets: { S: ws } }).jobs;
  assert.equal(j.items[0].balanceQty, 5051);
  assert.equal(j.items[0].qualityStatus, 'PENDING');
});

test('jobs are found by number, and lots only when unambiguous', () => {
  const jobs = [job([], { jobNo: '48552 1st' }), job([], { jobNo: '47376' })];
  assert.equal(findJob(jobs, '#47376')?.jobNo, '47376');
  assert.equal(findJob(jobs, '48552')?.jobNo, '48552 1st');
  assert.equal(findJob(jobs, '473'), null);
});

test('T&A state follows the shipment date', () => {
  const j = job([item()]);
  assert.equal(inHouseState(j), 'NOT_RECEIVED');
  assert.equal(tnaState(j, '2026-12-23'), 'DUE_7');
  assert.equal(tnaState(j, '2026-12-31'), 'LATE');
  assert.equal(tnaState({ ...j, shipmentDate: '' }, '2026-12-23'), 'NO_DATE');
  assert.equal(tnaState(job([item({ receivedQty: 100 })]), '2026-12-31'), 'DONE');
});
