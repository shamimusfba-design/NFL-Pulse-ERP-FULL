import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trimsOf, type MerchRow } from './merch';
import { arrive, type ApprovedList } from './trims-arrival';
import { binPages } from './trims-lots';
import { isNewChecklist, isRequest, setChecklistStatus, type StoreData } from './trims-store';

const list = (over: Partial<ApprovedList> = {}): ApprovedList => ({
  jobNo: '91001', buyer: 'BESTSELLER (ONLY)', styleNo: 'S1', itemDescription: 'Tee', orderQty: 1000, merchandiser: 'Rahim', shipmentDate: '2027-02-10T00:00:00.000Z', approvedDay: '2026-12-29',
  lines: [{ id: 'L1', name: 'Main label', unit: 'pcs', perPc: 1, wastePct: 3, requiredQty: 1030, orderQty: 1000 }, { id: 'L2', name: 'Zipper', colour: 'Black', unit: 'pcs', perPc: 1, wastePct: 5, requiredQty: 1050, orderQty: 1000, imported: true }], ...over,
});
const empty: StoreData = { jobs: [], racks: [], gatePasses: [], movements: [] };

test('an approved checklist stands in the store as a request until it is accepted', () => {
  const { jobs: [job] } = arrive(empty, list(), '2026-12-30');
  assert.deepEqual([job.jobNo, job.buyer, job.checklistStatus, job.shipmentDate, job.requestDate, job.merchandiser, job.items.map((i) => [i.totalOrderQty, i.imported ?? false])], ['91001', 'ONLY', 'PENDING_REVIEW', '2027-02-10', '2026-12-29', 'Rahim', [[1030, false], [1050, true]]]);
  assert.deepEqual([isNewChecklist(job), isRequest(job)], [true, true]);
  const taken = setChecklistStatus(job, 'ACCEPTED', '2026-12-30');
  assert.deepEqual([isNewChecklist(taken), isRequest(taken)], [false, false]);
});

test('a corrected checklist comes back on the same job; received goods stay and keep the job in the list', () => {
  const first = arrive(empty, list(), '2026-12-29'), job = first.jobs[0];
  const store = { ...first, jobs: [{ ...setChecklistStatus(job, 'REVIEW_REQUESTED', '2026-12-29', 'Label size'), items: job.items.map((it, i) => (i ? it : { ...it, receivedQty: 400 })) }] };
  const { jobs } = arrive(store, list({ lines: [{ ...list().lines[0], requiredQty: 1200 }] }), '2026-12-29');
  assert.deepEqual([jobs.length, jobs[0].checklistStatus, jobs[0].storeReviewNote, jobs[0].items.map((i) => [i.totalOrderQty, i.receivedQty])], [1, 'PENDING_REVIEW', undefined, [[1200, 400]]]);
  assert.deepEqual([isNewChecklist(jobs[0]), isRequest(jobs[0])], [true, false]);
});

test('merchandising sees where its checklist is', () => {
  const at = (checklist: string, status?: string) => trimsOf({ checklist, trims: { ordered: 'NOT_STARTED', inHouse: 'NOT_RECEIVED', orderedLines: 0, lines: 2 }, trimsStore: status ? { status, items: 2, inHouse: 0, received: false } : null } as MerchRow);
  assert.deepEqual([at('DRAFT'), at('SUBMITTED'), at('RETURNED'), at('READY'), at('DRAFT', 'REVIEW_REQUESTED'), at('SUBMITTED', 'REVIEW_REQUESTED')], ['DRAFT', 'WITH_PLANNING', 'SENT_BACK', 'TO_ORDER', 'SENT_BACK', 'WITH_PLANNING']);
});

test('pages of a bin card', () => assert.deepEqual([binPages('S75', 90), binPages('A4', 0), binPages('A4', 27), binPages('A4', 28), binPages('A5', 40), binPages('A6', 26)], [1, 1, 1, 2, 2, 3]));
