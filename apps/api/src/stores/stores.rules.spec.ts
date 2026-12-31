import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asOfDay, checkSlice, Ctx, uiRolesOf } from './stores.rules';

const G = [{ b: 'OVS', j: '47742', c: 'Lilac', ft: 'S/J', rq: 500, iq: 100, gq: 900 }, { b: 'OVS', j: '47743', c: 'Navy', ft: 'S/J', rq: 0, iq: 0, gq: 400 }];
const F = [{ b: 'BS-NMT', j: '48104', c: 'Black', f: 'S/J', vb: 300, vl: 0, vs: 0 }];
const gctx = (ui: string[], state: any = {}): Ctx => ({ desk: 'GREIGE', ui, demo: false, lines: { G, A: [{ q: 50 }] }, state, today: '2026-10-30' });
const fctx = (ui: string[], state: any = {}): Ctx => ({ desk: 'FINISHED', ui, demo: false, lines: { F, R: [] }, state, today: '2026-10-30' });
const ch = { id: 'k1', i: 1, ch: '2700', src: 'Khadiza', kg: 300, st: 'Pending' };

test('desk roles come from ERP role codes; the two stores are separate', () => {
  assert.deepEqual(uiRolesOf('GREIGE', ['GREIGE_STORE']), ['Greige Store']);
  assert.deepEqual(uiRolesOf('FINISHED', ['GREIGE_STORE']), []);
  assert.deepEqual(uiRolesOf('FINISHED', ['CUTTING']), ['Cutting']);
});

test('knitting challan → store accepts; subcontract must go to QC; QC by Knit Quality', () => {
  assert.deepEqual(checkSlice('kdel', [], [ch], gctx(['Knitting'])), []);
  assert.match(checkSlice('kdel', [], [ch], gctx(['Greige Store'])).join(), /Knitting posts/);
  const acc = { ...ch, st: 'Accepted', acc: { kg: 298 } };
  assert.match(checkSlice('kdel', [ch], [acc], gctx(['Greige Store'])).join(), /goes to QC/);
  const qcp = { ...ch, st: 'QC pending', acc: { kg: 298 } };
  assert.deepEqual(checkSlice('kdel', [ch], [qcp], gctx(['Greige Store'])), []);
  assert.match(checkSlice('kdel', [qcp], [{ ...qcp, st: 'Accepted', qc: { res: 'Pass' } }], gctx(['Greige Store'])).join(), /Knit Quality/);
  assert.match(checkSlice('kdel', [qcp], [{ ...qcp, st: 'Rejected', qc: { res: 'Fail' } }], gctx(['Knit Quality'])).join(), /defects/);
  assert.match(checkSlice('kdel', [ch], [{ ...ch, kg: 999 }], gctx(['Greige Store'])).join(), /only the receipt/);
});

test('delivery requests and partial deliveries; cannot deliver more than stock', () => {
  const q = { id: 'q1', no: 'GR-0001', type: 'Subcontract WO', ref: 'DWO-12', i: 0, kg: 500, fac: 'Newage', st: 'Open' };
  assert.deepEqual(checkSlice('req', [], [q], gctx(['Dyeing Planner'])), []);
  assert.match(checkSlice('req', [], [{ ...q, fac: 'NFL' }], gctx(['Dyeing Planner'])).join(), /subcontract factory/);
  const d1 = { no: 'GD-1', req: 'q1', i: 0, kg: 300 };
  assert.deepEqual(checkSlice('giss', [], [d1], gctx(['Greige Store'], { req: [q], giss: [d1] })), []);
  const d2 = { no: 'GD-2', req: 'q1', i: 0, kg: 150 }; // stock 500-100-300 = 100 left
  assert.match(checkSlice('giss', [d1], [d1, d2], gctx(['Greige Store'], { req: [q], giss: [d1, d2] })).join(), /Not enough greige/);
  assert.match(checkSlice('giss', [d1], [], gctx(['Greige Store'], { req: [q], giss: [] })).join(), /cannot be changed or removed/);
});

test('finished: cutting OK + shipment passed before reuse; cutting issue limited to stock', () => {
  const cut = { no: 'FI-1', i: 0, lot: 'CL-1', body: 250 };
  assert.deepEqual(checkSlice('cut', [], [cut], fctx(['Finished Fabric Store'], { cut: [cut] })), []);
  assert.match(checkSlice('cut', [], [{ ...cut, body: 400 }], fctx(['Finished Fabric Store'], { cut: [{ ...cut, body: 400 }] })).join(), /More than the stock/);
  const fre = { 0: { kg: 50, ship: '2026-10-20' } };
  assert.match(checkSlice('fre', {}, fre, fctx(['Finished Fabric Store'], { cut: [cut], fre })).join(), /cutting is not OK/);
  const ok = { cut: [cut], fre, cutok: { 'BS-NMT|48104': { d: '2026-10-29' } } };
  assert.deepEqual(checkSlice('fre', {}, fre, fctx(['Finished Fabric Store'], ok)), []);
  assert.match(checkSlice('fre', {}, { 0: { kg: 50, ship: '2026-12-01' } }, fctx(['Finished Fabric Store'], ok)).join(), /not passed/);
  assert.match(checkSlice('cutok', {}, { 'BS-NMT|48104': { d: 'x' } }, fctx(['Finished Fabric Store'])).join(), /Cutting confirms/);
});

const ST = ['Finished Fabric Store'];
test('a wrong return from cutting is cancelled with a reason; the issue behind a return stays until then', () => {
  const cut = { no: 'FI-1', i: 0, lot: 'CL-1', body: 250 }, ret = { i: 0, kg: 50, n: 'left' }, off = { i: 0, kg: -50, rev: 'RT-1', why: 'Typed twice' };
  const run = (x: object, who = ['Cutting']) => { const list = [ret, { ...off, ...x }]; return checkSlice('ret', [ret], list, fctx(who, { cut: [cut], ret: list })).join(); };
  assert.equal(run({}), ''); assert.equal(run({}, ST), ''); assert.match(run({ why: '' }), /Write why/); assert.match(run({ kg: -40 }), /same quantity/); assert.match(run({ rev: 'RT-9' }), /not found/);
  const twice = [ret, off, off]; assert.match(checkSlice('ret', [ret, off], twice, fctx(['Cutting'], { cut: [cut], ret: twice })).join(), /already cancelled/);
  const undo = { ...cut, no: 'FI-2', body: -250, rev: 'FI-1', why: 'Wrong job' }, all = (r: any[]) => checkSlice('cut', [cut], [cut, undo], fctx(ST, { cut: [cut, undo], ret: r })).join();
  assert.match(all([ret]), /Cancel that return first/); assert.equal(all([ret, off]), '');
});
const got = { id: 'd1', i: 0, ch: 'D-1', body: 200, st: 'Accepted', acc: { body: 200, shelf: '1-S03' } };
test('shelves: placing, moving and issuing never takes more than a shelf or the store has', () => {
  // 300 kg from the report without a shelf + 200 kg received on 1-S03
  const mv = (x: object, rest: any = {}) => { const m = { id: 'm1', i: 0, ...x }; return checkSlice('mv', [], [m], fctx(ST, { ddel: [got], mv: [m], ...rest })).join(); };
  assert.equal(mv({ to: '2-S01', kg: 300 }), '');
  assert.match(mv({ to: '2-S01', kg: 301 }), /More than this line has/);
  assert.equal(mv({ from: '1-S03', to: '2-S01', kg: 200 }), '');
  assert.match(mv({ from: '1-S03', to: '2-S01', kg: 201 }), /does not have that much/);
  assert.match(mv({ to: 'R21-S01', kg: 5 }), /Unknown shelf/);
  assert.match(checkSlice('mv', [], [{ i: 0, to: '2-S01', kg: 5 }], fctx(['Cutting'], { mv: [{ i: 0, to: '2-S01', kg: 5 }] })).join(), /places fabric/);
  const cut = (x: object) => { const k = { no: 'FI-1', i: 0, lot: 'L', ...x }; return checkSlice('cut', [], [k], fctx(ST, { ddel: [got], cut: [k] })).join(); };
  assert.equal(cut({ body: 150, from: [{ k: '1-S03', kg: 150 }] }), '');
  assert.equal(cut({ body: 300 }), '', 'from the goods without a shelf');
  assert.match(cut({ body: 350 }), /Choose the shelf/);
  assert.match(cut({ body: 210, from: [{ k: '1-S03', kg: 210 }] }), /does not have that much/);
});
test('a wrong issue is cancelled once, with a reason; a wrong receipt goes back to waiting', () => {
  const a = { no: 'FI-1', i: 0, lot: 'L', body: 100 }, b = { no: 'FI-2', i: 0, lot: 'L', body: -100, rev: 'FI-1', why: 'wrong lot' };
  const go = (list: any[]) => checkSlice('cut', [a], list, fctx(ST, { cut: list })).join();
  assert.equal(go([a, b]), '');
  assert.match(go([a, { ...b, why: '' }]), /Write why/);
  assert.match(go([a, { ...b, body: -50 }]), /same quantity/);
  assert.match(go([a, b, { ...b, no: 'FI-3' }]), /already cancelled/);
  const back = { id: 'd1', i: 0, ch: 'D-1', body: 200, st: 'Pending', undo: { why: 'weighed wrong' } };
  assert.deepEqual(checkSlice('ddel', [got], [back], fctx(ST, { ddel: [back] })), []);
  assert.match(checkSlice('ddel', [got], [back], fctx(ST, { ddel: [back], cut: [{ i: 0, body: 450 }] })).join(), /already been given out/);
  assert.match(checkSlice('ddel', [got], [{ ...back, undo: undefined }], fctx(ST, { ddel: [back] })).join(), /Write why/);
});
test('stock count and layout', () => {
  const adj = (x: object) => { const k = { i: 0, why: 'count', ...x }; return checkSlice('adj', [], [k], fctx(ST, { adj: [k] })).join(); };
  assert.equal(adj({ kg: -300 }), ''); assert.match(adj({ kg: -301 }), /More than the stock/); assert.match(adj({ kg: 5, why: '' }), /reason/);
  const racks = [{ id: 'A1', place: 'F.ST', shelves: 4 }];
  assert.deepEqual(checkSlice('racks', null, racks, fctx(ST, { racks })), []);
  assert.match(checkSlice('racks', null, racks, fctx(ST, { racks, ddel: [got] })).join(), /1-S03 still has fabric/);
});
test('the figures carry the day of the last entry', () => {
  assert.equal(asOfDay('2026-09-28', {}, '2026-12-24'), '2026-09-28');
  assert.equal(asOfDay('2026-09-28', { kdel: [{ d: '2026-12-01', acc: { d: '2026-12-03' } }], giss: [{ d: '2027-01-01' }], adj: [{ d: '2026-12-20', demo: true }] }, '2026-12-24'), '2026-12-03');
});
test('a count of the whole store is checked in time', () => {
  const n = 6000, F = Array.from({ length: n }, (_, i) => ({ b: 'B', j: String(i), vb: 100 })), adj = F.map((_, i) => ({ id: `a${i}`, i, kg: -40, why: 'count' })), mv = F.map((_, i) => ({ id: `m${i}`, i, to: '1-S01', kg: 60 }));
  const c = { ...fctx(ST, { adj, mv }), lines: { F, R: [] } }, t = Date.now();
  assert.deepEqual([...checkSlice('adj', [], adj, c), ...checkSlice('mv', [], mv, c)], []); assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
  assert.match(checkSlice('mv', [], [{ ...mv[0], kg: 61 }], { ...c, state: { ...c.state, mv: [{ ...mv[0], kg: 61 }] } }).join(), /More than this line has/);
});
