import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEHIND, byStep, CapacityData, cells, clearBy, effectOf, LoadRow, nextStep, outside, PlanRow, slotDays, stateOf, Step, spreadOpen, stepTone, suggest, withStep, workDays , earlier, nearSlots } from './planning';

const today = '2027-01-10'; // a Sunday
const step = (key: string, end: string, more: Partial<Step> = {}): Step => ({ key, start: end, end, done: false, on: null, days: 0, ...more });
const job = (id: string, more: Partial<PlanRow> = {}): PlanRow => ({
  id, orderId: id, jobNo: id, buyer: 'ONLY', styleNo: 'S', item: null, merchandiser: null, ccd: '2027-02-10', orderQty: 1000, stage: 'NOT_STARTED', now: ['File Due'], shipped: false, ta: 'APPROVED', version: 1, slip: 0, exFactory: null, floor: null, lineId: null, lineName: null, planState: null, start: null, finish: null, forecast: null, sewingStatus: 'NO_LINE',
  fabricRequired: 0, fabricDelivered: 0, fabricPct: null, trims: null, cut: 0, input: 0, sewn: 0, packed: 0, ship: 0, steps: [], ...more,
});

test('the state of a job is its worst news', () => {
  const late = [step('knitting', '2027-01-05', { days: 5 })];
  assert.deepEqual([job('a', { ccd: '2027-01-01', slip: 9 }), job('b', { slip: 2, steps: late }), job('c', { steps: late }), job('d', { ta: 'DRAFT' }), job('e', { ta: 'NONE' }), job('f'), job('g', { shipped: true, ccd: '2027-01-01' })].map((j) => stateOf(j, today)), ['PASSED', 'MISS', 'LATE', 'APPROVE', 'NONE', 'OK', 'SHIPPED']);
});

test('late, due and finished steps of every department; jobs past their ship date are left out', () => {
  const jobs = [job('a', { steps: [step('knitting', '2027-01-05', { days: 5 }), step('dyeing', '2027-01-15')] }), job('b', { steps: [step('knitting', '2027-01-08', { done: true, on: '2027-01-09', days: 1 }), step('dyeing', '2027-01-30')] }), job('old', { ccd: '2027-01-02', steps: [step('knitting', '2026-12-01', { days: 40 })] })];
  const [knit, dye] = byStep(jobs, today);
  assert.deepEqual([knit.late, knit.due, knit.worst, knit.tone, knit.dept], [1, 0, 5, 'due', 'Knitting']);
  assert.deepEqual([dye.late, dye.due, dye.open, dye.next, dye.tone], [0, 1, 2, '2027-01-15', 'mid']);
  assert.deepEqual(withStep(jobs, 'dyeing', today).map((x) => x.j.id), ['a', 'b']);
  assert.equal(nextStep(jobs[1])?.key, 'dyeing');
  assert.equal(stepTone(jobs[1].steps[0], today), 'mid'); // done, but late
});

test('capacity: all jobs give the load, the filter gives its own part', () => {
  const d = { thresholds: { greenMax: 85, amberMax: 100 }, sections: [{ section: 'sewing', label: 'Sewing', unit: 'PCS', daily: 100, sundayFactor: 0, undated: 0, slots: [{ slot: '2027-02-3', days: 7, capacity: 700 }] }], rows: [{ styleId: 'a', section: 'sewing', slot: '2027-02-3', part: 500 }, { styleId: 'b', section: 'sewing', slot: '2027-02-3', part: 270 }] } as unknown as CapacityData;
  const c = cells(d, new Set(['b'])).get('sewing|2027-02-3')!;
  assert.deepEqual([c.demand, c.pct, c.tone, c.mine, c.jobs], [770, 110, 'due', 270, 1]);
  assert.deepEqual(slotDays('2027-02-3'), { from: '2027-02-21', to: '2027-02-28' });
});

test('work behind is told in days of full work, at least one', () => { assert.equal(workDays(1000, 100), 10); assert.equal(workDays(3, 100), 1); assert.equal(workDays(0, 100), 0); assert.equal(workDays(5, 0), 0); });

// February 2027: ten-day slots of 100 pcs a day, no work on Sundays
const row = (styleId: string, start: string, end: string, slot: string, part: number, more: Partial<LoadRow> = {}): LoadRow => ({ styleId, section: 'sewing', start, end, qty: part, left: part, slot, part, ...more });
const plan = (rows: LoadRow[]) => ({ slots: ['2027-02-1', '2027-02-2', '2027-02-3'], thresholds: { greenMax: 85, amberMax: 100 }, holidays: [], jobs: { a: { ccd: '2027-03-10' }, b: { ccd: '2027-03-10' } }, sections: [{ section: 'sewing', label: 'Sewing', unit: 'PCS', daily: 100, sundayFactor: 0, undated: 0, slots: [{ slot: '2027-02-1', days: 9, capacity: 900 }, { slot: '2027-02-2', days: 9, capacity: 900 }, { slot: '2027-02-3', days: 7, capacity: 700 }] }], rows }) as unknown as CapacityData;
const feb = '2027-02-01';

test('capacity: outside work stands apart and takes none of ours; a period that is over has no colour', () => {
  const c = cells(plan([row('a', '2027-02-01', '2027-02-10', '2027-02-1', 1000), row('b', '2027-02-11', '2027-02-20', '2027-02-2', 950), row('b', '2027-02-11', '2027-02-20', '2027-02-2', 400, { out: true })]), null, '2027-02-2');
  assert.deepEqual([c.get('sewing|2027-02-1')!.tone, c.get('sewing|2027-02-2')!.demand, c.get('sewing|2027-02-2')!.tone], ['', 950, 'due']);
  assert.deepEqual([c.get(`${outside('sewing')}|2027-02-2`)!.demand, c.get(`${outside('sewing')}|2027-02-2`)!.pct], [400, null]);
});

test('capacity: open work is spread over working days from today; past its last day it is behind', () => {
  const s = { sundayFactor: 0 };
  assert.deepEqual([...spreadOpen(1000, '2027-02-06', '2027-02-12', s, [{ date: '2027-02-12', name: 'x', factor: 0 }], feb)], [['2027-02-1', 800], ['2027-02-2', 200]]); // 7.2. is a Sunday
  assert.deepEqual([...spreadOpen(50, '2027-01-01', '2027-01-31', s, [], feb)], [[BEHIND, 50]]);
});

test('capacity: the day the work behind is caught up', () => {
  const d = plan([row('a', '2027-01-01', '2027-01-20', BEHIND, 300), row('b', '2027-02-01', '2027-02-10', '2027-02-1', 800), row('b', '2027-02-11', '2027-02-20', '2027-02-2', 600)]), s = d.sections[0];
  assert.equal(clearBy(s, cells(d, null), '2027-02-1'), '2027-02-20');
  assert.equal(clearBy(s, cells(plan([row('a', '', '', BEHIND, 9000)]), null), '2027-02-1'), '');
  assert.equal(clearBy(s, cells(plan([]), null), '2027-02-1'), null);
});

test('capacity: over 100%: first into free days, the rest to a supplier; never past the ship date or into a full period', () => {
  const full = (more: Partial<LoadRow>) => plan([row('a', '2027-02-01', '2027-02-10', '2027-02-1', 700), row('b', '2027-02-04', '2027-02-06', '2027-02-1', 300, more)]), ask = (d: CapacityData) => suggest(d, cells(d, null), 'sewing', '2027-02-1', feb);
  const [move, ...rest] = ask(full({ max: '2027-02-20' }));
  assert.deepEqual([move.styleId, move.kind, rest.length], ['b', 'DATE', 0]); assert.ok(move.end > '2027-02-10' && move.end <= '2027-02-20' && move.gain >= 100);
  assert.deepEqual(ask(full({})).map((a) => [a.styleId, a.kind, a.qty]), [['b', 'OUT', 100]]);
  const late = full({ max: '2027-02-20' }); late.jobs.b.ccd = '2027-02-06'; assert.equal(ask(late)[0].kind, 'OUT');
  const next = full({ max: '2027-02-20' }); next.rows.push(row('a', '2027-02-11', '2027-02-20', '2027-02-2', 900)); assert.deepEqual(ask(next).map((a) => a.kind), ['OUT']);
  assert.deepEqual(ask(plan([row('a', '2027-02-01', '2027-02-10', '2027-02-1', 900)])), []);
});

test('capacity: what a change does to the periods', () => {
  const d = plan([row('a', '2027-02-01', '2027-02-10', '2027-02-1', 900), row('b', '2027-02-11', '2027-02-20', '2027-02-2', 100)]), map = cells(d, null);
  assert.deepEqual(effectOf(d, map, 'sewing', 'a', { start: '2027-02-11', end: '2027-02-20' }, feb).map((e) => [e.slot, e.before, Math.round(e.after)]), [['2027-02-1', 900, 0], ['2027-02-2', 100, 1000]]);
  assert.deepEqual(effectOf(d, map, 'sewing', 'a', { outQty: 300 }, feb).map((e) => [e.slot, Math.round(e.after)]), [['2027-02-1', 600]]);
});

test('T&A on the screen: the slot before, this one and the next, and a few days earlier when that frees a section', () => {
  const d = plan([row('a', '2027-02-11', '2027-02-20', '2027-02-2', 950), row('b', '2027-02-11', '2027-02-20', '2027-02-2', 40)]), map = cells(d, null), cap = d.sections[0].slots.map((s) => s.capacity);
  const near = nearSlots(d, map, 'sewing', 'c', { start: '2027-02-15', end: '2027-02-19', qty: 100 }, feb); assert.equal(near[1].slot, '2027-02-2'); assert.ok(Math.abs(near[1].after! - near[1].before! - (100 / cap[d.slots.indexOf('2027-02-2')]) * 100) < 0.2);
  // its own load that is saved already is not counted twice
  const own = nearSlots(d, map, 'sewing', 'b', { start: '2027-02-11', end: '2027-02-20', qty: 40 }, feb); assert.equal(own[1].after, map.get('sewing|2027-02-2')!.pct);
  assert.deepEqual(nearSlots(d, map, 'sewing', 'b', { start: '2027-02-11', end: '2027-02-20', qty: 40 }, feb, 3).map((n) => n.slot)[3], '2027-02-2'); assert.equal(nearSlots(d, map, 'sewing', 'b', { start: '2027-02-11', end: '2027-02-20', qty: 40 }, feb, 3).length, 7);
  const e = earlier(d, map, 'c', { sew: { s: '2027-02-12', e: '2027-02-15' }, exf: { s: '2027-02-25', e: '2027-02-25' } }, 300, 0, feb); assert.ok(e && e.over < e.was && e.rows.sew.e < '2027-02-15' && e.rows.exf.s === '2027-02-25');
});
