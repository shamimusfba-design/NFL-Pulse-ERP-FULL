import test from 'node:test';
import assert from 'node:assert/strict';
import { betterLines, dayTarget, fitPlan, forecast, reasonsOf, type Watch } from './line-watch.rules';

const at = (d: string) => `${d}T00:00:00.000Z`, TODAY = '2027-01-04'; // a Monday
const plan = { fromLinePlan: true, factoryCode: 'NFL', lineCode: 'A1', startDate: at('2027-01-08'), finishDate: at('2027-01-22'), totalHours: 8, efficiencyPct: 65, learningEfficiencyPct: 65, learningDays: 0 };
const fit = (g: any, job: any = {}) => fitPlan(g, { qty: 2000, sewn: 0, ie: { dailyTarget: 1000 }, ccd: new Date('2027-01-12'), ...job }, () => [], TODAY);

test('a bar lasts as long as its pieces need, never longer than in the sheet', () => {
  const p = fit(plan)!; assert.equal(p.finishDate, at('2027-01-09')); assert.equal(p.sheetFinish, '2027-01-22'); assert.equal(p.dailyTarget, 1000); assert.equal(p.risk, 'ON_TRACK');
  assert.equal(fit(plan, { qty: 90000 })!.finishDate, at('2027-01-22'));
  assert.equal(fit({ ...plan, startDate: at('2026-12-28') }, { sewn: 1000 })!.finishDate, at('2027-01-04')); // what is left, from today
  for (const same of [fit(p), fit(plan, { ie: {} }), fit({ ...plan, reviewedAt: at(TODAY) }), fit({ ...plan, locked: true }), fit({ ...plan, fromLinePlan: false })]) assert.equal(same, null);
  assert.equal(dayTarget({ totalHours: 8 }, { smv: 6, manpower: 20, achievableEfficiencyPct: 50 }), 800);
});
test('a job on two lines has its own dates on each', () => {
  const p = fit({ ...plan, splitPlan: [{ factoryCode: 'NFL', lineCode: 'B1', pct: 20 }], lineDates: { 'NFL|A1': ['2027-01-08', '2027-01-22'], 'NFL|B1': ['2027-01-18', '2027-01-30'] } }, { qty: 5000 })!;
  assert.deepEqual(p.lineDates, { 'NFL|A1': ['2027-01-08', '2027-01-12'], 'NFL|B1': ['2027-01-18', '2027-01-18'] }); assert.equal(p.finishDate, at('2027-01-18'));
});

const job = (id: string, line: string, start: string, finish: string, item = 'T-shirt', more: Partial<Watch> = {}): Watch => ({ id, jobNo: id, item, sub: '', qty: 1000, sewn: 0, pace: 0, ccd: '2027-02-20', start, finish, lines: [{ key: line, start, finish }], locked: false, begun: false, before: [], ...more });
test('why a job needs another plan', () => {
  const why = (x: Partial<Watch>) => reasonsOf(job('1', 'NFL|A', '2027-01-06', '2027-01-12', 'Polo', x), TODAY, []).map((r) => r.key), fabric = { key: 'FABRIC' as const, due: '2027-01-02', ready: false, text: '40%' };
  assert.deepEqual(why({}), []); assert.deepEqual(why({ ccd: '2027-01-10' }), ['SHIP']); assert.deepEqual(why({ ccd: '2027-01-01' }), []); // needs a new ship date
  assert.deepEqual(why({ before: [fabric] }), ['FABRIC']); assert.deepEqual(why({ before: [{ ...fabric, due: '2027-01-05' }] }), []); assert.deepEqual(why({ before: [{ ...fabric, due: null }] }), ['FABRIC']); assert.deepEqual(why({ before: [fabric], begun: true, sewn: 10, pace: 500 }), []);
  assert.deepEqual(why({ begun: true, sewn: 100, pace: 50 }), ['OUTPUT']); assert.deepEqual(why({ begun: true, sewn: 980, pace: 1 }), []);
  assert.equal(forecast(job('1', 'NFL|A', TODAY, TODAY, 'Polo', { begun: true, sewn: 400, pace: 200 }), TODAY, []), '2027-01-06');
  const toSunday = { begun: true, sewn: 300, pace: 100, ccd: '2027-01-10', finish: '2027-01-10' }; assert.deepEqual(why(toSunday), ['OUTPUT']); assert.deepEqual(why({ ...toSunday, sundays: true }), []);
});
test('a better line has the same item beside free days and saves a changeover', () => {
  const lines = [{ key: 'NFL|A', factory: 'NFL', floor: 'NFL|1' }, { key: 'NFL|B', factory: 'NFL', floor: 'NFL|2' }, { key: 'NCL|C', factory: 'NCL', floor: 'NCL|1' }], yes = () => true;
  const jobs = [job('p', 'NFL|A', '2027-01-05', '2027-01-09', 'Polo'), job('t', 'NFL|A', '2027-01-11', '2027-01-14'), job('q', 'NFL|A', '2027-01-15', '2027-01-20', 'Polo'), job('s', 'NFL|B', '2027-01-05', '2027-01-09'), job('c', 'NCL|C', '2027-01-05', '2027-01-09')];
  const found = betterLines(jobs, lines, TODAY, () => [], yes); assert.deepEqual(found.map((b) => [b.id, b.line, b.start, b.finish, b.beside]), [['t', 'NFL|B', '2027-01-11', '2027-01-14', 's']]); assert.equal(found[0].saved, 2);
  assert.deepEqual(betterLines(jobs, lines, TODAY, () => [], () => false), []); // the floor has no machines left
  assert.deepEqual(betterLines(jobs.map((j) => (j.id === 't' ? { ...j, ccd: '2027-01-12' } : j)), lines, TODAY, () => [], yes), []); // would miss its ship date
  assert.deepEqual(betterLines(jobs.map((j) => (j.id === 't' ? { ...j, locked: true } : j)), lines, TODAY, () => [], yes), []);
  assert.deepEqual(betterLines([...jobs, job('busy', 'NFL|B', '2027-01-10', '2027-03-20', 'Pant')], lines, TODAY, () => [], yes), []);
});
