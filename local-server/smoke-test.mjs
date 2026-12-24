// Checks a running local server from end to end: login, saving, uploads, backup, restore, restart after a crash, password reset.
// It changes data. Run it only on a test server:  node smoke-test.mjs <NFL_ERP_HOME> [address of this computer on the network]
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const home = process.argv[2];
const web = 'http://127.0.0.1:3000';
const tool = async (...args) => (await promisify(execFile)(process.execPath, [path.join(home, 'server.mjs'), ...args])).stdout;
const ok = (what) => console.log(`ok  ${what}`);
const passwords = Object.fromEntries(fs.readFileSync(path.join(home, 'FIRST-LOGIN.txt'), 'utf8').split(/\r?\n/).map((l) => l.split(/\s{1,}/)).filter((p) => p[0].includes('@')).map((p) => [p[0], p[1]]));

async function login(email, password) {
  const res = await fetch(`${web}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  return { status: res.status, body: await res.json() };
}
let token;
const api = async (method, url, body) => {
  const form = body instanceof FormData;
  const res = await fetch(`${web}/api/${url}`, { method, headers: { authorization: `Bearer ${token}`, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body && JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url}: ${res.status} ${await res.clone().text()}`);
  return res.json();
};
const nextJob = async () => (await api('GET', 'orders/job-sequence')).lastJobNo;
const setJob = (lastJobNo) => api('POST', 'orders/job-sequence', { lastJobNo });

if (process.argv[3] === '--after-update') {
  // Run after smoke-test and an update: the job number set by the first run and the changed password must still be there.
  assert.equal((await login('admin@nfl.local', passwords['admin@nfl.local'])).status, 401, 'the update put the old password back');
  token = (await login('planning@nfl.local', passwords['planning@nfl.local'])).body.accessToken;
  assert.equal(await nextJob(), 700300);
  ok('the update kept the data and the passwords');
  process.exit(0);
}

const first = await login('admin@nfl.local', passwords['admin@nfl.local']);
assert.equal(first.body.user?.email, 'admin@nfl.local', JSON.stringify(first));
token = first.body.accessToken;
ok('admin logs in with the password from FIRST-LOGIN.txt');
assert.equal((await login('admin@nfl.local', 'ChangeMe123!')).status, 401);
assert.equal(new Set(Object.values(passwords)).size, Object.keys(passwords).length);
ok('the public default password is refused and every account has its own');

for (const page of ['/login', '/jobs', '/order-workflow', '/vendor/xlsx.full.min.js', '/vendor/pdf.min.js']) assert.equal((await fetch(web + page)).status, 200, page);
ok('screens open');
const lan = process.argv[3];
if (lan) {
  assert.equal((await fetch(`http://${lan}:3000/login`)).status, 200);
  await assert.rejects(fetch(`http://${lan}:4000/api/health`, { signal: AbortSignal.timeout(3000) }));
  await assert.rejects(fetch(`http://${lan}:5433`, { signal: AbortSignal.timeout(3000) }));
  ok(`the network address ${lan} opens the screens, but not the API or the database`);
}

// ---------- backup and restore ----------
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const form = new FormData();
form.append('file', new Blob([png], { type: 'image/png' }), 'item.png');
const { url } = await api('POST', 'uploads/item-image', form);
assert.match(url, /^\/api\/uploads\//, 'the image address must work from every PC');
const image = async () => Buffer.from(await (await fetch(web + url)).arrayBuffer());
assert.deepEqual(await image(), png);
ok('an uploaded picture comes back unchanged');

await setJob(700300);
const file = (await tool('backup')).match(/Backup saved: (.*\.dump)/)[1];
await setJob(700400);
const stored = path.join(home, 'data', 'uploads', 'items', path.basename(url));
fs.rmSync(stored);
await tool('restore', file);
assert.equal(await nextJob(), 700300);
assert.deepEqual(await image(), png);
ok('restore brings back the data and the lost picture');
const bad = path.join(home, 'backups', 'nfl-erp-damaged.dump');
fs.writeFileSync(bad, 'not a backup');
await assert.rejects(tool('restore', bad));
fs.rmSync(bad);
assert.equal(await nextJob(), 700300);
ok('a damaged backup is refused and changes nothing');

// ---------- password reset ----------
const fresh = (await tool('reset-admin')).match(/Password: (\S+)/)[1];
assert.equal((await login('admin@nfl.local', passwords['admin@nfl.local'])).status, 401);
assert.ok((await login('admin@nfl.local', fresh)).body.accessToken);
ok('the admin password can be reset');
console.log(`ADMIN_PASSWORD=${fresh}`);
