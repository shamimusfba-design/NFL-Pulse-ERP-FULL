import assert from 'node:assert/strict';
import test from 'node:test';
import { byShip, cutJobs, isWhen, JobRow, toShip } from './jobs';
import { NO_FILTER } from './quality';

const job = (x: Partial<JobRow>): JobRow => ({ id: x.jobNo || '1', jobNo: '48001', buyer: 'ONLY', merchandiser: 'Mina', styleNo: 'S1', item: 'Tee', orderQty: 1000, ccd: '2026-12-30', daysLeft: 6, stage: 'SEWING', now: ['Sewing Running'], fabricRequired: 0, fabricDelivered: 0, fabricPct: null, CUT: 0, INPUT: 0, SEW: 0, FINISH: 0, PACK: 0, SHIP: 0, reject: 0, ...x });
const rows = [job({}), job({ jobNo: '48002', stage: 'CUTTING', daysLeft: -3, ccd: '2026-12-21', SHIP: 200 }), job({ jobNo: '48003', buyer: 'OVS', stage: 'SHIPPED', daysLeft: null, ccd: '2026-12-01', SHIP: 980 }), job({ jobNo: '48004', buyer: 'OVS', stage: 'NOT_STARTED', daysLeft: null, ccd: null })];

test('a shipped job has nothing left and is never late', () => {
  assert.equal(toShip(rows[2]), 0); assert.equal(isWhen(rows[2], 'late'), false); assert.equal(isWhen(rows[2], 'shipped'), true); assert.equal(isWhen(rows[3], 'none'), true);
  assert.equal(isWhen(rows[0], '14') && isWhen(rows[0], '30'), true);
});
test('filters by stage, buyer and any word', () => {
  assert.deepEqual(cutJobs(rows, { ...NO_FILTER, line: 'Cutting' }).map((r) => r.jobNo), ['48002']);
  assert.deepEqual(cutJobs(rows, { ...NO_FILTER, buyer: 'OVS', q: 'tee 48004' }).map((r) => r.jobNo), ['48004']);
});
test('the nearest shipment first, shipped jobs last', () => assert.deepEqual([...rows].sort(byShip).map((r) => r.jobNo), ['48002', '48001', '48004', '48003']));
