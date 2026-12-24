import assert from 'node:assert/strict';
import test from 'node:test';
import { byDayBuyer, cutRows, NO_CUT, picks, QualityRow, qualitySum } from './reports';

const row = (x: Partial<QualityRow>): QualityRow => ({ id: 'a', jobNo: '1', styleNo: 'S', buyer: 'ONLY', merchandiser: 'Mina', checked: 100, defects: 2, audits: 1, failed: 0, audited: 50, auditDefective: 1, reject: 0, last: null, defectList: [{ name: 'Oil', qty: 2 }], days: [{ date: '2026-12-20', checked: 100, defects: 2 }], ...x });
const rows = [row({}), row({ id: 'b', jobNo: '2', buyer: 'OVS', merchandiser: null, checked: 900, defects: 90, audited: 0, auditDefective: 0, defectList: [{ name: 'Hole', qty: 80 }, { name: 'Oil', qty: 10 }], days: [{ date: '2026-12-20', checked: 900, defects: 90 }] })];

test('DHU adds the pieces first and follows the filter', () => {
  assert.equal(qualitySum(rows).dhu, 9.2); assert.equal(qualitySum(cutRows(rows, { ...NO_CUT, buyer: 'ONLY' })).dhu, 2); assert.equal(qualitySum(rows).oql, 2); assert.equal(qualitySum([]).dhu, null);
  assert.deepEqual(qualitySum(rows).defects, [{ name: 'Hole', qty: 80 }, { name: 'Oil', qty: 12 }]); assert.deepEqual(qualitySum(rows).days, [{ date: '2026-12-20', dhu: 9.2 }]);
});
test('a choice never leads to an empty report', () => { assert.deepEqual(picks(rows, { ...NO_CUT, mr: 'Mina' }, 'buyer'), ['ONLY']); assert.deepEqual(picks(rows, NO_CUT, 'buyer'), ['ONLY', 'OVS']); });
test('merchandisers of one buyer and day become one row', () => assert.deepEqual(byDayBuyer([{ date: 'd', buyer: 'A', merchandiser: 'x', CUT: 5 }, { date: 'd', buyer: 'A', merchandiser: null, CUT: 7 }], ['CUT']), [{ id: 'd|A', date: 'd', buyer: 'A', CUT: 12 }]));
