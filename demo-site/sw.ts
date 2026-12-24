// Service worker of the demo: answers /api/* with the ERP's own API on a sample database in this browser.
// sw.js loads it, so pages, tabs and the older iframe screens all use the same database.
import { startServer } from './server';
import { files, onFile } from './node-shims';

declare const self: any;
declare const DEMO: { build: string; pglite: string; pgdata: string; compiler: string; sample: string };
const ASSETS = `nfl-demo-${DEMO.build}`;
const DB_PREFIX = 'nfl-demo-';
const JSON_TYPE = { 'content-type': 'application/json' };

/** Each big file is downloaded once per build: the site is on a free plan with a daily limit. */
async function asset(url: string): Promise<Response> {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`${url} is missing`);
  await cache.put(url, res.clone());
  return res;
}
const compile = async (url: string) => WebAssembly.compile(await (await asset(url)).arrayBuffer());

// ---------- small store beside the database: uploaded files, and the name of the present database ----------
const idb = new Promise<IDBDatabase>((done, fail) => {
  const open = indexedDB.open('nfl-demo-files', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files');
  open.onsuccess = () => done(open.result);
  open.onerror = () => fail(open.error);
});
const store = async <T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) => {
  const request = run((await idb).transaction('files', mode).objectStore('files'));
  return new Promise<T>((done, fail) => { request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); });
};
const dropDatabase = (name: string) => new Promise<void>((done) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => done(); });

async function start() {
  const [compiler, wasmModule, fsBundle] = await Promise.all([compile(DEMO.compiler), compile(DEMO.pglite), asset(DEMO.pgdata).then((r) => r.blob())]);
  (globalThis as any).__queryCompiler = compiler;
  // "ready" is written last. Without it the first start was cut off, and the half-made database is thrown away.
  let ready = await store<string | undefined>('readonly', (s) => s.get('ready'));
  if (ready?.split('/')[0] !== DEMO.build) {
    for (const { name } of (await indexedDB.databases?.()) ?? []) if (name?.includes(DB_PREFIX) && name !== 'nfl-demo-files') await dropDatabase(name);
    await store('readwrite', (s) => s.clear());
    ready = undefined;
  }
  const name = ready ?? `${DEMO.build}/${Date.now()}`;
  const server = await startServer({
    dataDir: `idb://${DB_PREFIX}${name.replace('/', '-')}`, wasmModule, fsBundle, relaxedDurability: true,
    ...(ready ? {} : { loadDataDir: await (await asset(DEMO.sample)).blob() }),
  } as any);
  if (!ready) {
    await bringUpToDate(server.db);
    await server.save();
    await store('readwrite', (s) => s.put(name, 'ready'));
    for (const old of await caches.keys()) if (old.startsWith('nfl-demo-') && old !== ASSETS) await caches.delete(old);
  }
  for (const key of await store('readonly', (s) => s.getAllKeys())) if (String(key).startsWith('/')) files.set(String(key), await store('readonly', (s) => s.get(key)));
  onFile.changed = (path: string, data: any) => void store('readwrite', (s) => (data ? s.put(data, path) : s.delete(path)) as IDBRequest);
  return server;
}

/** The sample was made on the day of the build. Moving every date by whole days keeps "late", "today" and "next week" true. */
async function bringUpToDate(db: any) {
  const made = (await db.query(`select value from demo_info where key = 'made'`)).rows[0].value as string;
  const today = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); // Dhaka
  const days = Math.round((Date.parse(today) - Date.parse(made)) / 86400e3);
  if (days <= 0) return;
  const { rows } = await db.query(`select c.table_name t, c.column_name c, c.data_type d from information_schema.columns c
    join information_schema.tables b on b.table_name = c.table_name and b.table_schema = 'public' and b.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and (c.data_type in ('date', 'jsonb') or c.data_type like 'timestamp%') and c.table_name not in ('demo_info', '_prisma_migrations')`);
  const shift = (text: string) => text.replace(/"(\d{4}-\d{2}-\d{2})(?=["T])/g, (all, d) => { const t = Date.parse(d); return Number.isNaN(t) ? all : `"${new Date(t + days * 86400e3).toISOString().slice(0, 10)}`; });
  await db.transaction(async (tx: any) => {
    for (const { t, c, d } of rows) {
      if (d === 'jsonb') { // dates inside JSON
        const found = (await tx.query(`select ctid::text id, "${c}"::text v from "${t}" where "${c}"::text ~ '"\\d{4}-\\d{2}-\\d{2}["T]'`)).rows as Array<{ id: string; v: string }>;
        if (found.length) await tx.query(`update "${t}" set "${c}" = n.v::jsonb from unnest($1::text[], $2::text[]) n(id, v) where "${t}".ctid = n.id::tid`, [found.map((r) => r.id), found.map((r) => shift(r.v))]);
      } else { // far away and back, so no row meets the old date of another one in a unique index
        const by = (n: number) => `update "${t}" set "${c}" = "${c}" + ${d === 'date' ? n : `interval '${n} days'`} where "${c}" is not null`;
        await tx.exec(`${by(200000)}; ${by(days - 200000)}`);
      }
    }
  });
}

let server: ReturnType<typeof start> | null = null;
/** The browser stops an idle service worker; the next request starts the server again on the stored database. */
const running = () => (server ??= start().catch((e) => { server = null; throw e; }));

/** The demo holds nothing to protect: any password opens it. A department's address gives that department's rights, any other address the administrator's. */
async function anyLogin(db: any, request: Request) {
  const { email } = await request.json().catch(() => ({}));
  const known = (await db.query('select email from "User" where email = $1 and active', [String(email ?? '').trim().toLowerCase()])).rows[0];
  return new Request(request.url, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ email: known?.email ?? 'admin@nfl.local', password: 'ChangeMe123!' }) });
}

/**
 * The Trims Store is not part of the demo: it is in use with the store's own jobs. On "not found" the screen works from its
 * browser copy (apps/web/components/trims/browserStore.ts), which holds those jobs and is not touched by a new release or a reset.
 */
const OWN_DATA = '/api/trims/changes';

async function answer(request: Request): Promise<Response> {
  if (new URL(request.url).pathname === OWN_DATA) return new Response(JSON.stringify({ message: 'The Trims Store of this site keeps its data in this browser.' }), { status: 404, headers: JSON_TYPE });
  let s: Awaited<ReturnType<typeof start>>;
  try { s = await running(); } catch (e) {
    console.error('[demo] could not start', e);
    return new Response(JSON.stringify({ message: 'The demo could not start in this browser. Reload the page, or try Chrome.' }), { status: 503, headers: JSON_TYPE });
  }
  const response = await s.handle(new URL(request.url).pathname === '/api/auth/login' ? await anyLogin(s.db, request) : request);
  if (request.method !== 'GET') await s.save();
  return response;
}

self.addEventListener('fetch', (event: any) => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) event.respondWith(answer(event.request));
});
self.addEventListener('message', (event: any) => {
  if (event.data === 'DEMO_CLAIM') event.waitUntil(self.clients.claim());
  if (event.data === 'DEMO_START') event.waitUntil(running().catch(() => undefined));
  if (event.data === 'DEMO_RESET') event.waitUntil((async () => {
    const old = await running().catch(() => null);
    await old?.db.close();
    await store('readwrite', (s) => s.clear());
    server = null;
    await running();
    event.source.postMessage('DEMO_RESET_DONE');
  })());
});
