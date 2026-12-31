// Service worker of the demo: answers /api/* with the ERP's own API on a sample database in this browser.
// sw.js loads it, so pages, tabs and the older iframe screens all use the same database.
import { ahead, keeper, remember, type Seen } from './kept';
import { type Feed, feedOf, get, JOBS, JOBS_DAY, ofDay, send, since, type Sent } from './feed';
import { type Live, withLive } from './live-board';
import { migrate } from './migrate';
import { type KeptSettings, readSettings, writeSettings } from './settings';
import { type DemoUser, ACCESS_SECRET, session, verify } from './token';

declare const self: any;
declare const DEMO: { build: string; /** database where the screens of other computers meet */ screens: string; server: string; pdf: string; pglite: string; pgdata: string; compiler: string; sample: string; /** what a page shows on a TV, without the database */ tv?: Record<string, string>; /** what the place and the key of the entries from NFL Live are made of (feed.ts) */ live?: string; migrations?: string; /** the data is the factory's own and needs its password */ lock?: { salt: string; rounds: number; check: string; /** for each login the key of the data, locked with its password */ doors: Record<string, string>; /** the same for single people, filed under the SHA-256 of the address, so that no name is in the public file */ people?: Record<string, string>; /** people who are not in the data yet, or get a role more: locked with the key of the data */ staff?: string }; users: DemoUser[]; steps: { base: string; files: string[] } };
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
const compiling = new Map<string, Promise<WebAssembly.Module>>();
const compile = (url: string) => {
  if (!compiling.has(url)) { const job = asset(url).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b)); compiling.set(url, job); job.catch(() => compiling.delete(url)); }
  return compiling.get(url)!;
};

const kept = keeper(DEMO.build, caches);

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

// ---------- Demo mode (Settings) ----------
/**
 * On: the data of the file, filled up by fill/. Off: a second database without any entry, for real use. Each keeps its own entries in this
 * browser, so switching loses nothing and never mixes the two. What belongs to one database has its name in front of the key when it is off.
 */
let off: Promise<boolean> | null = null;
const isOff = () => (off ??= store<string | undefined>('readonly', (s) => s.get('mode')).then((m) => m === 'off').catch(() => false));
const SHARED = ['key', 'seen', 'mode'], OFF = 'off:';
const own = async (key: string) => ((await isOff()) && !SHARED.includes(key) ? OFF + key : key);
const read = async <T>(key: string) => { const k = await own(key); return store<T>('readonly', (s) => s.get(k)); };
const write = async (key: string, value: unknown) => { const k = await own(key); await store('readwrite', (s) => s.put(value, k)); };
const erase = async (key: string) => { const k = await own(key); await store('readwrite', (s) => s.delete(k) as IDBRequest); };
const dropDatabase = (name: string) => new Promise<void>((done) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => done(); });

// ---------- the lock of the factory's own data ----------
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const unseal = (key: CryptoKey, data: Uint8Array) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
type Kept = { salt: string; key: CryptoKey } | undefined;
/** The key of this device. The password itself is not kept. */
const keptKey = async () => { const k = await read<Kept>('key'); return k && k.salt === DEMO.lock?.salt ? k.key : undefined; };
const locked = async () => !!DEMO.lock && !(await keptKey());
/** Empties the store of the present mode but for the key, what each person opens most and what was set on the Settings pages: a new release does not ask for them again. */
const clearStore = async (settingsToo = false) => {
  const present = await isOff(), stay = await Promise.all((settingsToo ? SHARED : [...SHARED, 'settings']).map(own));
  for (const k of (await store('readonly', (s) => s.getAllKeys())).map(String)) if (k.startsWith(OFF) === present && !stay.includes(k)) await store('readwrite', (s) => s.delete(k) as IDBRequest);
  await kept.forget();
};
const sha = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Opens the lock with the password of this login. False: unknown address or wrong password. */
async function unlock(email: string, password: unknown): Promise<boolean> {
  const lock = DEMO.lock!, mark = lock.people ? await sha(email) : '', door = Object.hasOwn(lock.doors, email) ? bytes(lock.doors[email]) : lock.people && Object.hasOwn(lock.people, mark) ? bytes(lock.people[mark]) : null; if (!door) return false;
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')), 'PBKDF2', false, ['deriveKey']);
  const own = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array([...bytes(lock.salt), ...new TextEncoder().encode(email)]), iterations: lock.rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const found = await unseal(own, door).catch(() => null); if (!found) return false;
  const key = await crypto.subtle.importKey('raw', found, 'AES-GCM', false, ['decrypt']);
  await tidy().catch(() => undefined); // it empties the store after a new release
  await write('key', { salt: lock.salt, key });
  return true;
}
async function firstData(): Promise<Blob> {
  const file = await (await asset(DEMO.sample)).blob(); if (!DEMO.lock) return file;
  const key = await keptKey(); if (!key) throw new Error('locked');
  return new Blob([await unseal(key, new Uint8Array(await file.arrayBuffer()))]);
}

/** The release that last opened the database. */
const releaseOf = async (ready: string) => (await read<string | undefined>('release')) ?? ready.split('/')[0];
/** Away with the databases of the present mode and what belongs to them. */
const startAfresh = async () => {
  for (const { name } of (await indexedDB.databases?.()) ?? []) if (name?.includes(DB_PREFIX) && name !== 'nfl-demo-files' && name.includes(`${DB_PREFIX}off-`) === (await isOff())) await dropDatabase(name);
  await clearStore();
};
/**
 * "ready" is written last. Without it the first start was cut off, and that database is thrown away. One of an earlier release stays, with
 * all entries, as long as the published data file is the same (`start` brings it up to date). The made-up data starts afresh: its days move.
 * With Demo mode off nothing comes from the data file, so those entries always stay.
 */
let tidied: Promise<string | undefined> | null = null;
const tidy = () => (tidied ??= (async () => {
  const ready = await read<string | undefined>('ready');
  if (ready && ((await releaseOf(ready)) === DEMO.build || (DEMO.migrations && ((await isOff()) || (await read<string | undefined>('data')) === DEMO.sample)))) return ready;
  await startAfresh();
  return undefined;
})());

/** heavy.ts: about 4 MB of code. A small device that only shows the Trims Store never gets here. */
async function loadServer() {
  if (!self.__demoServer) (0, eval)(await (await asset(DEMO.server)).text());
  return self.__demoServer as { startServer: typeof import('./server').startServer; files: Map<string, Uint8Array>; onFile: { changed?: (path: string, data: any) => void } } & Pick<typeof import('./fill/index'), 'empty' | 'fillDemo' | 'fillPapers' | 'warehouse'>;
}

/** pdf-parse.ts asks for this when a PDF is read. The file does not leave the browser. */
self.__demoPdf = async () => {
  if (!self.__pdfParse) (0, eval)(await (await asset(DEMO.pdf)).text());
  return self.__pdfParse;
};

async function start() {
  const [{ startServer, files, onFile, empty }, compiler, wasmModule, fsBundle] = await Promise.all([loadServer(), compile(DEMO.compiler), compile(DEMO.pglite), asset(DEMO.pgdata).then((r) => r.blob())]);
  (globalThis as any).__queryCompiler = compiler;
  let ready = await tidy();
  await kept.tidy().catch(() => undefined);
  const migrations = DEMO.migrations ? await (await asset(DEMO.migrations)).json() : []; // before the old database is touched: a lost connection must not cost the entries
  const open = (name: string, loadDataDir?: Blob) => startServer({ dataDir: `idb://${DB_PREFIX}${name.replace('/', '-')}`, wasmModule, fsBundle, relaxedDurability: true, ...(loadDataDir && { loadDataDir }) } as any);
  const oldCaches = async () => { for (const old of await caches.keys()) if (old.startsWith('nfl-demo-') && old !== ASSETS) await caches.delete(old); };
  let server: Awaited<ReturnType<typeof open>> | undefined, lost = false;
  // The entries of an earlier release go on in this one. If they cannot, the site starts afresh and page.js says so.
  if (ready && (await releaseOf(ready)) !== DEMO.build) for (let go = 1; go <= 2 && !server; go++) {
    let old: typeof server;
    try {
      old = await open(ready!); await migrate(old.db, migrations); if (DEMO.lock?.people) await people(old.db);
      if (await read('users')) await saveAccounts(old.db);
      await old.save(); await write('release', DEMO.build); server = old; await oldCaches();
    } catch (e) {
      console.warn('[demo] the database of the earlier release does not open', e); await old?.db.close().catch(() => undefined);
      if (go === 2) { if (await isOff()) throw e; /* real entries are never thrown away */ await startAfresh(); ready = undefined; lost = true; }
    }
  }
  const blank = await isOff(), name = ready ?? `${blank ? 'off-' : ''}${DEMO.build}/${Date.now()}`;
  server ??= await open(name, ready ? undefined : await firstData());
  if (!ready) {
    await migrate(server.db, migrations);
    if (blank) await empty(server.db); else await bringUpToDate(server.db);
    if (DEMO.lock?.people) await people(server.db);
    const kept = await read<KeptSettings | undefined>('settings'); if (kept) await writeSettings(server.db, kept);
    await server.save();
    for (const [key, value] of [['release', DEMO.build], ['data', DEMO.sample], ...(lost ? [['lost', 'yes']] : []), ['ready', name]]) await write(key, value);
    await oldCaches();
  }
  const front = blank ? `${OFF}/` : '/'; files.clear();
  for (const key of (await store('readonly', (s) => s.getAllKeys())).map(String)) if (key.startsWith(front)) files.set(key.slice(front.length - 1), await store('readonly', (s) => s.get(key)));
  onFile.changed = (path: string, data: any) => void (data ? write(path, data) : erase(path));
  return server;
}

let filled: { server: unknown; day: string; done: Promise<void> } | null = null;
/** Demo mode on: the gaps of the factory's data are filled up to today, once a day. If that fails, the pages show what is there. */
async function fillUp(s: Awaited<ReturnType<typeof start>>) {
  const day = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); // Dhaka
  if (filled?.server !== s || filled.day !== day) filled = { server: s, day, done: (async () => {
    if ((await isOff()) || !(await s.db.query(`select 1 from demo_info where key = 'real'`)).rows.length) return;
    try { if (await self.__demoServer.fillDemo(s.db)) { await kept.forget(); await s.save(); } } catch (e) { console.warn('[demo] the gaps could not be filled', e); }
  })() };
  return filled.done;
}
let papersOf: typeof filled = null, rest: Promise<void> = Promise.resolve();
/** What is entered through the ERP itself takes longer. It runs behind the pages, between their questions. */
async function fillRest(mine: NonNullable<typeof filled>) {
  const s = await running(); await mine.done; if (mine.server !== s || (await isOff())) return;
  const admin = (await s.db.query(`${PEOPLE} and u.email = 'admin@nflbd.com' group by u.id`)).rows[0] as DemoUser | undefined; if (!admin || !(await s.db.query(`select 1 from demo_info where key = 'filled'`)).rows.length) return;
  const authorization = `Bearer ${session(admin).accessToken}`;
  const api = async (method: string, path: string, body?: unknown) => {
    await quiet(400); if (server === null || filled !== mine) throw new Error('The database was closed');
    const res = await s.handle(new Request(new URL(`/api${path}`, self.location.origin), { method, headers: { authorization, ...JSON_TYPE }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${(await res.text()).slice(0, 200)}`); return res.json();
  };
  try { if (await self.__demoServer.fillPapers(s.db, api)) { await kept.forget(); await s.save(); } } catch (e) { console.warn('[demo] samples and work orders could not be added', e); }
}

/** Settings asks for the mode and changes it. Only the administrator may. */
async function demoMode(request: Request) {
  const can = !!verify((request.headers.get('authorization') ?? '').slice(7), ACCESS_SECRET)?.roles?.includes('ADMIN');
  if (request.method === 'GET') return json(200, { on: !(await isOff()), can });
  if (!can) return json(403, { message: 'Only the administrator changes the Demo mode', statusCode: 403 });
  if (await locked()) return json(423, { message: 'Locked', statusCode: 423 });
  const on = (await request.json().catch(() => ({}))).on !== false, was = !(await isOff()); if (on === was) return json(200, { on });
  const change = async (to: boolean) => { const old = await server?.catch(() => null); await store('readwrite', (s) => s.put(to ? 'on' : 'off', 'mode')); off = server = tidied = filled = null; await rest; /* it stops at its next request */ await old?.db.close().catch(() => undefined); await kept.forget(); };
  await change(on);
  try { await fillUp(await running()); } catch (e) { console.error('[demo] the mode could not be changed', e); await change(was); return json(503, { message: 'The Demo mode could not be changed. Reload the page and try again.', statusCode: 503 }); }
  await kept.forget(); // an answer of the other database that came in between
  for (const c of await self.clients.matchAll()) c.postMessage({ demoMode: on });
  return json(200, { on });
}

/**
 * The merchandisers of the reports came in without a sign-in: each is switched on as name@nflbd.com and keeps the jobs. People the
 * reports do not name (sample merchandisers) come from the locked list, with an id that is the same in every browser.
 */
async function people(db: any) {
  await db.exec(`update "User" u set active = true, email = replace(u.email, '@merchandiser.invalid', '@nflbd.com') where u.email like '%@merchandiser.invalid' and not exists (select 1 from "User" o where o.email = replace(u.email, '@merchandiser.invalid', '@nflbd.com'))`);
  const key = DEMO.lock?.staff && (await keptKey()); if (!key) return;
  const staff = JSON.parse(new TextDecoder().decode(await unseal(key, bytes(DEMO.lock!.staff!)))) as Array<{ email: string; name?: string; roles?: string[] }>;
  for (const p of staff) {
    if (p.name) await db.query(`insert into "User" (id, email, name, "passwordHash", active, "updatedAt") values ($1, $2, $3, '!', true, now()) on conflict (email) do nothing`, [`staff${(await sha(p.email)).slice(0, 20)}`, p.email, p.name]);
    await db.query(`insert into "UserRole" ("userId", "roleId") select u.id, r.id from "User" u, "Role" r where u.email = $1 and r.code = any($2::text[]) on conflict do nothing`, [p.email, p.roles ?? []]);
  }
}

/** The sample was made on the day of the build. Moving every date by whole days keeps "late", "today" and "next week" true. */
async function bringUpToDate(db: any) {
  if ((await db.query(`select 1 from demo_info where key = 'real'`)).rows.length) return; // the factory's own dates stay as they are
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

/** While the person types the password: the big files are fetched and made ready, so that only the data is left to open afterwards. */
const prepare = () => Promise.all([loadServer(), compile(DEMO.pglite), compile(DEMO.compiler), asset(DEMO.pgdata), asset(DEMO.sample)]);

let server: ReturnType<typeof start> | null = null;
/** The browser stops an idle service worker; the next request starts the server again on the stored database. */
const running = () => (server ??= start().catch((e) => { server = tidied = null; throw e; }));

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { ...JSON_TYPE, 'cache-control': 'no-store' } });

// ---------- sign-in ----------
/** An address as it is in the list. A browser may still hold one from before 26 December 2026; the part before the @ is enough. */
const addressOf = (email: unknown) => { const typed = String(email ?? '').trim().toLowerCase(); return typed.includes('@') ? typed.replace(/@nfl\.local$/, '@nflbd.com') : `${typed}@nflbd.com`; };
/** The accounts of the sample, or the list as it is after someone changed it on the accounts page. With made-up data any other address is the administrator. */
async function account(email: unknown): Promise<DemoUser | undefined> {
  const changed = await read<{ build: string; users: DemoUser[] } | undefined>('users').catch(() => undefined);
  const users = changed?.build === DEMO.build ? changed.users : DEMO.users, found = users.find((u) => u.email === addressOf(email));
  return found || DEMO.lock ? found : users.find((u) => u.email === 'admin@nflbd.com') ?? DEMO.users[0];
}
const PEOPLE = `select u.id, u.email, u.name, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') roles
    from "User" u left join "UserRole" x on x."userId" = u.id left join "Role" r on r.id = x."roleId" where u.active`;
/** Somebody who is in the factory's own data and not in the list of the build. Needs the data to be open on this device. */
async function person(email: unknown): Promise<DemoUser | undefined> {
  if (!DEMO.lock?.people || !(await keptKey())) return undefined;
  return (await (await running()).db.query(`${PEOPLE} and u.email = $1 group by u.id`, [addressOf(email)])).rows[0] as DemoUser | undefined;
}
const saveAccounts = async (db: any) => {
  const { rows } = await db.query(`${PEOPLE} group by u.id`);
  await write('users', { build: DEMO.build, users: rows });
};
/**
 * A department's address gives that department's rights. The sample holds nothing to protect, so any password opens it. The factory's own
 * data opens for the logins of the list with their own password, and signing in opens it: nobody is asked a second time.
 */
async function signIn(path: string, request: Request) {
  if (path === '/api/auth/logout') return json(201, { ok: true });
  const body = await request.json().catch(() => ({}));
  if (path === '/api/auth/login') {
    const user = await account(body.email);
    if (user && (!DEMO.lock || (await unlock(user.email, body.password)))) return json(201, session(user));
    if (!user && !server && isTv(request)) return json(503, { message: 'On this TV sign in with the address of a section, such as sewing@nflbd.com' });
    // A single person, such as a merchandiser: the name is in the data only, so the data is opened first
    const own = !user && DEMO.lock?.people && (await unlock(addressOf(body.email), body.password)) ? await person(body.email) : undefined;
    if (own) return json(201, session(own));
    // An employee ID belongs to NFL Live and has its own password there
    return json(401, { message: /^\d{3,}$/.test(String(body.email ?? '').trim()) ? 'Sign in with the address of your section, such as cutting@nflbd.com' : 'Wrong email or password', statusCode: 401 });
  }
  const known = verify(String(body.refreshToken), ACCESS_SECRET), user = known?.type === 'refresh' ? (await account(known.email)) ?? (await person(known.email)) : undefined;
  return user ? json(201, session(user)) : json(401, { message: 'Session expired. Please sign in again.', statusCode: 401 });
}

// ---------- the Trims Store ----------
/**
 * The Trims Store does not use the database here. On "not found" the screen works from its browser copy
 * (apps/web/components/trims/browserStore.ts), one for each mode, which is not touched by a new release or a reset.
 */
const OWN_DATA = ['/api/trims/changes', '/api/trims/loans', '/api/trims/orders'];
/**
 * What the page frame asks for while only the Trims Store is open. Answered here, because a TV with 1 to 2 GB of memory stops
 * responding when it has to start the database.
 */
function withoutServer(path: string, request: Request) {
  if (path === '/api/auth/me') {
    const user = verify((request.headers.get('authorization') ?? '').slice(7), ACCESS_SECRET);
    return user ? json(200, { user: { id: user.sub, email: user.email, name: user.name, roles: user.roles } }) : json(401, { message: 'Invalid or expired token', statusCode: 401 });
  }
  if (path === '/api/tasks/my' || path === '/api/management/search') return json(200, []);
  return json(404, { message: 'Not available on this page of the site.', statusCode: 404 });
}

const shown = new Map<string, Promise<Record<string, string>>>();
/** A board on a TV: the figures as they were published, to look at only. */
const onTv = (url: string) => { if (!shown.has(url)) { const job = (async () => {
  const key = await keptKey(); if (!key) throw new Error('locked');
  const file = await unseal(key, new Uint8Array(await (await asset(url)).arrayBuffer()));
  return new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
})(); shown.set(url, job); job.catch(() => shown.delete(url)); } return shown.get(url)!; };

// ---------- answers that are there already ----------
/** The last question of the open page; the work ahead waits until it is quiet. */
const underWay = new Map<string, Promise<Response>>();
let asked = 0, seen: Seen | null = null, aheadOn = false;
const quiet = (ms: number) => new Promise<void>((done) => { const look = () => { const left = asked + ms - Date.now(); if (left <= 0) done(); else setTimeout(look, left); }; look(); });
async function ask(request: Request, path: string, who: { sub: string; roles?: string[] }) {
  const mark = kept.mark(), response = await answer(request);
  if (response.status === 200) await kept.keep(who, path, response.clone(), mark);
  return response;
}
/**
 * The place and the key of the screens (apps/web/lib/screens.ts): made from the factory's data, so nothing about them is in the public files.
 * Every device that opens the data gets the same; new TV files give a new one, and the screens then report again by themselves.
 */
let screenSecret: Promise<string> | null = null;
async function screens(request: Request) {
  const who = verify((request.headers.get('authorization') ?? '').slice(7), ACCESS_SECRET), key = await keptKey(), url = DEMO.tv?.['/modules/finished-fabric/entry'];
  if (!who || who.roles?.includes('BUYER') || !DEMO.lock || !key || !url) return json(404, { message: 'Screens of other computers are not available here', statusCode: 404 });
  screenSecret ??= asset(url).then((r) => r.arrayBuffer()).then((b) => unseal(key, new Uint8Array(b))).then((b) => crypto.subtle.digest('SHA-256', b)).then((b) => btoa(String.fromCharCode(...new Uint8Array(b))));
  try { return json(200, { url: DEMO.screens, secret: await screenSecret }); } catch { screenSecret = null; return json(503, { message: 'The screens could not be reached', statusCode: 503 }); }
}
// ---------- entries from NFL Live ----------
let feedLink: Promise<Feed> | null = null;
/** Null for a buyer, without a sign-in, and with the made-up data. */
async function feed(request: Request): Promise<Feed | null> {
  const who = verify((request.headers.get('authorization') ?? '').slice(7), ACCESS_SECRET), key = await keptKey(); if (!who || who.roles?.includes('BUYER') || !DEMO.lock || !DEMO.live || !key) return null;
  feedLink ??= asset(DEMO.live).then((r) => r.arrayBuffer()).then((b) => unseal(key, new Uint8Array(b))).then((b) => feedOf(DEMO.screens, b)); feedLink.catch(() => { feedLink = null; }); return feedLink;
}
const DAY = 86400e3, dhaka = (days = 0) => new Date(Date.now() + 6 * 3600e3 + days * DAY).toISOString().slice(0, 10);
/** Tells the open pages that figures changed (apps/web/lib/fresh.ts). */
const tellPages = () => { const c = new BroadcastChannel('nfl-erp-saved'); c.postMessage(1); c.close(); };
let taking: Promise<number> | null = null;
/** Brings what is new into the database of this browser, or beside the board of a TV. Gives how many lines and days changed. */
const take = (f: Feed, tv: boolean) => (taking ??= (tv ? tvTurn(() => takeOnTv(f)) : takeIn(f)).then((n) => { if (n) tellPages(); return n; }).finally(() => { taking = null; }));
async function takeIn(f: Feed) {
  const s = await running(); await fillUp(s); const before = await s.liveMark(); let mark = before || Date.now() - 62 * DAY, n = 0; // a new browser takes the last two months
  for (let more = true; more;) { const next = await since(f, mark); n += await s.live(next.rows, next.mark); ({ mark, more } = next); }
  if (n || !before) { await kept.forget(); await s.save(); } return n;
}
/** A TV keeps the records of the days it shows, and knows of each line since when it is entered in NFL Live. */
type OnTv = Pick<Live, 'since' | 'jobs'> & { mark: number; have: string[] };
/** One after the other: the two answers of a board and new entries work on the same records. */
let tvLast: Promise<unknown> = Promise.resolve();
const tvTurn = <T,>(run: () => Promise<T>): Promise<T> => { const job = tvLast.then(run); tvLast = job.catch(() => undefined); return job; };
const dayKey = (day: string) => `live:${day}`, unitOf = (name: string) => name.match(/^(?:production_entries~PROD_|quality_entries~QA_|daily_setups~)(.+?)_20\d\d-\d\d-\d\d/)?.[1];
const noteJobs = (on: OnTv, rows: Sent[]) => rows.forEach((r) => { if (r.collection === JOBS) on.jobs[r.data.jobText] = r.data.styleId; });
async function takeOnTv(f: Feed): Promise<number> {
  const old = await read<OnTv | undefined>('live'), on: OnTv = old ?? { mark: 0, since: {}, jobs: {}, have: [] }, first = (unit: string | undefined, day: string) => { if (unit && !(on.since[unit] <= day)) on.since[unit] = day; }; let n = 0;
  if (!old) {
    on.mark = Number(await get(f, 'm.json')) || 0; noteJobs(on, await ofDay(f, JOBS_DAY));
    for (let i = 0; i < 7; i++) for (const name of Object.keys((await get(f, `t/${dhaka(-i)}.json?shallow=true`)) || {})) first(unitOf(name), dhaka(-i)); // shortcut: a line without an entry for a week counts as not entered on a new TV; keep the first days in the database if that is ever seen
    n = Object.keys(on.since).length;
  } else for (let more = true; more;) {
    const next = await since(f, on.mark), byDay = new Map<string, Sent[]>(); ({ more } = next); on.mark = next.mark; noteJobs(on, next.rows);
    for (const r of next.rows) if (r.collection !== JOBS) { byDay.set(r.day, [...(byDay.get(r.day) || []), r]); if (r.data.lineId && !r.data.isDeleted && r.collection !== 'factory_alerts') first(String(r.data.lineId), r.day); }
    for (const [day, rows] of byDay) if (on.have.includes(day)) {
      const there = (await read<Record<string, Sent> | undefined>(dayKey(day))) ?? {}; for (const r of rows) { const k = `${r.collection}/${r.id}`, same = JSON.stringify(there[k]) === JSON.stringify(r); if (!same) { there[k] = r; n++; } } await write(dayKey(day), there);
    } else if (day >= dhaka(-31)) n += rows.length;
  }
  for (const day of on.have.filter((d) => d < dhaka(-31))) await erase(dayKey(day)); on.have = on.have.filter((d) => d >= dhaka(-31));
  await write('live', on); return n;
}
const BOARD = '/api/production/sewing/board', IE = '/api/ie-floor';
/** The published answer with the entries of the same days counted from today: "today" of the board is the real one. */
async function liveOnTv(f: Feed, known: Record<string, string>, asked: string): Promise<string> {
  const path = asked.split('?')[0], on = await read<OnTv | undefined>('live'); if ((path !== BOARD && path !== IE) || !on || !Object.keys(on.since).length) return known[asked];
  const range = asked.slice(path.length), board = JSON.parse(known[BOARD + range]), ahead = Math.round((Date.parse(dhaka()) - Date.parse(board.today)) / DAY), start = Object.values(on.since).sort()[0], days: Live['days'] = [];
  for (let t = Date.parse(board.from); t <= Date.parse(board.to); t += DAY) {
    const shown = new Date(t).toISOString().slice(0, 10), real = new Date(t + ahead * DAY).toISOString().slice(0, 10); let records: Record<string, Sent> = {};
    if (real >= start && real >= dhaka(-31)) {
      if (on.have.includes(real)) records = (await read<Record<string, Sent> | undefined>(dayKey(real))) ?? {};
      else { records = Object.fromEntries((await ofDay(f, real)).map((r) => [`${r.collection}/${r.id}`, r])); await write(dayKey(real), records); on.have.push(real); await write('live', on); }
    }
    days.push({ shown, real, records: Object.values(records) });
  }
  return JSON.stringify(withLive(board, JSON.parse(known[IE + range]), { since: on.since, jobs: on.jobs, today: dhaka(), days })[path === IE ? 'ie' : 'board']);
}
async function liveLink(request: Request, page: string) {
  const f = await feed(request).catch(() => null); if (!f) return json(404, { message: 'NFL Live sends no entries here', statusCode: 404 });
  if (request.url.endsWith('/link')) return json(200, f);
  if (!server && /^\/(modules\/trims|nfl-live|login)/.test(page)) return json(200, { changed: 0 }); // these pages do not need the database
  try { return json(200, { changed: await take(f, !server && (isTv(request) || (!!request.headers.get('x-demo-tv') && !!DEMO.tv?.[page] && !(await isOff())))) }); }
  catch (e) { console.warn('[demo] the entries of NFL Live could not be read', e); return json(503, { message: 'NFL Live could not be read. Check the network and try again.', statusCode: 503 }); }
}

/** Asks for the pages this person will open next, one by one, and only while nothing else is asked. */
async function askAhead(who: { sub: string; roles?: string[] }, authorization: string) {
  if (aheadOn) return; aheadOn = true;
  try {
    for (const path of ahead(seen ?? {}, who.sub)) {
      await quiet(1500);
      if (!verify(authorization.slice(7), ACCESS_SECRET)) return;
      const have = await kept.find(who, path);
      if (!have || have.old) await ask(new Request(new URL(path, self.location.origin), { headers: { authorization } }), path, who).catch(() => undefined);
    }
  } finally { aheadOn = false; }
}
/** A question that was answered before is answered at once, also while the database is still starting. */
async function known(event: any, request: Request): Promise<Response> {
  const url = new URL(request.url), path = url.pathname + url.search, authorization = request.headers.get('authorization') ?? '';
  const who = request.method === 'GET' && !request.headers.get('x-demo-tv') && kept.canKeep(url.pathname) ? verify(authorization.slice(7), ACCESS_SECRET) : null;
  if (url.pathname === '/api/demo-mode') return demoMode(request);
  if (url.pathname === '/api/screens/key') return screens(request);
  if (/^\/api\/nfl-live\/(link|new)$/.test(url.pathname)) return liveLink(request, pageOf(request));
  if (request.method === 'GET' && path !== '/api/tasks/count') asked = Date.now();
  if (!who || (await locked())) return answer(request);
  await tidy();
  seen ??= (await store<Seen | undefined>('readonly', (s) => s.get('seen')).catch(() => undefined)) ?? {};
  if (!/^\/api\/auth\//.test(path)) { const next = remember(seen, who.sub, path); if (next[who.sub][0] !== seen[who.sub]?.[0]) { seen = next; event.waitUntil(store('readwrite', (s) => s.put(next, 'seen')).catch(() => undefined)); } }
  const have = await kept.find(who, path).catch(() => undefined);
  if (have) { event.waitUntil(quiet(1500).then(() => running()).then(() => askAhead(who, authorization)).catch(() => undefined)); return have.response; }
  // The same question twice at once, as from the frames of two pages, is one question
  const key = `${kept.mark()} ${authorization} ${path}`, under = underWay.get(key); if (under) return (await under).clone();
  const mark = kept.mark(), job = (path === '/api/tasks/count' ? quiet(500) : Promise.resolve()).then(() => answer(request)); // the number on the bell comes after the page itself
  underWay.set(key, job);
  const response = (await job.finally(() => underWay.delete(key))).clone();
  if (server && response.status === 200) { const copy = response.clone(); event.waitUntil(kept.keep(who, path, copy, mark).then(() => askAhead(who, authorization)).catch(() => undefined)); }
  return response;
}

const pageOf = (request: Request) => (request.headers.get('x-demo-page') ?? '').replace(/(.)\/$/, '$1');
/** A TV must not start the database: the browser ends the service worker for its memory, and every page then says "Failed to fetch". An old PC may try. */
const isTv = (request: Request) => !!request.headers.get('x-demo-tv') && !/Windows|Macintosh|CrOS/.test(self.navigator.userAgent);
const ON_PC = 'This TV cannot open this page. Open it on a PC.';

async function answer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (OWN_DATA.includes(path)) return json(404, { message: 'The Trims Store of this site keeps its data in this browser.', statusCode: 404 });
  if (/^\/api\/auth\/(login|refresh|logout)$/.test(path)) return signIn(path, request);
  // NFL Live brings its own data, so its page needs no database either
  const page = pageOf(request), tv = !!request.headers.get('x-demo-tv');
  if (!server && (/^\/(modules\/trims|nfl-live)/.test(page) || (tv && page === '/login'))) return withoutServer(path, request); // a TV goes on to the board of its store
  if (await locked()) return json(423, { message: 'Locked', statusCode: 423 }); // page.js goes to the sign-in
  if (!server && tv && DEMO.tv?.[page] && !(await isOff())) {
    if (path === '/api/management/ping') return json(200, { ok: true });
    if (/^\/api\/(auth|tasks|settings)\//.test(path)) return withoutServer(path, request);
    try { const known = await onTv(DEMO.tv[page]), asked = path + new URL(request.url).search; const f = asked in known ? await feed(request).catch(() => null) : null, text = f ? await tvTurn(() => liveOnTv(f, known, asked)).catch((e) => { console.warn('[demo] the board shows the published figures only', e); return known[asked]; }) : known[asked]; return asked in known ? new Response(typeof text === 'string' ? text : JSON.stringify(text), { headers: { ...JSON_TYPE, 'cache-control': 'no-store' } }) : withoutServer(path, request); }
    catch (e) { console.error('[demo] the board could not be read', e); return json(503, { message: 'The figures could not be loaded. Check the network and press Retry.' }); }
  }
  if (!server && isTv(request)) return json(503, { message: ON_PC });
  let s: Awaited<ReturnType<typeof start>>;
  try { s = await running(); await fillUp(s); } catch (e) {
    console.error('[demo] could not start', e);
    return json(503, { message: 'The demo could not start in this browser. Reload the page, or try Chrome.' });
  }
  if (path === '/api/nfl-live/read' && request.method === 'POST') { // "Read now"
    const f = await feed(request); if (f) try { await take(f, false); request = new Request(new URL('/api/nfl-live', request.url), { headers: { authorization: request.headers.get('authorization') ?? '' } }); } catch (e) { console.warn('[demo]', e); return json(503, { message: 'NFL Live could not be read. Check the network and try again.', statusCode: 503 }); }
  }
  const chosen = path === '/api/nfl-live/jobs' ? await request.clone().json().catch(() => null) : null;
  const save = request.method !== 'GET';
  if (save) await kept.forget();
  const response = await s.handle(request);
  // Asking for tasks makes them up to date, and the dashboard lists the waiting ones
  if (path.startsWith('/api/tasks/')) await kept.drop('/api/management/overview');
  // Real orders are here now: their cartons are made up at once, not only tomorrow
  if (save && response.ok && path === '/api/production/cartons/schedule' && !(await isOff())) try { await self.__demoServer.warehouse(s.db); } catch (e) { console.warn('[demo] the cartons could not be filled', e); }
  if (save) { await kept.forget(); await s.save(); }
  // The job chosen here for a job number of NFL Live is the job on every computer
  if (chosen && response.ok) try {
    const f = await feed(request), j = (await s.db.query(`select s."styleNo", o."jobNo" from "Style" s join "Order" o on o.id = s."orderId" where s.id = $1`, [chosen.styleId])).rows[0] as { styleNo: string; jobNo: string }, id = (await sha(chosen.jobText)).slice(0, 32);
    if (f) await send(f, { collection: JOBS, id, data: { jobText: chosen.jobText, styleId: chosen.styleId, ...j } }, JOBS_DAY, `${JOBS}~${id}`);
  } catch (e) { console.warn('[demo] the chosen job stays on this computer', e); }
  if (request.method !== 'GET' && path.startsWith('/api/accounts')) await saveAccounts(s.db);
  if (request.method !== 'GET' && response.ok && /^\/api\/(settings|masters|merch\/sample-room\/(targets|hours|production|kpi|lines|cutting|months))\b/.test(path)) { const set = await readSettings(s.db); await write('settings', set); }
  return response;
}

// ---------- from page to page ----------
const steps = new Set(DEMO.steps.files);
/**
 * A click on a link asks the Next.js server for the next page only. Firebase answers with a whole web page instead, and then
 * the browser loads the full ERP again on every click. These are the answers of the Next.js server, from the files of the build.
 * "Not found" (an address that is no page of its own, such as /jobs/123) makes the browser open the address the usual way.
 */
async function step(pathname: string, request: Request): Promise<Response> {
  const page = pathname.replace(/^\/|\/$/g, '') || 'index', part = request.headers.get('next-router-segment-prefetch');
  const file = part ? `${page}.segments${part}.segment.rsc` : `${page}.rsc`;
  if (!steps.has(file)) return new Response(null, { status: 404 });
  const res = await fetch(`${DEMO.steps.base}/${file}`);
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return new Response(null, { status: 404 });
  return new Response(res.body, { headers: { 'content-type': 'text/x-component', 'x-nextjs-prerender': '1', ...(part ? { 'x-nextjs-postponed': '2' } : { 'x-nextjs-stale-time': '300' }) } });
}

self.addEventListener('fetch', (event: any) => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && event.request.headers.get('rsc') === '1' && steps.size) { event.respondWith(step(url.pathname, event.request)); return; }
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    const response = known(event, event.request).catch((e) => { console.error('[demo]', url.pathname, e); return json(503, { message: 'The ERP could not answer in this browser. Reload the page.' }); }); event.respondWith(response);
    event.waitUntil(response.then(() => (server && filled && papersOf !== filled ? (rest = fillRest((papersOf = filled)).catch(() => undefined)) : undefined)).catch(() => undefined));
  }
});
// Space first: a database that this release cannot go on with goes as soon as it takes over
self.addEventListener('activate', (event: any) => event.waitUntil(tidy().then(() => kept.tidy()).catch(() => { tidied = null; })));
self.addEventListener('message', (event: any) => {
  if (event.data === 'DEMO_CLAIM') event.waitUntil(self.clients.claim());
  if (event.data === 'DEMO_BUILD') event.source.postMessage({ demoBuild: DEMO.build });
  if (event.data === 'DEMO_PREPARE') event.waitUntil(prepare().catch(() => undefined));
  if (event.data === 'DEMO_START') event.waitUntil(locked().then((shut) => (shut ? undefined : quiet(300).then(() => running()).then(async () => { if (await read('lost')) event.source.postMessage('DEMO_LOST'); }))).catch(() => undefined));
  if (event.data === 'DEMO_LOST_SEEN') event.waitUntil(erase('lost'));
  if (event.data === 'DEMO_RESET') event.waitUntil((async () => {
    const old = await running().catch(() => null);
    await old?.db.close();
    await clearStore(true);
    server = tidied = filled = null;
    await fillUp(await running());
    event.source.postMessage('DEMO_RESET_DONE');
  })());
});
