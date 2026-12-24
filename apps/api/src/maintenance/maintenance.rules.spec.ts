import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobMachines, timeProblem } from './maintenance.rules';
import { machineKey, readSheet, sheetDate } from './sheet.rules';

test('one machine type under its many names', () => {
  assert.deepEqual(['SNLS', 'Single Needle Lock Stitch', '4T OL', '4 Thread Overlock', 'Over lock 4T', 'Flat Lock', 'Bar-tack', 'F.O.A', 'Iron'].map(machineKey), ['snls', 'snls', '4t ol', '4t ol', '4t ol', 'flatlock', 'bartack', 'feed off arm', 'iron']);
});
test('the daily report is read by its headings, with its own date', () => {
  const rows = [['Northern Fashions Ltd'], ['Daily machine statement', '', 'Date: 23.12.2026'], ['SL', 'Machine Name', 'Factory Total', 'Break down', 'Rent', 'Sewing-01', 'Sewing-02', 'Remarks'], [1, 'SNLS', 420, 12, 5, 200, 180, ''], [2, 'Single needle lock stitch (Juki)', 30, 1, 0, 10, 5, 'new'], [3, '4T Over Lock', '1,310', 8, 10, 100, 90, ''], ['', 'Total', 1760, 21, 15, 310, 275, '']];
  const r = readSheet(rows); assert.equal(sheetDate(rows), '2026-12-23');
  assert.deepEqual(r.map((x) => [x.key, x.total, x.broken, x.rent]), [['snls', 450, 13, 5], ['4t ol', 1310, 8, 10]]); assert.deepEqual(r[0].floors, { 'Sewing-01': 210, 'Sewing-02': 185 }); assert.equal(r[0].remarks, 'new');
  assert.deepEqual(readSheet([['Job', 'Qty'], ['48000', 5]]), []); assert.equal(sheetDate([['SL', 'Machine']]), null);
});
test('machines of a job come from the released bulletin', () => {
  const plan = { machineQty: 28 }, ie = { status: 'RELEASED', machineQty: 20, machineRequirements: [{ machineType: 'SNLS', qty: 8 }, { machineType: 'Lock stitch', qty: 2 }, { machineType: '4T OL', qty: 6 }] };
  assert.deepEqual(jobMachines({ ganttPlan: plan, ieBulletin: ie }), { machines: [{ name: 'SNLS', key: 'snls', qty: 10 }, { name: '4T OL', key: '4t ol', qty: 6 }], untyped: 4, released: true });
  assert.deepEqual(jobMachines({ ganttPlan: plan, ieBulletin: { ...ie, status: 'DRAFT' } }), { machines: [], untyped: 28, released: false });
});
test('times run forward', () => {
  const t = (h: number) => new Date(Date.UTC(2026, 11, 24, h)), now = t(12);
  assert.equal(timeProblem({ reportedAt: t(8), startedAt: t(9), fixedAt: t(10) }, now), null); assert.match(timeProblem({ reportedAt: t(13) }, now)!, /future/);
  assert.match(timeProblem({ reportedAt: t(9), startedAt: t(8) }, now)!, /before the machine broke/); assert.match(timeProblem({ reportedAt: t(8), startedAt: t(9), fixedAt: t(8) }, now)!, /before it started/);
});
