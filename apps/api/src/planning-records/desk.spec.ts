import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinOutside, OutsideRow } from './desk.controller';

test('factories outside: one row per job and factory, what came back was also sent', () => {
  const row = (x: Partial<OutsideRow>): OutsideRow => ({ section: 'dyeing', id: 'a', jobNo: '100', buyer: 'B', styleNo: '', ccd: null, factory: 'Mill', given: 100, sent: 50, received: 0, due: '2027-01-05', order: false, ...x });
  const out = joinOutside([row({}), row({ factory: 'MILL', received: 140, due: '2027-01-09', order: true }), row({ id: 'b' }), row({ section: 'knitting' })]);
  assert.equal(out.length, 3); assert.deepEqual([out[0].given, out[0].sent, out[0].received, out[0].due, out[0].order], [200, 140, 140, '2027-01-09', true]);
});
