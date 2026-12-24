import { test } from 'node:test';
import assert from 'node:assert/strict';
import workbook from '../data/trims-consolidated-default.json';
import { allocateJobs, applyIssue, applyReceive, cancelGatePass, defaultRacks, mergeJobs, moveSurplus, surplusLines, tidyStore, type StoreData, type TrimsJob } from './trims-store';
import { applyDelta, diffStore, wireJob, type StoreChange, type StoreDelta } from './trims-sync';

const start = (): StoreData => {
  const d = tidyStore({ jobs: workbook.jobs as TrimsJob[], racks: defaultRacks(), gatePasses: [], movements: [] });
  return { ...d, jobs: allocateJobs(d.jobs, d.racks) };
};
const answer = (c: StoreChange, over: Partial<StoreDelta> = {}): StoreDelta => ({ ...c, revision: 2, canWrite: true, full: false, ...over });

test('the workbook goes to the server and comes back the same', () => {
  const d = start();
  const back = applyDelta(null, answer(diffStore(d, d, 'RESTORE')!, { full: true }));
  assert.equal(back.jobs.length, 175);
  assert.deepEqual(back.jobs.map(wireJob), d.jobs.map(wireJob));
  assert.deepEqual(back.jobs.map((j) => j.items.map((i) => i.balanceQty)), d.jobs.map((j) => j.items.map((i) => i.balanceQty)));
});

test('placing goods again sends only the jobs that really moved', () => {
  const d = start();
  assert.equal(diffStore(d, { ...d, jobs: allocateJobs(d.jobs, d.racks) }), null);
  const racks = d.racks.map((r, i) => (i === 0 ? { ...r, dedicatedBuyer: 'NEW' } : r));
  assert.deepEqual(diffStore(d, { ...d, racks })!.racks.map((r) => r.rackId), [d.racks[0].rackId]);
});

test('a receipt and an issue reach another screen', () => {
  const d = start(), job = d.jobs.find((j) => j.items.some((i) => i.balanceQty > 0))!, it = job.items.find((i) => i.balanceQty > 0)!;
  const got = applyReceive(job, { [it.id]: { receiveQty: 5, qualityStatus: 'PASS', rackNo: it.rackNo, shelfNo: it.shelfNo } }, { day: '2026-12-01', challan: 'C1' });
  const out = applyIssue(got.job, { [it.id]: 2 }, { line: 'L1', receivedBy: '' });
  const after: StoreData = { ...d, jobs: d.jobs.map((j) => (j === job ? out.job : j)), gatePasses: [out.pass!], movements: [...out.movements, ...got.movements] };
  const change = diffStore(d, after)!;
  assert.deepEqual([change.jobs.length, change.movements.map((m) => m.itemId), change.gatePasses.length], [1, [it.id, it.id], 1]);
  const other = applyDelta(d, answer(change));
  assert.deepEqual(wireJob(other.jobs.find((j) => j.id === job.id)!), wireJob(out.job));
  assert.equal(other.jobs[0].id, d.jobs[0].id); // order kept
});

test('moved surplus names the item of each job, so the server can check both', () => {
  const d = start(), line = surplusLines(d.jobs)[0], target = d.jobs.find((j) => j.id !== line.jobId)!;
  const r = moveSurplus(d.jobs, line, target.id, 1);
  const [from, to] = r.movements;
  assert.deepEqual([from.jobId, from.itemId, to.jobId], [line.jobId, line.item.id, target.id]);
  assert.ok(r.jobs.find((j) => j.id === target.id)!.items.some((i) => i.id === to.itemId && i.receivedQty === 1));
});

test('deleted and new jobs', () => {
  const d = start(), added = { ...d.jobs[0], id: 'NEW', jobNo: 'X1' };
  const next = applyDelta(d, answer(diffStore(d, { ...d, jobs: [added, ...d.jobs.slice(1)] })!));
  assert.deepEqual([next.jobs.length, next.jobs[0].id, next.jobs.some((j) => j.id === d.jobs[0].id)], [175, 'NEW', false]);
});

test('importing the old number of a renamed job adds a job and keeps the renamed one', () => {
  const d = start(), [first] = d.jobs;
  const renamed: StoreData = { ...d, jobs: [{ ...first, jobNo: `${first.jobNo} 1st` }, ...d.jobs.slice(1)] };
  const next = applyDelta(renamed, answer(diffStore(renamed, { ...renamed, jobs: mergeJobs(renamed.jobs, [first]) }, 'IMPORT')!));
  assert.equal(next.jobs.length, 176);
  assert.equal(new Set(next.jobs.map((j) => j.id)).size, 176);
  assert.ok(next.jobs.some((j) => j.jobNo === `${first.jobNo} 1st`));
});

test('a cancelled gate pass is sent as a cancellation, not as a new pass', () => {
  const d = start(), job = d.jobs.find((j) => j.items.some((i) => i.receivedQty > i.deliveredQty && i.qualityStatus !== 'FAIL'))!, it = job.items.find((i) => i.receivedQty > i.deliveredQty)!;
  const out = applyIssue(job, { [it.id]: 1 }, { line: 'L1', receivedBy: '' });
  const issued: StoreData = { ...d, jobs: d.jobs.map((j) => (j === job ? out.job : j)), gatePasses: [out.pass!], movements: out.movements };
  const change = diffStore(issued, cancelGatePass(issued, out.pass!.no, 'Wrong')!)!;
  assert.deepEqual([change.gatePasses, change.cancelledPasses, change.movements.map((m) => [m.type, m.qty]), change.jobs.length], [[], [{ no: out.pass!.no, reason: 'Wrong' }], [['CANCEL', 1]], 1]);
});

test('a list from merchandising keeps its link and gets its type on arrival', () => {
  const d = start(), wire = wireJob(d.jobs[0]);
  const next = applyDelta(d, answer(diffStore(d, { ...d, racks: d.racks.map((r, i) => (i ? r : { ...r, zone: 'x' })) })!, { jobs: [{ ...wire, items: [{ ...wire.items[0], itemName: 'Zipper - Black', baseName: 'Zipper', category: '' as never, checklistLineId: 'L1' }] }] }));
  assert.deepEqual([next.jobs[0].items[0].category, wireJob(next.jobs[0]).items[0].checklistLineId], ['ZIPPER', 'L1']);
});
