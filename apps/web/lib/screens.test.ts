import assert from 'node:assert/strict';
import test from 'node:test';
import { canOpen, cleanPath, isOnline, linkFrom, merged, seal, unseal } from './screens';

test('a screen opens pages of this site only, without the full screen mark', () => {
  assert.equal(cleanPath('/floor-display?floor=Sewing+1&full=1'), '/floor-display?floor=Sewing+1');
  for (const bad of ['https://evil.example/x', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)', undefined, 7]) assert.equal(cleanPath(bad), '/');
});

test('the tree follows what the database tells', () => {
  let t = merged({}, '/', { a: { n: 'x', s: 1 } }, false);
  t = merged(t, '/a', { v: 'y', s: 2 }, true); assert.deepEqual(t, { a: { n: 'x', v: 'y', s: 2 } });
  t = merged(t, '/b', { n: 'z' }, false); t = merged(t, '/a/v', 'new', false); assert.deepEqual(t, { a: { n: 'x', v: 'new', s: 2 }, b: { n: 'z' } });
  assert.deepEqual(merged(t, '/a', null, false), { b: { n: 'z' } });
  assert.deepEqual(merged(t, '/', null, false), {});
});

test('what is sent opens only with the same secret, and the place does not show it', async () => {
  const view = { path: '/modules/sewing', state: { 'x|filter': { buyer: 'কিছু' } } };
  const a = await linkFrom('https://db', 'one'), same = await linkFrom('https://db', 'one'), b = await linkFrom('https://db', 'two'), text = await seal(a.key, view);
  assert.deepEqual(await unseal(same.key, text), view); assert.equal(await unseal(b.key, text), null); assert.equal(await unseal(a.key, null), null);
  assert.match(a.url, /^https:\/\/db\/screens\/[0-9a-f]{64}$/); assert.equal(a.url, same.url); assert.notEqual(a.url, b.url);
});

test('a screen is on while it reports, also when the clock of the PC is wrong', () => {
  assert.equal(isOnline(1_000_000, 0, 1_060_000), true); assert.equal(isOnline(1_000_000, 0, 1_200_000), false); assert.equal(isOnline(0, 9_990_000, 10_000_000), true);
});

test('a weak TV opens its own boards only', () => {
  assert.equal(canOpen({ pages: ['/floor-display'] }, '/floor-display?floor=1'), true); assert.equal(canOpen({ pages: ['/floor-display'] }, '/modules/cutting'), false); assert.equal(canOpen({}, '/modules/cutting'), true);
});
