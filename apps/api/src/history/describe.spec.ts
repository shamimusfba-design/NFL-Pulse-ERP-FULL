import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe as told, reasonIn } from './describe';

const line = () => '48104 Black';
test('the history tells the line, old value, new value and reason', () => {
  assert.equal(told({}, { L1: { st: 'Submitted' } }, line), '48104 Black: status Submitted');
  assert.equal(told({ L1: { st: 'Submitted' } }, { L1: { st: 'Approved' } }, line), '48104 Black: status Submitted → Approved');
  assert.equal(told({ L1: { rs: 'No dye' } }, {}, line), '48104 Black: removed (reason No dye)');
  assert.equal(told([{ no: 'FI-1', body: 5 }], [{ no: 'FI-1', body: 5 }, { no: 'FI-2', body: -5, rev: 'FI-1', why: 'Wrong job' }], line), '48104 Black: no. FI-2, body kg -5, cancels FI-1, reason Wrong job');
  assert.equal(told({ L1: [{ t: 'dye', q: 5 }] }, { L1: [] }, line), '48104 Black: taken back: entry dye, kg 5');
  assert.equal(told({ L1: { d: '2026-12-30' } }, { L1: { d: '2026-12-31' } }, line), '48104 Black: date 30-Dec-26 → 31-Dec-26');
  assert.equal(reasonIn(told({ L1: { st: 'Approved' } }, { L1: { st: 'Cancelled', why: 'Wrong factory, wrong kg' } }, line)), 'Wrong factory, wrong kg');
  assert.equal(told(2, 3, line), '2 → 3');
});
