// Builds the demo and puts it into the Firebase bundle. Run after scripts/prepare-hosting.js:  node demo-site/build.mjs
//  1. the ERP's own API (apps/api) is compiled and packed for the browser
//  2. a database with made-up sample data is filled through that API and saved as one file
//  3. every page of the bundle gets page.js, and sw.js loads the demo server
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { bundle, here } from './bundle.mjs';
import { doors, lock, peopleDoors, sealed, unlock } from './lock.mjs';

const root = path.join(here, '..');
const site = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, '.firebase/nfl-erp/hosting');
if (!fs.existsSync(path.join(site, 'sw.js'))) throw new Error(`${site} has no site in it. Run node scripts/prepare-hosting.js first.`);
const run = (file, args, cwd) => execFileSync(process.execPath, [file, ...args], { cwd, stdio: 'inherit' });
const at = (...p) => path.join(here, ...p);

// 1. API and database client
const schema = fs.readFileSync(path.join(root, 'apps/api/prisma/schema.prisma'), 'utf8');
const generator = 'generator client {\n  provider = "prisma-client"\n  output = "../generated"\n  runtime = "workerd"\n  engineType = "client"\n}';
fs.mkdirSync(at('prisma'), { recursive: true });
fs.writeFileSync(at('prisma/schema.prisma'), schema.replace(/generator client \{[^}]*\}/, generator));
run(at('node_modules/prisma/build/index.js'), ['generate', '--schema', at('prisma/schema.prisma')], here);
run(path.join(root, 'node_modules/prisma/build/index.js'), ['generate'], path.join(root, 'apps/api')); // tsc needs the API's own client
run(path.join(root, 'node_modules/typescript/bin/tsc'), ['-p', 'tsconfig.json'], path.join(root, 'apps/api'));

// 2. sample database
const pglite = path.dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite'));
const compiler = fs.readFileSync(at('generated/internal/query_compiler_bg.wasm'));
await bundle('sample/make.ts', at('dist/sample.cjs'), { format: 'cjs', platform: 'node', external: ['@electric-sql/pglite', 'node:*'], minify: false });
globalThis.__queryCompiler = new WebAssembly.Module(compiler);
const make = createRequire(import.meta.url)(at('dist/sample.cjs')), { FACTORY_FILES, FACTORY_PASSWORD, FACTORY_DATA, FACTORY_SHIPPED_TO, FACTORY_LOGINS, FACTORY_PEOPLE, FACTORY_SCHEDULES } = process.env, locked = at('data/factory.bin'), about = at('data/factory.json');
const lockOf = () => (fs.existsSync(about) ? JSON.parse(fs.readFileSync(about, 'utf8')) : null);
// FACTORY_FILES: a folder with the factory's own reports. They become data/factory.bin, locked with FACTORY_PASSWORD, and that file goes into the repository.
if (FACTORY_FILES) {
  const real = await make.makeReal(root, FACTORY_FILES, FACTORY_SHIPPED_TO), { bytes, lock: mine } = await lock(FACTORY_PASSWORD, real.sample, lockOf()?.lock);
  fs.mkdirSync(at('data'), { recursive: true }); fs.writeFileSync(locked, bytes); fs.writeFileSync(about, JSON.stringify({ lock: mine, users: real.users }, null, 1));
}
// FACTORY_LOGINS: a file { "address": "password" }, kept outside the repository. Only these logins open the data.
if (FACTORY_LOGINS) {
  const now = lockOf(), logins = JSON.parse(fs.readFileSync(FACTORY_LOGINS, 'utf8')), missing = now.users.filter((u) => !logins[u.email]).map((u) => u.email);
  if (missing.length) throw new Error(`No password for ${missing.join(', ')}`);
  now.lock.doors = await doors(FACTORY_PASSWORD, logins, now.lock); fs.writeFileSync(about, JSON.stringify(now, null, 1));
}
// FACTORY_PEOPLE: a file { "address": "password" } for single people, such as each merchandiser of the reports. Neither goes into the repository.
if (FACTORY_PEOPLE) {
  // A value is the password, or { password, name, roles } for somebody who is not in the data yet or gets a role more: that list is locked with the key of the data.
  const now = lockOf(), people = Object.entries(JSON.parse(fs.readFileSync(FACTORY_PEOPLE, 'utf8'))).map(([email, v]) => [email.trim().toLowerCase(), v]);
  const staff = people.filter(([, v]) => typeof v === 'object').map(([email, v]) => ({ email, name: v.name, roles: v.roles }));
  now.lock.people = await peopleDoors(FACTORY_PASSWORD, Object.fromEntries(people.map(([email, v]) => [email, typeof v === 'object' ? v.password : v])), now.lock);
  if (staff.length) now.lock.staff = await sealed(FACTORY_PASSWORD, JSON.stringify(staff), now.lock); else delete now.lock.staff;
  fs.writeFileSync(about, JSON.stringify(now, null, 1));
}
// The boards on a TV get small files of their own from the same data, with the same lock. FACTORY_PASSWORD alone makes them again, as of today.
// FACTORY_SCHEDULES: a folder with the shipment schedules of the sewing floors, for the Finished Goods Warehouse.
if (FACTORY_PASSWORD) {
  const now = lockOf(), { day, files } = await make.tvAnswers(root, await unlock(FACTORY_PASSWORD, fs.readFileSync(locked), now.lock), now.users, FACTORY_SCHEDULES);
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(at('data', name), (await lock(FACTORY_PASSWORD, data, now.lock)).bytes);
  fs.writeFileSync(about, JSON.stringify({ ...now, tvDay: day }, null, 1));
}
// FACTORY_DATA=1: the site gets that locked file. Otherwise made-up data.
const real = FACTORY_FILES || FACTORY_PASSWORD || FACTORY_DATA ? { sample: fs.readFileSync(locked), ...lockOf() } : null;
const { sample, users } = real || await make.makeSample(root);

// 3. into the site. File names carry a mark of their content, so a browser never mixes two versions.
fs.mkdirSync(path.join(site, 'demo'), { recursive: true });
const put = (name, data) => {
  const [base, ext] = name.split('.');
  const file = `demo/${base}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}.${ext}`;
  fs.writeFileSync(path.join(site, file), data);
  return `/${file}`;
};
const browser = { format: 'iife', platform: 'browser' };
await bundle('pdf.ts', at('dist/pdf.js'), browser);
await bundle('heavy.ts', at('dist/server.js'), { ...browser, define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis', 'import.meta.url': '"https://demo.invalid/"' } });
// What a click on a menu entry needs of the next page. Next.js asks a server for it; here sw.ts hands out these files.
// They sit under /_next/static, which the browser keeps, in a folder of this build.
const app = path.join(root, 'apps/web/.next/server/app');
const idFile = path.join(root, 'apps/web/.next/BUILD_ID');
const steps = { base: '', files: [] };
if (!process.argv[2] && fs.existsSync(idFile)) {
  steps.base = `/_next/static/steps-${fs.readFileSync(idFile, 'utf8').trim()}`;
  steps.files = fs.readdirSync(app, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => f.endsWith('.rsc') && !f.includes('[') && !f.startsWith('_'));
  for (const f of steps.files) {
    fs.mkdirSync(path.dirname(path.join(site, steps.base, f)), { recursive: true });
    fs.copyFileSync(path.join(app, f), path.join(site, steps.base, f));
  }
}
const tvFiles = real ? Object.entries(make.TV_FILES).filter(([name]) => fs.existsSync(at('data', name))).map(([name, f]) => ({ ...f, url: put(name, fs.readFileSync(at('data', name))) })) : [];
const liveKey = at('data/live-key.bin'); // a copy of the first tv-goods.bin; it stays as it is, because NFL Live keeps what is made of it
const DEMO = {
  steps,
  build: Date.now().toString(36),
  screens: process.env.SCREENS_URL || 'https://nfl-erp-default-rtdb.asia-southeast1.firebasedatabase.app', // rules: database.rules.json
  pglite: put('pglite.wasm', fs.readFileSync(path.join(pglite, 'pglite.wasm'))),
  pgdata: put('pgdata.bin', fs.readFileSync(path.join(pglite, 'pglite.data'))),
  compiler: put('compiler.wasm', compiler),
  ...(real && fs.existsSync(liveKey) && { live: put('live-key.bin', fs.readFileSync(liveKey)) }),
  sample: put(real ? 'factory.bin' : 'sample.bin', sample),
  // Nobody can bring a locked database up to date here, so the browser does it after opening it
  ...(real && { lock: real.lock, tv: Object.fromEntries(tvFiles.flatMap((f) => f.pages.map((p) => [p, f.url]))), migrations: put('migrations.json', JSON.stringify(make.migrationsOf(root))) }),
  pdf: put('pdf.js', fs.readFileSync(at('dist/pdf.js'))),
  server: put('server.js', fs.readFileSync(at('dist/server.js'))),
  users,
};
// sw.ts stays small: it runs on every device, also on a TV that never needs the rest
await bundle('sw.ts', at('dist/worker.js'), { ...browser, inject: [], define: { DEMO: JSON.stringify(DEMO) } });
const start = put('worker.js', fs.readFileSync(at('dist/worker.js')));
const worker = path.join(site, 'sw.js');
fs.writeFileSync(worker, `importScripts('${start}');\n${fs.readFileSync(worker, 'utf8')}`);

const script = `<script src="${put('page.js', fs.readFileSync(at('page.js'), 'utf8').replace('__BUILD__', DEMO.build).replace('__REAL__', real ? 'real' : '').replace('__BOARDS__', JSON.stringify(make.BOARDS)).replaceAll('__TV_DAYS__', JSON.stringify(Object.fromEntries(tvFiles.flatMap((f) => f.pages.map((p) => [p, f.dated ? real.tvDay : '']))))))}"></script>`;
let pages = 0;
(function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) walk(file);
    else if (item.name.endsWith('.html')) {
      const html = fs.readFileSync(file, 'utf8');
      const with_ = html.replace(/<head[^>]*>/, (head) => head + script);
      if (with_ === html) console.warn(`[demo] no <head> in ${path.relative(site, file)}`);
      else { fs.writeFileSync(file, with_); pages += 1; }
    }
  }
})(site);
const size = fs.readdirSync(path.join(site, 'demo')).reduce((n, f) => n + fs.statSync(path.join(site, 'demo', f)).size, 0);
console.log(`[demo] ready: ${pages} pages, ${(size / 1e6).toFixed(1)} MB of demo files`);
