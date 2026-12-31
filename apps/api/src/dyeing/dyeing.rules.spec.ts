import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asOfDay, checkQuantity, checkSlice, figuresOf, labdipApproved, machinesOf, uiRolesOf } from './dyeing.rules';
import { gateOf, isComplete, lotsOf, madeOf, needOf, recordOf, shortOf, worstOf } from './lots';

const keys: Record<string, string> = { L1: '48104|Black', L2: '48110|Black', L3: '48651|White' };
const ctx = (ui: string[], state: Record<string, any> = {}, sms: Record<string, string> = {}) => ({ ui, lineKey: (id: string) => keys[id] ?? null, state, sms });
const day = '2026-10-29';

test('ERP role codes map to desk roles; admin gets all', () => {
  assert.deepEqual(uiRolesOf(['DYEING_PLANNER']), ['Dyeing Planner']);
  assert.deepEqual(uiRolesOf(['LAB', 'MERCH_BULK']), ['Testing Lab', 'Merchandiser']);
  assert.equal(uiRolesOf(['ADMIN']).length, 9);
  assert.deepEqual(uiRolesOf(['SEWING']), []);
});

test('entries: each entry type belongs to its section', () => {
  const add = (t: string, extra: object = {}) => ({ L1: [{ t, d: day, q: 500, ...extra }] });
  assert.deepEqual(checkSlice('ent', {}, add('dye'), ctx(['Dyeing Production'])), []);
  assert.match(checkSlice('ent', {}, add('giss'), ctx(['Dyeing Production']))[0], /Greige Store/);
  assert.deepEqual(checkSlice('ent', {}, add('giss'), ctx(['Greige Store'])), []);
  assert.match(checkSlice('ent', {}, add('gsub'), ctx(['Greige Store'])).join(), /factory/);
  assert.match(checkSlice('ent', {}, { L1: [{ t: 'dye', d: day, q: 0 }] }, ctx(['Dyeing Production'])).join(), /more than 0/);
  assert.match(checkSlice('ent', {}, { X9: [{ t: 'dye', d: day, q: 5 }] }, ctx(['Dyeing Production'])).join(), /does not exist/);
});

test('delivery gate: lab test + final inspection, or conditional release', () => {
  const dlv = { L1: [{ t: 'dlv', d: day, q: 100 }] };
  assert.match(checkSlice('ent', {}, dlv, ctx(['Dyeing Production'])).join(), /testing lab pass/);
  const half = { tests: { '48104|Black': { res: 'Pass' } } };
  assert.equal(gateOf('48104|Black', { b: '', d: '' }, half).ok, false);
  const both = { tests: { '48104|Black': { res: 'Pass' } }, fqc: { '48104|Black': { res: 'Pass' } } };
  assert.deepEqual(checkSlice('ent', {}, dlv, ctx(['Dyeing Production'], both)), []);
  assert.deepEqual(checkSlice('ent', {}, dlv, ctx(['Dyeing Production'], { cond: { '48104|Black': { n: 'Buyer OK by mail' } } })), []);
});

test('quality records belong to their own section and need findings when not passed', () => {
  assert.match(checkSlice('tests', {}, { '48104|Black': { res: 'Pass', d: day } }, ctx(['Dyeing Lab']))[0], /Testing Lab/);
  assert.deepEqual(checkSlice('tests', {}, { '48104|Black': { res: 'Pass', d: day } }, ctx(['Testing Lab'])), []);
  assert.match(checkSlice('fqc', {}, { '48104|Black': { res: 'Fail' } }, ctx(['Finishing QC'])).join(), /findings/);
  assert.match(checkSlice('tests', {}, { '48104|Black': { res: 'Pass' } }, ctx(['Testing Lab'])).join(), /date/);
  assert.match(checkSlice('labdip', {}, { '48104|Black': { st: 'Approved' } }, ctx(['Dyeing Production']))[0], /Dyeing Lab or Merchandiser/);
  assert.match(checkSlice('cond', {}, { '48104|Black': { n: '', d: day } }, ctx(['Merchandiser'])).join(), /reason/);
  assert.match(checkSlice('rft', [{ res: 'RFT' }], [], ctx(['Dyeing Lab'])).join(), /only be added/);
});

test('work orders: planner creates, Planning & Control approves, approved WO is locked', () => {
  const wo = { no: 'DWO-26-0001', route: 'In-house', fac: 'NFL', rows: ['L1'], st: 'Awaiting approval' };
  assert.deepEqual(checkSlice('wos', [], [wo], ctx(['Dyeing Planner'])), []);
  assert.match(checkSlice('wos', [], [wo], ctx(['Greige Store'])).join(), /Dyeing Planner creates/);
  assert.match(checkSlice('wos', [], [{ ...wo, fac: 'Newage' }], ctx(['Dyeing Planner'])).join(), /must be NFL/);
  assert.deepEqual(checkSlice('wos', [wo], [{ ...wo, st: 'Approved' }], ctx(['Planning & Control'])), []);
  assert.match(checkSlice('wos', [wo], [{ ...wo, st: 'Approved' }], ctx(['Testing Lab'])).join(), /Planning & Control/);
  const ap = { ...wo, st: 'Approved' };
  assert.match(checkSlice('wos', [ap], [], ctx(['Dyeing Planner'])).join(), /cancel it with a reason/);
  const gone = { ...wo, st: 'Cancelled', why: 'Wrong factory' }, by = (was: any, now: any, role = 'Planning & Control', state = {}) => checkSlice('wos', [was], [now], { ...ctx([role]), state } as any).join();
  assert.equal(by(wo, gone, 'Dyeing Planner'), ''); assert.match(by(wo, { ...gone, why: ' ' }), /Write why/); assert.match(by(gone, wo), /is cancelled/); assert.match(by(gone, ap), /is cancelled/);
  assert.equal(by(ap, gone), ''); assert.match(by(ap, gone, 'Dyeing Planner'), /only Planning & Control/); assert.match(by(ap, gone, 'Planning & Control', { ent: { L1: [{ t: 'dye', q: 5 }] } }), /has started/);
  assert.match(checkSlice('wos', [ap], [{ ...ap, fac: 'X' }], ctx(['Dyeing Planner'])).join(), /cannot be changed/);
});

test('machine board: safe load, lab dip gate, issued cards locked', () => {
  const ok = { labdip: { '48104|Black': { st: 'Approved' }, '48110|Black': { st: 'Approved' } }, set: { maxl: 85 } };
  // owner example: 200 + 300 + 150 kg black in one batch on the 1050 kg machine (safe load 892 kg)
  const b = { id: 'b1', m: 'MC-06', d: day, parts: [{ i: 'L1', kg: 200 }, { i: 'L2', kg: 300 }, { i: 'L1', kg: 150 }] };
  assert.deepEqual(checkSlice('batches', [], [b], ctx(['Dyeing Planner'], ok)), []);
  assert.match(checkSlice('batches', [], [{ ...b, parts: [{ i: 'L1', kg: 900 }] }], ctx(['Dyeing Planner'], ok)).join(), /over the safe load/);
  assert.match(checkSlice('batches', [], [{ ...b, parts: [{ i: 'L3', kg: 100 }] }], ctx(['Dyeing Planner'], ok)).join(), /not approved/);
  assert.equal(labdipApproved('48651|White', {}, { '48651|White': 'Approved' }), true); // approved at SMS stage
  assert.deepEqual(checkSlice('batches', [], [{ ...b, parts: [{ i: 'L3', kg: 100 }] }], ctx(['Dyeing Planner'], ok, { '48651|White': 'Approved' })), []);
  const issued = { ...b, conf: true, card: 'BC-261029-001' };
  assert.match(checkSlice('batches', [issued], [], ctx(['Dyeing Planner'], ok)).join(), /already issued/);
  assert.match(checkSlice('batches', [], [b], ctx(['Dyeing Production'], ok)).join(), /Dyeing Planner/);
});

test('records read back from PostgreSQL (keys re-ordered) are not seen as changed', () => {
  const wo = { no: 'DWO-26-0001', route: 'In-house', fac: 'NFL', rows: ['L1'], st: 'Approved', apBy: 'Planning & Control' };
  const fromDb = { apBy: 'Planning & Control', fac: 'NFL', no: 'DWO-26-0001', route: 'In-house', rows: ['L1'], st: 'Approved' };
  const wo2 = { no: 'DWO-26-0002', route: 'Subcontract', fac: 'Newage', rows: ['L2'], st: 'Awaiting approval' };
  assert.deepEqual(checkSlice('wos', [fromDb], [wo, wo2], ctx(['Dyeing Planner'])), []);
});

test('quantities: report plus entries, and what cannot be right', () => {
  const line = { rb: 400, rt: 400, gb: 420, df: 'NFL', dt: 100, vt: 50, aop: ['Prime', '', '', 80, '', '', 30, 0] }, f = figuresOf(line, [{ t: 'dye', d: day, q: 200 }, { t: 'offer', d: day, q: 150 }, { t: 'dlv', d: day, q: 100 }]);
  assert.deepEqual([f.required, f.dyed, f.offered, f.delivered, f.process.aop], [400, 300, 50, 150, { sent: 80, back: 30 }]);
  const bad = (t: string, q: number, k = '') => checkQuantity(f, { t, d: day, q, k });
  assert.equal(bad('dye', 300), null); assert.match(bad('dye', 400)!, /too much/); assert.equal(bad('dlv', 150), null); assert.match(bad('dlv', 200)!, /not delivered yet/); assert.match(bad('offer', 200)!, /not offered yet/);
  assert.match(bad('drcv', 10)!, /No greige was sent/); assert.equal(bad('prcv', 50, 'aop'), null); assert.match(bad('prcv', 90, 'aop')!, /still at the process/); assert.match(bad('prcv', 10, 'brush')!, /Nothing was sent/);
});
test('saved entries are never changed or removed on the desk', () => {
  const e = { t: 'dye', d: day, q: 5 };
  assert.match(checkSlice('ent', { L1: [e] }, {}, ctx(['Dyeing Planner'])).join(), /./); assert.match(checkSlice('ent', { L1: [e] }, { L1: [{ ...e, q: 6 }] }, ctx(['Dyeing Planner'])).join(), /./);
  assert.deepEqual(checkSlice('ent', { L1: [e] }, { L1: [e, e] }, ctx(['Dyeing Planner'])), []);
});
test('machines and rules: only the planner or management, only sensible values', () => {
  assert.equal(machinesOf({}).length, 20); assert.equal(machinesOf({ mc: [{ id: 'A', cap: 5 }] }).length, 1);
  assert.match(checkSlice('mc', [], [{ id: 'A', cap: 500, brand: '' }], ctx(['Testing Lab'])).join(), /Dyeing Planner/); assert.notDeepEqual(checkSlice('mc', [], [{ id: 'A', cap: 0, brand: '' }], ctx(['Dyeing Planner'])), []);
  assert.notDeepEqual(checkSlice('set', {}, { maxl: 150 }, ctx(['Dyeing Planner'])), []); assert.notDeepEqual(checkSlice('rev', {}, { L1: [] }, ctx(['Dyeing Planner', 'Management'])), []);
});
test('the figures are as new as the last entry, never in the future', () => {
  assert.deepEqual([asOfDay('2026-09-29', {}, '2026-12-24'), asOfDay('2026-09-29', { a: [{ t: 'dye', d: '2026-12-20', q: 1 }, { t: 'dye', d: '2027-01-20', q: 1 }] }, '2026-12-24')], ['2026-09-29', '2026-12-20']);
});

const pass = (d = day) => ({ res: 'Pass', d }), dye = (b: string, q: number, d = day, more = {}) => ({ t: 'dye', d, q, b, ...more }), out = (b: string, q: number, more = {}) => ({ t: 'dlv', d: day, q, ...(b ? { b } : {}), ...more });
test('batches: the report has one, every entry adds to its own, kg without a batch take the oldest', () => {
  const line = { bn: 'B1', dt: 100, vt: 40 }, of = (l: any[]) => lotsOf(line, l).map((x) => [x.b, x.dyed, x.delivered, x.left]);
  assert.deepEqual(of([dye('bc-2', 200), dye('', 50)]), [['B1', 100, 40, 60], ['BC-2', 200, 0, 200], ['', 50, 0, 50]]);
  assert.deepEqual(of([dye('BC-2', 200), out('', 100)]), [['B1', 100, 100, 0], ['BC-2', 200, 40, 160]]);
  assert.deepEqual(of([dye('', 50), out('-', 20)]), [['B1', 100, 40, 60], ['', 50, 20, 30]]);
  assert.deepEqual(lotsOf({ bn: 'B1', dt: 300, vt: 0 }, [], [{ ...dye('BC-2', 200), x: { inc: true } }]).map((x) => [x.b, x.dyed]), [['B1', 100], ['BC-2', 200]]); // a new report does not melt the batches together
  assert.deepEqual(lotsOf({ bn: 'B1', dt: 300, vt: 0 }, [], [{ ...dye('BC-2', 200), x: {} }]).map((x) => x.b), ['B1']); // reversed
});
test('delivery gate by batch: a passed batch does not open the next one', () => {
  const key = '48104|Black', state = { tests: { [`${key}|A`]: pass() }, fqc: { [`${key}|A`]: pass() } }, c = { ...ctx(['Dyeing Production'], state), line: () => ({ rb: 1000, rt: 1000, gb: 1100 }) }, had = [dye('A', 300), dye('B', 300)], add = (e: any) => checkSlice('ent', { L1: had }, { L1: [...had, e] }, c).join();
  assert.equal(add(out('A', 200)), ''); assert.match(add(out('B', 200)), /48104 · Black · B needs testing lab pass/); assert.match(add(out('', 200)), /Choose the batch: A, B/); assert.match(add(out('C', 200)), /Batch C is not dyed/); assert.match(add(out('A', 400)), /Only 300 kg of batch A/);
  assert.match(checkSlice('ent', { L1: had }, { L1: [...had, { t: 'offer', d: day, q: 400, b: 'B' }] }, c).join(), /Only 300 kg of batch B/);
  assert.equal(checkSlice('ent', { L1: had }, { L1: [...had, out('B', 200)] }, { ...c, state: { cond: { [`${key}|B`]: { n: 'Buyer agrees', d: day } } } }).join(), '');
});
test('a result covers only what was dyed up to its day', () => {
  const k = 'J|C', lot = (b: string, d: string) => ({ b, d });
  assert.equal(recordOf({ [k]: pass('2026-10-10') }, k, lot('A', '2026-10-09'))?.res, 'Pass'); // a result of the colour from before batches
  assert.equal(recordOf({ [k]: pass('2026-10-10') }, k, lot('A', '2026-10-11')), null); assert.equal(recordOf({ [k]: { ...pass('2026-10-10'), b: '' } }, k, lot('A', '2026-10-09')), null);
  assert.equal(recordOf({ [k]: { res: 'Pass' } }, k, lot('B1', ''))?.res, 'Pass'); assert.equal(recordOf({ [`${k}|A`]: pass('2026-10-10') }, k, lot('A', '2026-10-12')), null);
  assert.deepEqual([worstOf(['Pass', 'Hold', 'Fail']), worstOf(['Pass', null]), worstOf(['Pass']), worstOf([])], ['Fail', null, 'Pass', null]);
});
test('body and rib apart: more body never hides a short rib', () => {
  const line = { rb: 1000, rl: 100, rt: 1100, db: 1100, dl: 100, dt: 1200, vb: 900, vl: 20, vt: 920 }, need = needOf(line), short = (l: any[] = []) => shortOf(need, madeOf(line, l, 'v'));
  assert.deepEqual(short(), { body: 100, lrib: 80, sj: 0 }); const s = short([out('', 200, { body: 200 })]); assert.deepEqual(s, { body: 0, lrib: 80, sj: 0 }); assert.equal(isComplete(need, s), false);
  assert.deepEqual(short([out('', 90)]), { body: 50, lrib: 40, sj: 0 }); // kg without a part cover all parts alike
  assert.equal(isComplete(need, short([out('', 179, { body: 100, lrib: 79 })])), true);
  assert.deepEqual(shortOf(needOf({ rt: 500 }), madeOf({ vt: 100, vl: 100 }, [], 'v')), { body: 400, lrib: 0, sj: 0 });
  const c = { ...ctx(['Dyeing Production'], { cond: { '48104|Black': { n: 'x', d: day } } }), line: () => line };
  assert.match(checkSlice('ent', {}, { L1: [out('', 150, { lrib: 150 })] }, c).join(), /lycra rib is dyed/); assert.match(checkSlice('ent', {}, { L1: [out('', 150, { body: 100 })] }, c).join(), /add up/);
});
