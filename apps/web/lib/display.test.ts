import assert from 'node:assert/strict';
import test from 'node:test';
import { displayJobNo, jobSearch, jobWithBuyer } from './display';
import { filterQuality, NO_FILTER } from './quality';

test('the job number stands without the buyer', () => {
  assert.equal(displayJobNo('48460'), '48460');
  assert.equal(displayJobNo('48460 2nd'), '48460 2nd');
  assert.equal(displayJobNo('ONL 48460'), '48460');
  assert.equal(displayJobNo('BS-NMT 45590 4TH'), '45590 4th');
  assert.equal(displayJobNo('GBX 49013 2nd Rev'), '49013 2nd Rev');
  assert.equal(displayJobNo('New ADV-375'), 'New ADV-375');
  assert.equal(displayJobNo(null), '—');
});

test('without a buyer beside it the whole name goes in front, once', () => {
  assert.equal(jobWithBuyer('48460', 'ONLY'), 'ONLY 48460');
  assert.equal(jobWithBuyer('ONL 48460', { name: 'Only' }), 'ONLY 48460');
  assert.equal(jobWithBuyer('48460', null), '48460');
});

test('a search finds the job by its number, with the short name and with the name of the buyer', () => {
  const rows = [{ jobNo: '48460', buyer: 'ONLY' }, { jobNo: '47794', buyer: 'Only & Sons' }, { jobNo: 'BS-NMT 45590 4th', buyer: 'Name It' }], found = (q: string) => filterQuality(rows, { ...NO_FILTER, q }).map((r) => r.jobNo);
  for (const q of ['48460', 'ONL 48460', 'only 48460']) assert.deepEqual(found(q), ['48460']);
  for (const q of ['ONS 47794', 'only & sons 47794']) assert.deepEqual(found(q), ['47794']);
  for (const q of ['NMT 45590', 'BS-NMT 45590', '45590']) assert.deepEqual(found(q), ['BS-NMT 45590 4th']);
  assert.equal(jobSearch(null, 'ONLY'), '');
});
