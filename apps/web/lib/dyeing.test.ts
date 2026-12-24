import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dyeingRows, suggestBatches } from '../components/fabric/desk';
import { Card, cutLines, dyeChoices, entryRows, flowOf, kgOf, limitsOf, linesOf, loadPct, machineTiles, onTimePct, outside, reportOf, sheetRows, stages, within } from './dyeing';
import { NO_FILTER } from './quality';

const report = [
  { id: 'a', b: 'BS-ONL-Main', j: '48104', c: 'Black', f: 'S/J', rb: 1000, rt: 1000, gb: 1100, df: 'NFL', bn: 'B1', dd: '2026-10-01', dt: 600, vt: 200, ae: '2026-10-03', tpe: '2026-10-02', mr: 'Rina' },
  { id: 'b', b: 'OVS', j: '48200', c: 'Navy', f: 'Fleece', rb: 500, rt: 500, gb: 560, df: 'Newage', sd: '2026-10-01', sq: 560, dt: 0, tpe: '2026-12-30', mr: 'Karim' },
  { id: 'c', b: 'OVS', j: '48201', c: 'White', f: 'S/J', rb: 300, rt: 300, gb: 330, df: '', tpe: '2026-12-28', mr: 'Karim' },
  { id: 'd', b: 'OVS', j: '48202', it: 'Collar', rb: 0, rt: 0 },
];
const build = (s: any = {}) => linesOf(dyeingRows(report, s, {}, '2026-10-05'), s.ent || {}, { 48104: { ship: '2026-11-01' } });

test('lines carry shipment, stage and what is out of the house', () => {
  const l = build();
  assert.deepEqual(l.map((x) => x.status), ['Partly delivered', 'At subcontract', 'Plan pending', 'Item']);
  assert.deepEqual([l[0].ship, l[0].late, l[1].held, l[2].held], ['2026-11-01', 3, 560, 0]);
  assert.deepEqual(outside(l).map((o) => [o.what, o.name, o.kg]), [['Dyeing', 'Newage', 560]]);
  assert.deepEqual(outside(build({ ent: { b: [{ t: 'drcv', d: '2026-10-05', q: 520 }] } })), []); // 7% is the loss of dyeing, not fabric at the factory
  assert.deepEqual(outside(build({ ent: { a: [{ t: 'psend', k: 'aop', f: 'Prime', d: '2026-10-05', q: 300 }] } })).map((o) => [o.what, o.name, o.kg]), [['Dyeing', 'Newage', 560], ['AOP', 'Prime', 300]]);
});
test('filters by merchandiser, factory, stage and words; choices only from open lines', () => {
  const l = build(), ids = (f: object) => cutLines(l, { ...NO_FILTER, ...f }).map((x) => x.id);
  assert.deepEqual([ids({ mr: 'Karim' }), ids({ floor: 'Newage' }), ids({ line: 'At subcontract' }), ids({ q: '48104 black' }), ids({ q: 'fleece' })], [['b', 'c'], ['b'], ['b'], ['a'], ['b']]);
  assert.deepEqual(dyeChoices(l).map((x) => x.lineName), ['Partly delivered', 'At subcontract', 'Plan pending']);
  assert.equal(stages(l).find((s) => s.status === 'Partly delivered')!.kg, 800);
});
test('the flow has the dates of the report and the entries', () => {
  const ent = { a: [{ id: 'e1', t: 'dye', d: '2026-10-05', q: 100 }, { id: 'e2', t: 'dlv', d: '2026-10-01', q: 200 }] } as any, f = flowOf(build({ ent }), ent);
  assert.deepEqual([kgOf(f, 'dyed'), kgOf(f, 'delivered'), kgOf(within(f, '2026-10-05', '2026-10-05'), 'dyed'), onTimePct(f)], [700, 400, 100, 50]);
  assert.deepEqual(reportOf(f, 'date').map((r) => [r.date, r.dyed, r.delivered]), [['2026-10-05', 100, 0], ['2026-10-03', 0, 200], ['2026-10-01', 600, 200]]);
  assert.equal(onTimePct([]), null);
});
test('machines: an undyed batch of an earlier day is red, a dyed one is done', () => {
  const card = (id: string, m: string, d: string, p: Partial<Card> = {}) => ({ id, m, d, kg: 400, shade: 'Black', c: 'Black', f: '', gsm: '', parts: [{ i: 'a', kg: 400 }], tpe: '', ok: true, conf: true, note: '', jobs: 1, card: id, ...p }) as Card;
  const ms = ['1', '2', '3', '4'].map((id) => ({ id, cap: 500, brand: '', off: id === '4' })), t = machineTiles(ms, [card('x', '1', '2026-10-04'), card('y', '2', '2026-10-05', { dn: '2026-10-05' }), card('z', '3', '2026-10-05', { conf: false })], {}, '2026-10-05', { cyc: 2, maxl: 80 });
  assert.deepEqual(t.map((x) => [x.id, x.tone, x.fill]), [['1', 'due', 0], ['2', 'done', 40], ['3', 'mid', 40]]); assert.equal(loadPct(t, { cyc: 2, maxl: 80 }), 33.3);
});
test('the day sheet stops what cannot be right', () => {
  const l = build(), typed = (id: string, t: object) => sheetRows(l, { [id]: t } as any);
  assert.deepEqual(typed('a', { dyed: '300', offered: '100' }).rows, [{ lineId: 'a', t: 'dye', q: 300 }, { lineId: 'a', t: 'offer', q: 100 }]);
  assert.match(typed('a', { dyed: '2000' }).wrong[0], /too much/); assert.match(typed('a', { body: '100', ch: '1' }).wrong[0], /not released/); assert.match(typed('a', { offered: '900' }).wrong[0], /more to QC/);
  assert.deepEqual(typed('b', { dyed: '500' }).rows, [{ lineId: 'b', t: 'drcv', q: 500, f: 'Newage' }]); assert.match(typed('b', { dyed: '640' }).wrong[0], /too much/);
  const ok = build({ tests: { '48104|Black': { res: 'Pass' } }, fqc: { '48104|Black': { res: 'Pass' } } });
  assert.match(sheetRows(ok, { a: { body: '100' } }).wrong[0], /challan/); assert.deepEqual(sheetRows(ok, { a: { body: '100', lrib: '20', ch: 'C1' } }).rows, [{ lineId: 'a', t: 'dlv', q: 120, ch: 'C1', body: 100, lrib: 20, sj: 0 }]);
  assert.equal(limitsOf(ok[0]).delivered, 465);
});
test('reversed entries stay in the list and do not count', () => {
  const l = build(), rows = entryRows(l, { a: [{ id: 'e1', t: 'dye', d: '2026-10-05', q: 5 }] }, { a: [{ id: 'e2', t: 'dye', d: '2026-10-05', q: 9, x: { by: 'x', at: '', rs: 'wrong' } }, { id: 'e3', t: 'dye', d: '2026-10-04', q: 9, x: { by: 'x', at: '', rs: '', inc: true } }] }, '2026-10-01', '2026-10-31');
  assert.deepEqual(rows.map((r) => [r.id, r.state]), [['e1', 'SAVED'], ['e2', 'REVERSED'], ['e3', 'REPORT']]);
});
test('auto plan leaves a colour that is not confirmed', () => {
  const lines = ['Black', 'TBC'].map((c, i) => ({ id: String(i), b: 'OVS', j: '1', c, rb: 200, rt: 200, gb: 200 })), s = { plan: { 0: { route: 'In-house', fac: 'NFL' }, 1: { route: 'In-house', fac: 'NFL' } }, labdip: { '1|Black': { st: 'Approved' }, '1|TBC': { st: 'Approved' } } };
  assert.deepEqual(suggestBatches(dyeingRows(lines, s, {}, '2026-10-05'), [], [{ id: 'M', cap: 300, brand: '' }], {}, '2026-10-05', () => 'x').made.map((b) => b.c), ['Black']);
});
