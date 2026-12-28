import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canPlan, approvalOf, canAnswer, duesOf, linesOf, markDue, monthsOf, presentOf, spread, targetOf, Unit } from './room.rules';

const D = '2027-01-05', unit = (x: Partial<Unit> = {}): Unit => ({ stage: 'Fabric due', finish: 'Print', track: {}, qty: 10, sewnQty: 0, deliveredQty: 0, kind: 'PP', round: 1, erp: true, accepted: true, cloth: false, trims: 'IN_HOUSE', planned: { cut: false, sew: false }, ...x });
test('present status: each due has its own tick, and the last one opens the cutting', () => {
  assert.deepEqual(presentOf(unit({ accepted: false })), ['To Accept']);
  assert.deepEqual(presentOf(unit()), ['Fabric Due', 'Comments Due', 'Pattern Due']); for (const kind of ['SMS', 'Proto', 'Development']) assert.equal(presentOf(unit({ kind })).length, 3);
  assert.deepEqual(presentOf(unit({ cloth: true, track: { comments: D } })), ['Pattern Due']); const ok = { fabric: D, comments: D, pattern: D };
  assert.deepEqual(presentOf(unit({ track: ok })), ['Need Cut']); assert.deepEqual(presentOf(unit({ track: ok, planned: { cut: true, sew: false } })), ['Cutting Plan']);
});
test('print and embroidery, trims and sewing', () => {
  const cut = { fabric: D, comments: D, pattern: D, cut: D }, both = (track: object, x: Partial<Unit> = {}) => presentOf(unit({ stage: 'Print / Emb due', finish: 'Print + Emb.', track: { ...cut, ...track }, ...x }));
  assert.deepEqual(both({}), ['Cut ok']); assert.deepEqual(both({ printOut: D, embOut: D }), ['Print Send', 'Emb Send']); assert.deepEqual(both({ printOut: D, printIn: D, embOut: D }), ['Emb Send']); assert.deepEqual(both({ printOut: D, printIn: D }), ['Cut ok']);
  const back = { printOut: D, printIn: D, embOut: D, embIn: D }; assert.deepEqual(both(back), ['Ready for Sewing']); assert.deepEqual(both(back, { trims: 'PARTLY_IN_HOUSE' }), ['Print / Emb. ok']); assert.deepEqual(both(back, { planned: { cut: false, sew: true } }), ['Sewing Plan']);
  const solid = unit({ finish: 'Solid', stage: 'Ready for sewing', track: cut }); assert.deepEqual(presentOf(solid), ['Ready for Sewing']); assert.deepEqual(presentOf({ ...solid, trims: 'NOT_STARTED' }), ['Cut ok']);
  assert.deepEqual(presentOf({ ...solid, stage: 'Sewing running', sewnQty: 4 }), ['Sewing Running']); assert.deepEqual(presentOf({ ...solid, stage: 'Sewing running', sewnQty: 4, deliveredQty: 4 }), ['Sewing Running', 'Partial Delivery']); assert.deepEqual(presentOf({ ...solid, stage: 'Sewing ok', sewnQty: 10 }), ['Sewing Complete']); assert.deepEqual(presentOf({ ...solid, sewnQty: 10, deliveredQty: 4 }), ['Partial Delivery']); assert.deepEqual(presentOf({ ...solid, deliveredQty: 10 }), ['Delivery Complete']);
});
test('a line of the monthly report keeps what the report says, also where nobody told about trims', () => {
  const r = (stage: string, x: Partial<Unit> = {}) => presentOf(unit({ erp: false, trims: null, stage, ...x }));
  assert.deepEqual(r('Pattern due'), ['Pattern Due']); assert.deepEqual(r('Trims due'), ['Need Cut']); assert.deepEqual(r('Comments due'), ['Comments Due']); assert.deepEqual(r('Ready for sewing', { finish: null }), ['Ready for Sewing']); assert.deepEqual(r('Ready for sewing', { finish: null, trims: 'ORDERED' }), ['Cut ok']); assert.deepEqual(r('Print / Emb out'), ['Print Send']); assert.deepEqual(r('Print / Emb out', { finish: 'Emb.' }), ['Emb Send']); assert.deepEqual(r('Fabric due', { sewnQty: 4, deliveredQty: 4 }), ['Fabric Due', 'Partial Delivery']);
  assert.deepEqual(r('Fabric due', { track: { cut: D, sewStart: D } }), ['Fabric Due']); // the first pieces were made before the rest
  assert.deepEqual([r('Cancelled'), r('In stock'), r('Approved'), r('T&A pending')], [['Cancelled'], ['In Stock'], ['Delivery Complete'], ['With Planning']]);
  const line = unit({ erp: false, stage: 'Fabric due' }), more = { ...line, track: markDue(line, 'pattern') }; assert.deepEqual(duesOf(more), ['fabric', 'pattern']); assert.deepEqual(duesOf({ ...more, track: { ...more.track, fabric: D } }), ['pattern']); assert.deepEqual(duesOf({ ...line, track: markDue({ ...line, track: { fabric: D } }, 'fabric') }), ['fabric']);
});
test("the buyer's approval", () => {
  const a = (x: object) => approvalOf({ stage: 'Sewing ok', kind: 'PP', qty: 10, deliveredQty: 10, ...x });
  assert.deepEqual([a({ deliveredQty: 4 }), a({}), a({ result: 'APPROVED' }), a({ result: 'REVISE' }), a({ stage: 'Approved', kind: 'Fit' }), a({ kind: 'SMS' })], ['', 'Comments Due', 'PP ok', 'Revised', 'Fit ok', '']);
  const c = (approval: string, now: string) => canAnswer({ approval, now: [now] }); assert.deepEqual([c('', 'Delivery Complete'), c('Comments Due', 'Delivery Complete'), c('PP ok', 'Delivery Complete'), c('', 'Partial Delivery')], [true, true, false, false]);
});
test('today takes what is ready, a later day every open sample', () => {
  const plan = (later: boolean) => ['To Accept', 'Fabric Due', 'Need Cut', 'Cut ok', 'Ready for Sewing', 'Sewing Complete'].map((w) => [canPlan('CUT', w, later), canPlan('SEW', w, later)].map(Number).join(''));
  assert.deepEqual([plan(false), plan(true)], [['00', '00', '10', '00', '01', '00'], ['00', '11', '11', '01', '01', '00']]);
});
test('targets, rates and month plans', () => {
  assert.equal(targetOf({ people: 10, hours: 10, rate: 1.8 }), 180); assert.equal(targetOf({ people: 7, hours: 8.5, rate: 0.6 }), 36); assert.equal(targetOf(undefined), 0);
  assert.equal(linesOf({ SMS: 2, PP: -1 })[0].rate, 2); assert.equal(linesOf({ PP: -1 })[3].rate, 0.6); assert.deepEqual(monthsOf({ '2027-01': { pcs: 500, styles: 'x', overtime: 0 }, '2027-13': { pcs: 1 } }), { '2027-01': { pcs: 500 } });
});
test('pieces fill the lines of a colour in order and leave the last one first', () => {
  const l = [{ qty: 5, have: 3 }, { qty: 5, have: 0 }]; assert.deepEqual(spread(l, 4), [5, 2]); assert.deepEqual(spread([{ qty: 5, have: 5 }, { qty: 5, have: 2 }], -4), [3, 0]); assert.deepEqual(spread(l, 0), [3, 0]);
});
