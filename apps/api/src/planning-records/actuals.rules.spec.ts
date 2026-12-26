import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCriticalPathAndRisk } from '../planning.rules';
import { sharesOf, actualsOf, loadsOf, slotOf, spread } from './actuals.rules';

const facts = { orderQty: 1000, moves: [], fabricPct: null, trims: null, steps: {}, auditPassed: null };
const move = (process: string, date: string, qty: number) => ({ process, date, qty });

test('a step is finished on the day the floor reaches 97% of the order, and a correction opens it again', () => {
  const cut = [move('CUT', '2027-01-05', 600), move('CUT', '2027-01-06', 380)];
  assert.deepEqual(actualsOf({ ...facts, moves: cut }).cutting, { start: '2027-01-05', finish: '2027-01-06', done: true });
  assert.equal(actualsOf({ ...facts, moves: [cut[0]] }).cutting.done, false);
  assert.equal(actualsOf({ ...facts, moves: [...cut, move('CUT', '2027-01-07', -100)] }).cutting.done, false);
});
test('a finished step finishes the steps before it, not the steps after it', () => {
  const a = actualsOf({ ...facts, moves: [move('CUT', '2027-01-05', 1000)] });
  assert.ok(a.knitting.done && a.dyeing.done && a.pp.done); assert.equal(a.knitting.finish, undefined); assert.equal(a.sewing, undefined); assert.equal(a.trims, undefined);
  assert.ok(actualsOf({ ...facts, moves: [move('SHIP', '2027-01-09', 1000)] }).final.done);
});
test('fabric and trims come from the stores', () => {
  assert.ok(actualsOf({ ...facts, fabricPct: 98 }).knitting.done); assert.equal(actualsOf({ ...facts, fabricPct: 80 }).dyeing, undefined);
  assert.ok(actualsOf({ ...facts, trims: { items: 4, inHouse: 4 } }).trims.done); assert.equal(actualsOf({ ...facts, trims: { items: 4, inHouse: 3 } }).trims, undefined);
});
test('load: undated work is named, outside work and processes the job does not need are left out, the line plan wins for sewing', () => {
  const s = { id: 'a', quantity: 900, fabricKg: 0, needs: { print: true, emb: false }, planning: { printingStart: '2027-01-04', printingEnd: '2027-01-05', sewingStartDate: '2027-01-10', sewingEnd: '2027-01-12' }, gantt: { lineCode: 'A', startDate: '2027-01-18', finishDate: '2027-01-20' } };
  const r = loadsOf(s, ['knitting', 'cutting', 'printing', 'embroidery', 'sewing']);
  assert.deepEqual(r.undated, ['cutting']); assert.deepEqual(r.loads.map((l) => [l.section, l.start]), [['printing', '2027-01-04'], ['sewing', '2027-01-18']]);
  assert.deepEqual(loadsOf({ ...s, planning: { ...s.planning, outsideProcesses: { printing: { outside: true } } } }, ['printing']), { loads: [], undated: [] });
});
test('load is spread over the working days of the ten-day slots', () => {
  assert.deepEqual(['2027-01-10', '2027-01-11', '2027-01-31'].map(slotOf), ['2027-01-1', '2027-01-2', '2027-01-3']);
  // 8, 9 and 11 January work; 10 January 2027 is a Sunday.
  const out = spread({ styleId: 'a', section: 'cutting', start: '2027-01-08', end: '2027-01-11', qty: 900 }, 0, []);
  assert.equal(out.get('2027-01-1'), 600); assert.equal(out.get('2027-01-2'), 300);
  assert.equal(spread({ styleId: 'a', section: 'cutting', start: '2027-01-08', end: '2027-01-11', qty: 900 }, 0, [{ date: '2027-01-11', name: 'Closed', factor: 0 } as any]).get('2027-01-2'), undefined);
});
test('a late step without dated steps after it uses its spare days first; finished pieces close it', () => {
  const style = { quantity: 1000, purchaseOrders: [{ ccd: new Date('2027-03-31') }], sourceMetadata: { planning: { sewingStartDate: '2027-01-04', sewingEnd: '2027-01-08' } } }, on = (d: string) => new Date(`${d}T00:00:00Z`);
  assert.equal(computeCriticalPathAndRisk(style, on('2027-01-20')).ccdSlipDays, 0);
  const late = computeCriticalPathAndRisk(style, on('2027-03-30')).ccdSlipDays; assert.ok(late > 0 && late < 81, String(late));
  assert.equal(computeCriticalPathAndRisk(style, on('2027-03-30'), { sewing: { done: true, finish: '2027-01-08' } }).ccdSlipDays, 0);
});
test('the finished share counts good pieces, fabric at cutting and trims in house', () => {
  const f = { orderQty: 1000, fabricPct: 55, trims: { items: 4, inHouse: 1 }, steps: {}, auditPassed: null, moves: [{ process: 'CUT', date: '2026-12-01', qty: 700 }, { process: 'CUT', date: '2026-12-02', qty: -100 }, { process: 'SEW', date: '2026-12-03', qty: 1200 }] };
  const s = sharesOf(f); assert.deepEqual([s.cutting, s.sewing, s.printing, s.dyeing, s.trims], [60, 100, 0, 55, 25]);
  assert.deepEqual(sharesOf({ ...f, orderQty: 0, fabricPct: null, trims: null }), {});
});
