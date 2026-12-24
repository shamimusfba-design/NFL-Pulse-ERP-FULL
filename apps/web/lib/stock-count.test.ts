import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRacks, onShelves } from '../components/fabric/shelves';
import { countChanges, countSheet, readCount, shelfOf } from '../components/fabric/stock-count';

const racks = defaultRacks('finished');
const row = (i: number, booked: number, at: { k: string; kg: number }[] = []) => ({ i, b: 'OVS', j: `4800${i}`, c: 'Black', fabric: 'S/J', at, booked, physical: Math.max(0, booked), noShelf: Math.max(0, booked - at.reduce((a, x) => a + x.kg, 0)) });
const rows = [row(0, 100, [{ k: '10-S03', kg: 60 }]), row(1, 50), row(2, -20), row(3, 30, [{ k: '1-S01', kg: 30 }])];
const fill = (f: (cells: any[]) => [unknown, string?]) => countSheet(rows).map((c, k) => { if (!k) return c; const [n, to] = f(c); return [...c.slice(0, 10), n, to || '']; }) as unknown[][];
/** Stock and shelves of a line after the count was saved. */
const after = (i: number, c: ReturnType<typeof countChanges>) => { const r = rows[i], m = new Map(r.at.map((x) => [x.k, x.kg])); for (const [k, v] of onShelves('finished', { adj: c.adj, mv: c.mv }).get(i) || []) m.set(k, (m.get(k) || 0) + v); return { kg: r.booked + c.adj.filter((x) => x.i === i).reduce((a, x) => a + x.kg, 0), at: Object.fromEntries([...m].filter(([, v]) => Math.abs(v) > 0.01)) }; };

test('the sheet has a row for every shelf, by shelf, and leaves out empty lines', () => {
  assert.deepEqual(countSheet(rows).slice(1).map((c) => [c[0], c[8], c[9]]), [[4, '1.1', 30], [1, '10.3', 60], [1, '', 40], [2, '', 50]]);
});
test('shelves are found by the name the store writes', () => {
  assert.deepEqual(['10.3', '13c3', '13 C3', 'ncl st', 'Tin Shed', '99.9', '13.3'].map((x) => shelfOf(x, racks)), ['10-S03', '13C-S03', '13C-S03', 'NCL ST-S01', 'Tin Shed-S01', undefined, undefined]);
});
test('counted quantities and shelves become the stock', () => {
  const read = readCount(fill((c) => (c[0] === 1 ? (c[8] ? [45] : [40, '2.1']) : c[0] === 2 ? [70, 'CB'] : [30, '1.2'])), rows, racks, false); assert.deepEqual(read.errors, []);
  const c = countChanges(read.lines, rows, 'count', {});
  assert.deepEqual(after(0, c), { kg: 85, at: { '10-S03': 45, '2-S01': 40 } });
  assert.deepEqual(after(1, c), { kg: 70, at: { 'CB-S01': 70 } });
  assert.deepEqual(after(3, c), { kg: 30, at: { '1-S02': 30 } });
  assert.deepEqual([c.less, c.more], [15, 20]);
});
test('a blank row is not counted, or gone when the store says so', () => {
  const sheet = fill(() => ['']); assert.equal(readCount(sheet, rows, racks, false).lines.length, 0); assert.equal(readCount(sheet, rows, racks, false).blank, 4);
  const c = countChanges(readCount(sheet, rows, racks, true).lines, rows, 'cut', {});
  assert.deepEqual([0, 1, 3].map((i) => after(i, c)), [0, 1, 3].map(() => ({ kg: 0, at: {} }))); assert.equal(c.less, 180);
});
test('a wrong row is named and nothing is guessed', () => {
  const err = (f: Parameters<typeof fill>[0]) => readCount(fill(f), rows, racks, false).errors.join();
  assert.match(err((c) => (c[0] === 2 ? ['abc'] : [''])), /"abc" is not a quantity/);
  assert.match(err((c) => (c[0] === 2 ? [5, '99.9'] : [''])), /no shelf "99.9"/);
  assert.match(err((c) => (c[8] === '10.3' ? [5] : [''])), /fill "Counted" on all its rows/);
  const moved = fill(() => [1]); moved[1][2] = '99999'; assert.match(readCount(moved, rows, racks, false).errors.join(), /line 4 is 48003 Black/);
  assert.throws(() => readCount([['Job', 'Kg']], rows, racks, false), /Use the count sheet/);
});
