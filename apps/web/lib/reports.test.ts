import assert from 'node:assert/strict';
import test from 'node:test';
import { cutRows, NO_CUT, picks } from './reports';

const rows = [{ jobNo: '1', buyer: 'ONLY', merchandiser: 'Mina' }, { jobNo: '2', buyer: 'OVS', merchandiser: null }];
test('a choice never leads to an empty report', () => { assert.deepEqual(picks(rows, { ...NO_CUT, mr: 'Mina' }, 'buyer'), ['ONLY']); assert.deepEqual(picks(rows, NO_CUT, 'buyer'), ['ONLY', 'OVS']); });
test('the search word finds a job', () => assert.deepEqual(cutRows(rows, { ...NO_CUT, q: '2' }), [rows[1]]));
