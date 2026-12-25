import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate } from './packing.rules';

const pos = [{ id: 'b', qty: 500, ccd: '2026-12-20' }, { id: 'a', qty: 300, ccd: '2026-12-10' }];
const of = (ships: { date: string; qty: number }[]) => { const r = allocate(pos, ships); return { a: r.pos.get('a')!, b: r.pos.get('b')!, parts: r.parts }; };
test('the earliest ship date is filled first, and every part knows if it was late', () => {
  const r = of([{ date: '2026-12-15', qty: 200 }, { date: '2026-12-09', qty: 200 }]);
  assert.deepEqual([r.a.shipped, r.a.doneOn, r.b.shipped, r.b.doneOn], [300, '2026-12-15', 100, null]);
  assert.deepEqual(r.parts, [{ date: '2026-12-09', qty: 200, late: false, po: 'a' }, { date: '2026-12-15', qty: 100, late: true, po: 'a' }, { date: '2026-12-15', qty: 100, late: false, po: 'b' }]);
});
test('97% closes an order, more than ordered stays with the last one, a corrected entry leaves nothing', () => {
  const r = of([{ date: '2026-12-09', qty: 291 }]); assert.equal(r.a.doneOn, '2026-12-09');
  assert.equal(of([{ date: '2026-12-09', qty: 900 }]).b.shipped, 600);
  assert.deepEqual(of([{ date: '2026-12-09', qty: 50 }, { date: '2026-12-09', qty: -50 }]).parts, []); assert.deepEqual(allocate([], [{ date: '2026-12-09', qty: 5 }]).parts, []);
});
test('pieces with a PO number go to that order, the others fill what is left', () => {
  const named = pos.map((p) => ({ ...p, no: p.id === 'a' ? 'PO-1' : 'PO-2' })), r = allocate(named, [{ date: '2026-12-08', qty: 250 }, { date: '2026-12-09', qty: 400, po: ' po-2 ' }, { date: '2026-12-10', qty: 10, po: 'gone' }]);
  assert.deepEqual([r.pos.get('a')!.shipped, r.pos.get('b')!.shipped], [260, 400]); assert.equal(r.parts[0].date, '2026-12-08');
  const back = allocate(named, [{ date: '2026-12-09', qty: 400, po: 'PO-2' }, { date: '2026-12-09', qty: -400, po: 'PO-2' }]); assert.deepEqual(back.parts, []); // a reversed entry
});
