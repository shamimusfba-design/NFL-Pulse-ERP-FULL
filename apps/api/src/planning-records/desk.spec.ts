import { knitByJob, openWork } from './open-work';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinOutside, OutsideRow } from './desk.controller';

test('factories outside: one row per job and factory, what came back was also sent', () => {
  const row = (x: Partial<OutsideRow>): OutsideRow => ({ section: 'dyeing', id: 'a', jobNo: '100', buyer: 'B', styleNo: '', ccd: null, factory: 'Mill', given: 100, sent: 50, received: 0, due: '2027-01-05', order: false, ...x });
  const out = joinOutside([row({}), row({ factory: 'MILL', received: 140, due: '2027-01-09', order: true }), row({ id: 'b' }), row({ section: 'knitting' })]);
  assert.equal(out.length, 3); assert.deepEqual([out[0].given, out[0].sent, out[0].received, out[0].due, out[0].order], [200, 140, 140, '2027-01-09', true]);
});

test('the knitting of a later lot stays with its own lot', async () => {
  const none = async () => [], db = { knitLine: { findMany: async () => [{ id: 'k', jobCode: '40001 3rd', mode: 'IN_HOUSE', stage: 'ACTIVE', finalKg: null, orderKg: 100, openingKnitKg: 30 }] }, knitProduction: { groupBy: async () => [{ knitLineId: 'k', _sum: { knittedKg: 20 } }] }, dyeingLine: { findMany: none }, dyeingStateSlice: { findUnique: async () => null }, productionEntry: { groupBy: none } } as any;
  const work = await openWork(db, [{ id: 'a', quantity: 10, jobNo: '40001' }, { id: 'b', quantity: 10, jobNo: '40001 3rd' }]);
  assert.deepEqual([work.get('a')!.knitting.left, work.get('b')!.knitting.left], [1, 0.5]); assert.deepEqual([...(await knitByJob(db)).entries()], [['40001#3', { need: 100, made: 50 }]]);
});
