import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Placed } from './outside';
import { LISTS } from './lists';
import { approvals, byPlace, PrintPart, printRows, PrintRun, toHand } from './print-desk';
import { PRINT_PLACES } from './print-house';

const place = new Map<string, Placed>([['a', { jobNo: '100', buyer: 'Only', styleNo: 'S', merchandiser: null, ccd: null, floor: null, lineId: null, lineName: null, sewingStart: '2026-12-26' }]]);
const part = (o: Partial<PrintPart> = {}): PrintPart => ({ id: 'p', styleId: 'a', color: 'Red', part: 'Chest', qty: 1000, perGarment: 1, places: ['M/C-1'], screens: 4, strokes: 2, cycles: 1, bodySize: 1, workers: 6, sizeSets: 0, bulkOk: '2026-12-20', buyerOk: null, washOn: null, washPassed: null, washes: null, remarks: null, updatedByName: null, panels: 1000, came: 800, back: 100, printed: 600, reject: 0, last: null, target: 200, ...o });
const run = (o: Partial<PrintRun> = {}): PrintRun => ({ id: 'r', programId: 'p', date: '2026-12-25', place: 'M/C-1', hour: null, workers: 6, hours: 2, target: 400, qty: 350, rejectQty: 5, opening: false, remarks: null, reversalOfId: null, createdByName: null, ...o });

test('the server has the same print rules', () => assert.equal(readFileSync(new URL('./print-house.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../api/src/production/print.rules.ts', import.meta.url), 'utf8')));
test('the tables and machines are the start of their list', () => assert.deepEqual(LISTS.PRINT_PLACE.start, PRINT_PLACES));
test('load and target of every machine', () => {
  const rows = printRows([part(), part({ id: 'q', part: 'Sleeve', perGarment: 2, panels: 2000, came: 1600, printed: 1000, places: ['M/C-1', 'Table'], screens: null }), part({ id: 'x', styleId: 'gone' })], place), [m1, table, idle] = byPlace(['M/C-1', 'Table', 'Manual'], rows, [run(), run({ id: 's', target: null, qty: 90 })]);
  assert.equal(rows.length, 2); assert.deepEqual([m1.printed, m1.target, m1.pct, m1.tone, m1.left, m1.hours, m1.unknown], [440, 400, 88, 'mid', 900, 2, 1]); assert.deepEqual([table.left, table.hours, table.pct, table.tone], [500, null, null, '']); assert.equal(idle.parts.length, 0);
  assert.deepEqual(toHand(rows).map((r) => r.ready), [400]); // the sleeves of 500 garments, 100 are back
});
test('the approval that sewing needs first', () => { const l = approvals(printRows([part(), part({ id: 'q', bulkOk: null, printed: 0 })], place), '2026-12-25'); assert.deepEqual(l.map((r) => [r.id, r.state, r.tone]), [['q', 'APPROVAL', 'mid']]); });
