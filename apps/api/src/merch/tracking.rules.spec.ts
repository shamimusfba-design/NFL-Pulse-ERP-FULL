import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSteps } from './merch.rules';
import { Cell, holdOf, ownerOf, TrackFacts, TRACK_TASKS, trackOf, woDue } from './tracking.rules';

const TODAY = '2026-12-27';
const base = (over: Partial<TrackFacts> = {}): TrackFacts => ({ steps: null, labDip: null, checklist: null, yarnReq: false, printEmb: null, lace: null, ticks: {}, ta: [], off: [], ...over });
const row = (key: string, end: string, over: object = {}) => ({ key, label: key, start: null, end, first: null, actualStart: null, actualEnd: null, done: false, pct: null, late: 0, reason: null, outside: null, qty: null, note: null, ...over });
const by = (cells: Cell[]) => Object.fromEntries(TRACK_TASKS.map((t, i) => [t.key, cells[i]]));

test('every need of a task is a task that stands before it', () => {
  const seen = new Set<string>();
  for (const t of TRACK_TASKS) { for (const n of t.needs) assert.ok(seen.has(n), `${t.key} needs ${n}`); seen.add(t.key); }
});

test('a new job: yarn requisition, CAD, IE, trims list, lab dip and PP sample are open, the rest waits', () => {
  const c = by(trackOf(base({ steps: defaultSteps(), labDip: 'NOT_STARTED' }), TODAY));
  for (const k of ['yarnReq', 'cad', 'ie', 'bom', 'lab', 'pps']) assert.equal(c[k][0], 'run', k);
  for (const k of ['thread', 'fabric', 'sheetOk', 'ta', 'planOk', 'file', 'cutting', 'exFactory']) assert.equal(c[k][0], 'plan', k);
  for (const k of ['lace', 'strike', 'strikeOk', 'printing', 'embroidery', 'yarnDyeing', 'aop', 'garmentWash']) assert.equal(c[k][0], 'na', k);
});

test('a sheet sent to Planning is done for merchandising and open for Planning', () => {
  const c = by(trackOf(base({ steps: { ...defaultSteps(), CAD: 'DONE', IE: 'DONE', FABRIC_SHEET: 'SENT', TNA: 'SENT' } }), TODAY));
  assert.equal(c.fabric[0], 'done'); assert.equal(c.ta[0], 'done'); assert.equal(c.sheetOk[0], 'run'); assert.equal(c.planOk[0], 'plan'); assert.equal(c.yarnReq[0], 'run');
  const ok = by(trackOf(base({ steps: { ...defaultSteps(), CAD: 'DONE', FABRIC_SHEET: 'DONE' } }), TODAY));
  assert.equal(ok.sheetOk[0], 'done'); assert.equal(ok.planOk[0], 'plan'); // the sheet alone lets knitting begin, the T&A is still to come
});

test('the T&A opens when CAD, IE, thread and the lace of the job are there', () => {
  const steps = { ...defaultSteps(), CAD: 'DONE' as const, IE: 'DONE' as const, THREAD: 'READY' as const, TNA: 'READY' as const }, at = (o: Partial<TrackFacts>) => by(trackOf(base(o), TODAY)).ta[0];
  assert.equal(at({ steps }), 'plan'); assert.equal(at({ steps: { ...steps, THREAD: 'DONE' } }), 'run');
  assert.equal(at({ steps: { ...steps, THREAD: 'DONE' }, lace: 'DUE' }), 'plan'); assert.equal(at({ steps: { ...steps, THREAD: 'DONE' }, lace: 'DONE' }), 'run');
});

test('PP sample sent and PP comments are two ticks, the lab dip is one', () => {
  const c = by(trackOf(base({ steps: { ...defaultSteps(), PP_SAMPLE: 'SENT' }, labDip: '1/3_APPROVED' }), TODAY));
  assert.equal(c.pps[0], 'done'); assert.equal(c.ppsOk[0], 'run'); assert.equal(c.lab[0], 'run');
  assert.equal(by(trackOf(base({ steps: defaultSteps(), labDip: 'ALL_APPROVED' }), TODAY)).lab[0], 'done');
});

test('a T&A day that is over makes the task late, with its days', () => {
  const c = trackOf(base({ ta: [row('knitting', '2026-12-20', { late: 7, pct: 40, actualStart: '2026-12-10' }), row('dyeing', '2026-12-24', { late: 3 }), row('cutting', '2027-01-10')] }), TODAY), k = by(c);
  assert.deepEqual(k.knitting, ['late', '2026-12-20', 7, 40, '2026-12-20']); assert.equal(k.dyeing[0], 'late'); assert.deepEqual(k.cutting, ['plan', '2027-01-10', 0, null, '2027-01-10']);
  // dyeing waits for knitting, so the job is stuck on knitting
  assert.equal(TRACK_TASKS[holdOf(c)].key, 'knitting');
});

test('a job from the reports: work that has begun speaks for the papers before it', () => {
  const c = by(trackOf(base({ ta: [row('knitting', '2026-12-30', { actualStart: '2026-12-15', pct: 30 }), row('cutting', '2027-01-10')] }), TODAY));
  for (const k of ['yarnReq', 'sheetOk', 'fabric', 'cad']) assert.equal(c[k][0], 'done', k);
  assert.equal(c.knitting[0], 'run'); assert.equal(c.lab[0], 'plan'); assert.equal(c.bom[0], 'plan');
});

test('a job from the reports with steps: what the reports do not say is left open to later work', () => {
  const c = by(trackOf(base({ reported: true, steps: { ...defaultSteps(), FABRIC_SHEET: 'DONE', TNA: 'DONE' }, ta: [row('cutting', '2027-01-10', { actualStart: '2026-12-26', pct: 5 }), row('file', '2026-12-20', { late: 7 })] }), TODAY));
  assert.equal(c.cad[0], 'done'); assert.equal(c.pp[0], 'done'); assert.equal(c.file[0], 'done'); assert.equal(c.bom[0], 'plan'); assert.equal(c.lab[0], 'done');
  const early = by(trackOf(base({ reported: true, steps: defaultSteps(), ta: [row('file', '2026-12-20', { late: 7 })] }), TODAY));
  assert.equal(early.cad[0], 'done'); assert.equal(early.bom[0], 'plan'); assert.deepEqual(early.file, ['late', '2026-12-20', 7, null, '2026-12-20']);
});

test('a record that says "not done" is not overruled by later work', () => {
  const c = by(trackOf(base({ steps: { ...defaultSteps(), CAD: 'DONE', IE: 'DONE', FABRIC_SHEET: 'DONE', TNA: 'DONE', PP_SAMPLE: 'DONE', FILE_HANDOVER: 'DONE', PRE_PRODUCTION: 'DONE', SIZE_SET: 'DONE', THREAD: 'DONE', PP_MEETING: 'READY' }, ta: [row('cutting', '2027-01-10', { actualStart: '2026-12-26', pct: 5 })] }), TODAY));
  assert.equal(c.pp[0], 'run'); assert.equal(c.cutting[0], 'run');
});

test('print and embroidery jobs get the strike-off, ticked by hand', () => {
  const c = by(trackOf(base({ steps: defaultSteps(), printEmb: 'Print', ticks: { strike: '2026-12-20' }, ta: [row('printing', '2027-01-15')] }), TODAY));
  assert.deepEqual(c.strike, ['done', '2026-12-20', 0, null]); assert.equal(c.strikeOk[0], 'run'); assert.equal(c.printing[0], 'plan'); assert.equal(c.embroidery[0], 'na');
});

test('nothing late: the job is stuck on no one', () => assert.equal(holdOf(trackOf(base({ steps: defaultSteps() }), TODAY)), -1));
test('the section of a login', () => { assert.equal(ownerOf(['MERCH_BULK']), 'Merchandising'); assert.equal(ownerOf(['MANAGEMENT']), null); });

test('a work order is due when its step has not begun and its day is near or over, and no sheet names the job', () => {
  const cells = TRACK_TASKS.map((x): Cell => (x.key === 'embroidery' ? ['na', null, 0, null] : x.key === 'trims' ? ['run', '2026-12-28', 0, 20] : x.key === 'printing' ? ['plan', '2027-01-05', 0, null] : ['plan', '2027-03-01', 0, null]));
  assert.deepEqual(woDue(cells, new Set(), '2026-12-27'), ['PRINTING']);
  assert.deepEqual(woDue(cells, new Set(['PRINTING']), '2026-12-27'), []);
  assert.deepEqual(woDue(cells, new Set(), '2026-12-01'), []);
  assert.deepEqual(woDue(cells, new Set(), '2026-12-27', new Set(['printing'])), []);
  const trims = cells.map((c, i): Cell => (TRACK_TASKS[i].key === 'trims' ? ['late', '2026-12-20', 7, 0] : c));
  assert.ok(woDue(trims, new Set(), '2026-12-27').includes('TRIMS')); assert.ok(!woDue(trims, new Set(), '2026-12-27', new Set(), true).includes('TRIMS'));
});
