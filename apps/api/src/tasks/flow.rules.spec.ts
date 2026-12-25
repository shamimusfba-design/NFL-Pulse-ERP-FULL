import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addRow, emptyTotals } from '../production/production.rules';
import { FLOW, FlowFacts, flowOf, flowTitle, oldStep, OpenTask, planTasks, stepOf } from './flow.rules';

const floor = (rows: [string, number][], audit: 'NONE' | 'PASSED' | 'FAILED' | 'RELEASED' = 'NONE') => ({ totals: rows.reduce((t, [process, qty]) => addRow(t, { process, qty }), emptyTotals()), audit });
const facts = (x: Partial<FlowFacts> = {}): FlowFacts => ({ orderQty: 1000, needs: { print: false, emb: false }, actuals: {}, workflow: true, ppDue: false, floor: [], trims: null, trimsListSent: false, labDip: { colours: 0, approved: 0 }, yarnNeed: null, toKnit: null, greigeWaiting: 0, greigeInHand: 0, toTest: 0, toCheck: 0, toDeliver: 0, storeWaiting: 0, fabricPct: null, ...x });
/** The steps that have something to do now, with the quantity. */
const work = (x: Partial<FlowFacts>) => Object.fromEntries(Object.entries(flowOf(facts(x))).filter(([, s]) => !s.done && s.qty > 0).map(([k, s]) => [k, s.qty]));

test('every step is one row with its own key and title', () => {
  assert.equal(new Set(FLOW.map((s) => s.key)).size, FLOW.length); assert.equal(new Set(FLOW.map((s) => s.title)).size, FLOW.length);
  assert.equal(oldStep('Start & Complete Bulk Cutting for 48000 (S)'), 'cutting'); assert.equal(oldStep('Call the buyer'), undefined); assert.equal(flowTitle(stepOf('input')!, 'J', 'S'), 'Input to sewing: J / S');
});
test('fabric goes from yarn to the cutting table', () => {
  const base = { trimsListSent: true };
  assert.deepEqual(work({ ...base, toKnit: 500, yarnNeed: 500 }), { yarn: 500 });
  assert.deepEqual(work({ ...base, toKnit: 500, yarnNeed: 200 }), { yarn: 200, knitting: 300 });
  assert.deepEqual(work({ ...base, toKnit: 200, yarnNeed: 0, greigeWaiting: 300 }), { knitting: 200, greige: 300 });
  assert.deepEqual(work({ ...base, toKnit: 0, yarnNeed: 0, greigeInHand: 300 }), { dyeing: 300 });
  assert.deepEqual(work({ ...base, toKnit: 0, yarnNeed: 0, toTest: 250, toCheck: 250 }), { fabricTest: 250, fabricCheck: 250 });
  const tested = flowOf(facts({ ...base, toDeliver: 250 })); assert.deepEqual([tested.dyeing!.qty, tested.dyeing!.from], [250, 'Testing lab']);
  assert.deepEqual(work({ ...base, storeWaiting: 250 }), { fabricStore: 250 });
  assert.deepEqual(work({ ...base, storeWaiting: 0.4, greigeWaiting: 0.2 }), {}, 'a rounding rest is not work');
  assert.deepEqual(work({ ...base, fabricPct: 40 }), { cutting: 400 }); assert.deepEqual(work({ ...base, fabricPct: 105 }), { cutting: 1000 });
  const pp = flowOf(facts({ ...base, fabricPct: 100, ppDue: true })).cutting!; assert.deepEqual([pp.qty, pp.from], [0, 'PP meeting']);
});
test('pieces go from section to section', () => {
  const at = (rows: [string, number][], x: Partial<FlowFacts> = {}, audit?: any) => work({ trimsListSent: true, fabricPct: 100, floor: [floor(rows, audit)], ...x });
  assert.deepEqual(at([['CUT', 400]]), { cutting: 600, input: 400 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 300]]), { cutting: 600, input: 100, sewing: 300 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 400], ['SEW', 250]]), { cutting: 600, sewing: 150, finishing: 250 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 400], ['SEW', 400], ['FINISH', 400], ['PACK', 400]]), { cutting: 600, inspection: 400 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 400], ['SEW', 400], ['FINISH', 400], ['PACK', 400]], {}, 'PASSED'), { cutting: 600, shipment: 400 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 400], ['SEW', 400], ['FINISH', 400], ['PACK', 400]], {}, 'FAILED'), { cutting: 600, inspection: 400 });
  assert.deepEqual(at([['CUT', 400], ['INPUT', 400], ['SEW', 400], ['FINISH', 400], ['PACK', 400], ['SHIP', 400]], {}, 'PASSED'), { cutting: 600 });
});
test('print and embroidery stand between cutting and input', () => {
  const both = { print: true, emb: true }, at = (rows: [string, number][]) => work({ trimsListSent: true, needs: both, floor: [floor(rows)], actuals: { cutting: { done: true } as any } });
  assert.deepEqual(at([['CUT', 1000]]), { printing: 1000 });
  assert.deepEqual(at([['CUT', 1000], ['PRINT_SEND', 1000], ['PRINT_RECEIVE', 600]]), { printing: 400, embroidery: 600 });
  assert.deepEqual(at([['CUT', 1000], ['PRINT_SEND', 1000], ['PRINT_RECEIVE', 1000], ['EMB_SEND', 1000], ['EMB_RECEIVE', 700]]), { embroidery: 300, input: 700 });
  assert.ok(!('printing' in flowOf(facts())), 'a job without print has no print work');
});
test('the order gives merchandising the trims list and the lab dips', () => {
  assert.deepEqual(work({ labDip: { colours: 3, approved: 1 } }), { trimsList: 1, labDip: 2 }); assert.deepEqual(work({ trimsListSent: true, labDip: { colours: 3, approved: 3 }, trims: { items: 8, inHouse: 5 } }), { trims: 3 });
  assert.deepEqual(work({ workflow: false }), {}, 'an imported old job does not start again');
});
test('tasks follow the state', () => {
  const task = (x: Partial<OpenTask>): OpenTask => ({ id: 'a', flowKey: 'sewing', title: 'Sewing: J / S', readyQty: 0, readyAt: null, fromSection: 'Input', ...x }), s = (qty: number, done = false) => ({ qty, done, from: 'Input' }), at = new Date();
  assert.deepEqual(planTasks({ sewing: s(50) }, [], []), { create: ['sewing'], close: [], update: [] });
  assert.deepEqual(planTasks({ sewing: s(50) }, [], ['sewing']).create, [], 'closed by hand stays closed'); assert.deepEqual(planTasks({ sewing: s(0) }, [], []).create, [], 'nothing arrived');
  assert.deepEqual(planTasks({ sewing: s(50) }, [task({})], []).update, [{ id: 'a', flowKey: 'sewing', readyQty: 50, fromSection: 'Input', readyAt: 'now' }]);
  assert.deepEqual(planTasks({ sewing: s(50) }, [task({ readyQty: 50, readyAt: at })], []), { create: [], close: [], update: [] }); assert.equal(planTasks({ sewing: s(0) }, [task({ readyQty: 50, readyAt: at })], []).update[0].readyAt, 'none');
  assert.deepEqual(planTasks({ sewing: s(0, true) }, [task({ readyQty: 50, readyAt: at })], []).close, ['a']); assert.deepEqual(planTasks({ sewing: s(5) }, [task({}), task({ id: 'b' })], []).close, ['b'], 'never twice');
  assert.equal(planTasks({ cutting: s(10) }, [task({ flowKey: null, title: 'Start & Complete Bulk Cutting for J (S)' })], []).update[0].flowKey, 'cutting');
});
