import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StatusJob, statusRows, totalOf } from './production-status';

const job: StatusJob = { id: 'j', jobNo: '1', buyer: 'B', styleNo: 'S', merchandiser: null, qty: 300, ccd: '2027-01-10', work: '', shipped: false, count: 2, total: { cut: 210, cutBal: 90, ship: 50, shipBal: 250 }, colours: [{ color: 'Black', qty: 200, cut: 210, cutBal: 0 }, { color: 'White', qty: 100, cut: 0, cutBal: 100 }], pos: [{ po: 'P1', qty: 100, ccd: null, ship: 50, shipBal: 50 }, { po: 'P2', qty: 200, ccd: null, ship: 0, shipBal: 200 }] };

test('a colour has its own figures, the job its own total', () => {
  const rows = statusRows([job], 'colour'); assert.deepEqual(rows.map((r) => [r.color, r.qty, r.fig.cutBal]), [['Black', 200, 0], ['White', 100, 100]]);
  assert.equal(totalOf(rows, 'cutBal'), 90); assert.equal(totalOf(rows, 'qty'), 300); assert.equal(totalOf(rows, 'emb'), null);
});
test('a PO has its own shipment; the figures of the job are counted once', () => {
  const rows = statusRows([job], 'po'); assert.deepEqual(rows.map((r) => [r.po, r.fig.cut, r.fig.ship, r.fig.shipBal]), [['P1', 210, 50, 50], ['P2', undefined, 0, 200]]);
  assert.deepEqual(statusRows([{ ...job, pos: [] }], 'po').map((r) => [r.po, r.qty, r.fig.ship]), [['', 300, 50]]);
});
