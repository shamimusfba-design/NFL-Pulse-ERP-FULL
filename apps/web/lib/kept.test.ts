import assert from 'node:assert/strict';
import test from 'node:test';
import { ahead, dated, keeper, pattern, remember } from '../../../demo-site/kept';

/** The two calls of the browser's CacheStorage that keeper uses, in memory. */
function memory() {
  const all = new Map<string, Map<string, Response>>();
  const open = async (n: string) => {
    const m = all.get(n) ?? new Map<string, Response>(); all.set(n, m);
    return { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => { m.set(k, r); }, keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r: { url: string }) => m.delete(r.url) };
  };
  return { all, caches: { open, delete: async (n: string) => all.delete(n), keys: async () => [...all.keys()] } as unknown as CacheStorage };
}
const answer = (v: unknown, status = 200, type = 'application/json') => new Response(JSON.stringify(v), { status, headers: { 'content-type': type } }), A = { sub: 'a', roles: ['CUTTING'] }, B = { sub: 'b', roles: ['CUTTING'] };

test('an answer comes back for the same person and address only', async () => {
  const k = keeper('1', memory().caches);
  await k.keep(A, '/api/x?d=1', answer([1]), k.mark());
  assert.deepEqual(await (await k.find(A, '/api/x?d=1'))!.response.json(), [1]);
  assert.equal(await k.find(B, '/api/x?d=1'), undefined);
  assert.equal(await k.find({ ...A, roles: ['ADMIN'] }, '/api/x?d=1'), undefined);
  assert.equal(await k.find(A, '/api/x?d=2'), undefined);
});
test('a save empties everything, and an answer that was under way during it is not kept', async () => {
  const k = keeper('1', memory().caches), mark = k.mark();
  await k.keep(A, '/api/x', answer(1), mark); await k.forget();
  assert.equal(await k.find(A, '/api/x'), undefined);
  await k.keep(A, '/api/x', answer(1), mark);
  assert.equal(await k.find(A, '/api/x'), undefined);
  await k.keep(A, '/api/x', answer(2), k.mark());
  assert.equal(await (await k.find(A, '/api/x'))!.response.json(), 2);
});
test('errors, files and the sign-in are not kept; an earlier release goes', async () => {
  const m = memory(), k = keeper('2', m.caches);
  await k.keep(A, '/api/x', answer(1, 500), 0); await k.keep(A, '/api/y', answer(1, 200, 'text/csv'), 0);
  assert.equal(await k.find(A, '/api/x') || await k.find(A, '/api/y'), undefined);
  assert.deepEqual(['/api/auth/login', '/api/auth/me', '/api/trims/changes', '/api/masters/lines'].map(k.canKeep), [false, true, false, true]);
  await k.keep(A, '/api/z?f=1', answer(1), 0); await k.keep(A, '/api/zz', answer(1), 0); await k.drop('/api/z');
  assert.equal(await k.find(A, '/api/z?f=1'), undefined); assert.ok(await k.find(A, '/api/zz'));
  await m.caches.open('nfl-kept-1'); await k.tidy();
  assert.deepEqual([...m.all.keys()], ['nfl-kept-2']);
});
test('dates near today move with the day', () => {
  assert.equal(pattern('/a?from=2026-12-20&to=2026-12-26&m=2026-05-01', '2026-12-26'), '/a?from={-6}&to={0}&m=2026-05-01');
  assert.equal(dated('/a?from={-6}&to={0}', '2027-01-03'), '/a?from=2026-12-28&to=2027-01-03');
});
test('the last thing asked is asked ahead first, once', () => {
  const s = remember(remember(remember({}, 'a', '/api/1'), 'a', '/api/2'), 'a', '/api/1');
  assert.deepEqual(s.a, ['/api/1', '/api/2']);
  assert.deepEqual(ahead(s, 'a').slice(0, 2), ['/api/1', '/api/2']);
  assert.equal(new Set(ahead(s, 'b')).size, ahead(s, 'b').length);
});
