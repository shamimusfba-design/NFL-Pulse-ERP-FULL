import test from 'node:test';
import assert from 'node:assert/strict';
import { isWrite } from './fresh';

test('only a saved change is told to the other tabs', () => {
  assert.equal(isWrite('/cutting/entries', 'POST'), true);
  assert.equal(isWrite('/stores/greige/state', 'put'), true);
  assert.equal(isWrite('/cutting/board'), false);
  assert.equal(isWrite('/cutting/board', 'GET'), false);
  assert.equal(isWrite('/auth/refresh', 'POST'), false);
});
