import assert from 'node:assert/strict';
import test from 'node:test';
import { buyerTiles, byShip, cutJobs, isWhen, JobRow, stageTiles, toShip, weekTiles } from './jobs';
import { NO_FILTER } from './quality';

const job = (x: Partial<JobRow>): JobRow => ({ id: x.jobNo || '1', jobNo: '48001', buyer: 'ONLY', merchandiser: 'Mina', styleNo: 'S1', item: 'Tee', orderQty: 1000, ccd: '2026-12-30', daysLeft: 6, stage: 'SEWING', now: ['Sewing Running'], fabricRequired: 0, fabricDelivered: 0, fabricPct: null, CUT: 0, INPUT: 0, SEW: 0, FINISH: 0, PACK: 0, SHIP: 0, reject: 0, ...x });
const rows = [job({}), job({ jobNo: '48002', stage: 'CUTTING', daysLeft: -3, ccd: '2026-12-21', SHIP: 200 }), job({ jobNo: '48003', buyer: 'OVS', stage: 'SHIPPED', daysLeft: null, ccd: '2026-12-01', SHIP: 980 }), job({ jobNo: '48004', buyer: 'OVS', stage: 'NOT_STARTED', daysLeft: null, ccd: null })];

test('a shipped job has nothing left and is never late', () => {
  assert.equal(toShip(rows[2]), 0); assert.equal(isWhen(rows[2], 'late'), false); assert.equal(isWhen(rows[2], 'shipped'), true); assert.equal(isWhen(rows[3], 'none'), true);
  assert.equal(isWhen(rows[0], '14') && isWhen(rows[0], '30'), true);
});
test('stages stand in the order of the work and leave the shipped jobs out', () => {
  assert.deepEqual(stageTiles(rows).map((t) => [t.name, t.jobs, t.left, t.late]), [['Not started', 1, 1000, 0], ['Cutting', 1, 800, 1], ['Sewing', 1, 1000, 0]]);
  assert.deepEqual(buyerTiles(rows).map((t) => [t.name, t.jobs]), [['ONLY', 2], ['OVS', 1]]);
});
test('weeks start with the present one', () => assert.deepEqual(weekTiles(rows, '2026-12-24').map((t) => [t.name, t.jobs]), [['2026-12-20', 1], ['2026-12-27', 1]]));
test('filters by stage, buyer and any word', () => {
  assert.deepEqual(cutJobs(rows, { ...NO_FILTER, line: 'Cutting' }).map((r) => r.jobNo), ['48002']);
  assert.deepEqual(cutJobs(rows, { ...NO_FILTER, buyer: 'OVS', q: 'tee 48004' }).map((r) => r.jobNo), ['48004']);
});
test('the nearest shipment first, shipped jobs last', () => assert.deepEqual([...rows].sort(byShip).map((r) => r.jobNo), ['48002', '48001', '48004', '48003']));
