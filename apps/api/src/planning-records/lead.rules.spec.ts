import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTaRows, scheduleFromCcd, styleFacts } from '../planning.rules';
import { buyerLead, cleanLead, DEFAULT_LEAD, daysOf, kindsOf, leadProblem, says, setLead } from './lead.rules';

const job = (more: any = {}, fabric = '100% cotton s/j 160 gsm', planning: any = {}) => ({ quantity: 4000, buyerName: 'ONLY', printEmbType: 'None', purchaseOrders: [{ ccd: '2027-06-23' }], ...more, sourceMetadata: { production: { fabricRequired: 800 }, sectionData: { fabric: { description: fabric }, ...more.section }, planning } });
const early = new Date('2027-01-04T00:00:00Z'), gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5), d = (r: any, k: string) => String(r[k]).slice(0, 10);

test('the days follow the kg, the pieces and the buyer', () => {
  assert.deepEqual(daysOf('knitting', 500, 0), [6, 5]); assert.deepEqual(daysOf('knitting', 501, 0), [8, 6]); assert.deepEqual(daysOf('sewing', 0, 40000), [15, 11]); assert.deepEqual(daysOf('fabricToPp', 9, 9), [10, 7]);
  assert.equal(buyerLead('Name It').finalToEx, 9); assert.equal(buyerLead('Only & Sons').name, 'Only & Sons'); assert.equal(buyerLead('ONLY').name, 'ONLY'); assert.equal(buyerLead('New Look').name, 'Other buyers'); assert.equal(leadProblem(DEFAULT_LEAD), null);
});
test('a word is found alone, not inside another one', () => {
  assert.equal(says('Y/D stripe s/j', 'rib'), false); assert.equal(says('2x2 L/Rib 220', 'rib'), true); assert.equal(says('unbrushed fleece', 'brush'), false);
  assert.deepEqual(kindsOf('printing', 'Chest: 3 clr rub + puff').map((k) => k.name), ['Rubber', 'Puff']);
});
test('fabric decides the steps after dyeing: fleece is brushed, AOP and peach get their own days, yarn dyed fabric is dyed faster', () => {
  const row = (f: string, k: string, more = {}) => buildTaRows(job(more, f)).rows.find((r) => r.key === k);
  assert.equal(row('s/j 160', 'aop'), undefined); assert.equal(row('80/20 cvc fleece', 'aop')!.duration, 2); assert.equal(row('s/j aop', 'aop')!.duration, 9); assert.equal(row('s/j aop peach', 'aop')!.duration, 11);
  assert.equal(row('interlock', 'knitting')!.duration, row('s/j', 'knitting')!.duration + 3); assert.ok(row('y/d s/j', 'yarnDyeing')); assert.ok(row('y/d s/j', 'dyeing')!.duration < row('s/j', 'dyeing')!.duration);
});
test('print, stone and embroidery come between cutting and sewing; a neck label print is quicker', () => {
  const keys = (type: string, text: string) => buildTaRows(job({ printEmbDesc: text, section: { printing: { applicable: /print/i.test(type) }, embroidery: { applicable: /emb/i.test(type) } } })).rows;
  assert.deepEqual(keys('Print + Emb', 'Chest rub print w stone, chest emb').map((r) => r.key).slice(5, 10), ['pp', 'cutting', 'printing', 'stone', 'embroidery']);
  assert.ok(keys('Print', 'Nk label print').find((r) => r.key === 'printing')!.duration < keys('Print', 'Chest print').find((r) => r.key === 'printing')!.duration);
});
for (const from of ['2027-01-04', '2027-04-20', '2027-05-03', '2027-05-10']) test(`counted back from the ship date, made on ${from}: trims before the PP meeting, fabric a week before it, steps in order`, () => {
  for (const fabric of ['s/j', 'cvc fleece', 's/j aop', 'y/d rib']) for (const holidays of [[], [{ date: '2027-05-19', name: 'Eid' }, { date: '2027-05-20', name: 'Eid' }, { date: '2027-05-21', name: 'Eid' }]]) {
    const r = scheduleFromCcd(job({}, fabric), new Date(`${from}T00:00:00Z`), holidays), end = r.aopEnd ? 'aopEnd' : 'dyeingFinishingEnd';
    assert.equal(d(r, 'cargoClosingDate'), '2027-06-23'); assert.equal(r.taGeneration.scheduleFeasibility, 'FEASIBLE');
    assert.ok(gap(d(r, end), d(r, 'ppMeetingDate')) >= 7, `${fabric}: fabric ${d(r, end)}, PP ${d(r, 'ppMeetingDate')}`); assert.ok(d(r, 'trimsInhouseDate') < d(r, 'ppMeetingDate')); assert.ok(d(r, 'ppMeetingDate') < d(r, 'cuttingStart'));
    const order = ['knittingStart', 'dyeingFinishingStart', end, 'trimsInhouseDate', 'testCuttingDate', 'ppMeetingDate', 'cuttingStart', 'sewingStartDate', 'sewingEnd', 'finishingEnd', 'preFinalInspection', 'finalInspection', 'exFactoryDate', 'cargoClosingDate'];
    order.forEach((k, i) => i && assert.ok(d(r, order[i - 1]) <= d(r, k), `${order[i - 1]} ${d(r, order[i - 1])} after ${k} ${d(r, k)}`)); assert.ok(d(r, 'knittingStart') > from);
    for (const k of order.slice(1, -1)) { assert.notEqual(new Date(r[k]).getUTCDay(), 0, k); assert.ok(!holidays.some((h) => h.date === d(r, k)), k); }
  }
});
test('too little time: the ship date stays, nothing lies in the past and the missing days are told', () => {
  const r = scheduleFromCcd(job(), new Date('2027-06-10T00:00:00Z'));
  assert.equal(r.taGeneration.scheduleFeasibility, 'PLANNING_REVIEW_REQUIRED'); assert.ok(r.taGeneration.remainingGapDays > 10); assert.equal(d(r, 'cargoClosingDate'), '2027-06-23'); assert.equal(d(r, 'knittingStart'), '2027-06-10');
});
test('Planning can change the days, but not against the two rules of the PP meeting', () => {
  const t = cleanLead(structuredClone(DEFAULT_LEAD)); t.days.sewing.normal[1] = 9; t.kinds.push({ name: 'Batik', words: 'batik', step: 'printing', days: 4, place: 'OUT' });
  assert.equal(leadProblem(t), null); const was = scheduleFromCcd(job(), early); setLead(t);
  try {
    assert.equal(gap(d(was, 'cuttingStart'), d(was, 'cargoClosingDate')) < gap(d(scheduleFromCcd(job(), early), 'cuttingStart'), d(was, 'cargoClosingDate')), true);
    assert.deepEqual(scheduleFromCcd(job({ printEmbDesc: 'Chest batik', section: { printing: { applicable: true } } }), early).madeOutside, { printing: true });
  } finally { setLead(null); }
  const bad = (f: (x: any) => void) => { const x: any = structuredClone(DEFAULT_LEAD); f(x); return leadProblem(cleanLead(x)); };
  assert.match(bad((x) => { x.days.fabricToPp.shortest[0] = 5; })!, /7 days/); assert.match(bad((x) => { x.days.trimsToPp.shortest[0] = 0; })!, /Trims/); assert.match(bad((x) => { x.days.sewing.shortest[0] = 30; })!, /shortest/); assert.match(bad((x) => { x.kinds[0].words = ''; })!, /words/); assert.match(bad((x) => { delete x.days.sewing; })!, /Sewing/);
});
test('Planning can move the kg and pcs limits; an own table without limits keeps the first ones', () => {
  const t = cleanLead(structuredClone(DEFAULT_LEAD)); t.bands.qty[0] = 4000; assert.equal(leadProblem(t), null);
  assert.equal(daysOf('sewing', 0, 3500, t)[0], DEFAULT_LEAD.days.sewing.normal[0]); assert.equal(daysOf('sewing', 0, 3500)[0], DEFAULT_LEAD.days.sewing.normal[1]);
  t.bands.qty[1] = 4000; assert.match(leadProblem(t)!, /Pieces/);
  const old: any = structuredClone(DEFAULT_LEAD); delete old.bands; setLead(old); try { assert.equal(daysOf('knitting', 900, 0)[0], DEFAULT_LEAD.days.knitting.normal[1]); } finally { setLead(null); }
});
test('the fabric processes that Planning chose win over the words of the job', () => {
  const facts = (planning: any) => styleFacts({ quantity: 100, sourceMetadata: { planning, sectionData: { fabric: { description: 'Fleece, AOP' } } } });
  assert.deepEqual(facts({}).finish, { aop: true, brush: false, peach: false });
  const own = facts({ fabricProcesses: ['PEACH', 'SINGEING'], applicableProcesses: { aop: true } }); assert.deepEqual(own.finish, { aop: false, brush: false, peach: true }); assert.equal(own.aopApplicable, true);
  assert.equal(facts({ fabricProcesses: ['SINGEING'], applicableProcesses: { aop: false } }).aopApplicable, false);
});
