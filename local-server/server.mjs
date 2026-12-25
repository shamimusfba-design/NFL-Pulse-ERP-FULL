// NFL Pulse ERP local server: one program that runs PostgreSQL, the API and the web app on one computer.
//
//   node server.mjs build <source folder>   compile a copy of the code (used by the installer)
//   node server.mjs run                     start everything and keep it running
//   node server.mjs stop | backup | restore <dump file> | reset-admin [email] | status
//
// Only Node built-ins are used here, so this file can run before anything is installed.
// Folders under NFL_ERP_HOME (C:\NFL-ERP on the factory PC):
//   versions/<id>  compiled code        current.txt  the version in use
//   data/          database, uploaded files, settings (never touched by an update)
//   backups/       daily copies         logs/        what happened
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WIN = process.platform === 'win32';
const EXE = WIN ? '.exe' : '';
const HOME = process.env.NFL_ERP_HOME || path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HOME, 'data');
const LOGS = path.join(HOME, 'logs');
const BACKUPS = path.join(HOME, 'backups');
const DB_DIR = path.join(DATA, 'db');
const PG_BIN = process.env.NFL_PG_BIN || path.join(HOME, 'runtime', 'pgsql', 'bin');
const FIRST_LOGIN = path.join(HOME, 'FIRST-LOGIN.txt');
const STATUS = path.join(DATA, 'status.json');
const REQUEST = path.join(DATA, 'request.json');
const RESPONSE = path.join(DATA, 'response.json');
const DB_NAME = 'nfl_pulse';
const HOUR = 3600e3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const writeJson = (file, value) => {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${file}.tmp`, file);
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// ---------- logs ----------
function logTo(name, text) {
  const file = path.join(LOGS, `${name}.log`);
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 10 * 1024 * 1024) fs.renameSync(file, path.join(LOGS, `${name}.old.log`));
    fs.appendFileSync(file, text);
  } catch { /* a full disk or a locked log must not stop the ERP */ }
}
function log(message) {
  const line = `${new Date().toLocaleString('sv-SE')}  ${message}\n`;
  process.stdout.write(line);
  logTo('server', line);
}

// ---------- settings ----------
function loadConfig() {
  const file = path.join(DATA, 'config.json');
  const saved = readJson(file);
  if (!saved && fs.existsSync(file)) throw new Error(`${file} cannot be read. Put back a good copy; do not delete it.`);
  if (!saved && fs.existsSync(path.join(DB_DIR, 'PG_VERSION'))) throw new Error(`${file} is missing but the database exists. Put the file back.`);
  const secret = () => randomBytes(32).toString('hex');
  const config = {
    webPort: 3000, apiPort: 4000, dbPort: 5433,
    // Folders that get a second copy of every backup, such as another disk.
    extraBackupFolders: [], keepBackups: 30,
    dbPassword: secret(), jwtAccessSecret: secret(), jwtRefreshSecret: secret(),
    ...saved,
  };
  if (JSON.stringify(config) !== JSON.stringify(saved)) writeJson(file, config);
  return config;
}

// ---------- running other programs ----------
let runCount = 0;
/** Runs a program to the end. Its output goes through a file, because a pipe can be held open by a program it started. */
function run(command, args, { env, cwd, name = 'server', quiet = false } = {}) {
  const outFile = path.join(LOGS, `.${name}-${process.pid}-${++runCount}.out`);
  const fd = fs.openSync(outFile, 'w');
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd], windowsHide: true });
  fs.closeSync(fd);
  const output = fs.readFileSync(outFile, 'utf8');
  fs.rmSync(outFile, { force: true });
  if (!quiet && output.trim()) logTo(name, output.endsWith('\n') ? output : `${output}\n`);
  if (result.error) throw result.error;
  return { ok: result.status === 0, output };
}
function must(what, result) {
  if (!result.ok) throw new Error(`${what} failed:\n${result.output.trim().split('\n').slice(-15).join('\n')}`);
  return result.output;
}

// ---------- version in use ----------
function currentApp() {
  const id = fs.readFileSync(path.join(HOME, 'current.txt'), 'utf8').trim();
  if (!/^[\w.-]+$/.test(id)) throw new Error('current.txt is damaged');
  return { id, dir: path.join(HOME, 'versions', id) };
}
const nodeEnv = { CHECKPOINT_DISABLE: '1', NEXT_TELEMETRY_DISABLED: '1' };

// ---------- PostgreSQL ----------
const pg = (tool) => path.join(PG_BIN, tool + EXE);
const pgEnv = (c) => ({ PGPASSWORD: c.dbPassword, PGCLIENTENCODING: 'UTF8' });
const pgConn = (c) => ['-h', '127.0.0.1', '-p', String(c.dbPort), '-U', 'nfl'];
const dbUrl = (c) => `postgresql://nfl:${c.dbPassword}@127.0.0.1:${c.dbPort}/${DB_NAME}`;
const sql = (c, statement, db = 'postgres') =>
  must('Database command', run(pg('psql'), [...pgConn(c), '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', statement], { env: pgEnv(c), quiet: true })).trim();
const hasTable = (c, table) => sql(c, `select to_regclass('public."${table}"') is not null`, DB_NAME) === 't';
const databaseExists = (c, name) => sql(c, `select count(*) from pg_database where datname='${name}'`) === '1';

function startDatabase(c) {
  if (!fs.existsSync(path.join(DB_DIR, 'PG_VERSION'))) {
    log('Creating the database');
    const pw = path.join(DATA, '.pw');
    fs.writeFileSync(pw, c.dbPassword, { mode: 0o600 });
    try {
      must('initdb', run(pg('initdb'), ['-D', DB_DIR, '-U', 'nfl', '-A', 'scram-sha-256', `--pwfile=${pw}`, '-E', 'UTF8', '--locale=C'], { name: 'database' }));
    } finally { fs.rmSync(pw, { force: true }); }
  }
  // Rewritten at every start, so a changed port in config.json takes effect. Only this computer can reach the database.
  fs.writeFileSync(path.join(DB_DIR, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${c.dbPort}\nunix_socket_directories = ''\nmax_connections = 100\nshared_buffers = '256MB'\nlog_line_prefix = '%m '\n`);
  if (run(pg('pg_ctl'), ['status', '-D', DB_DIR], { quiet: true }).ok) return;
  // No output is captured here: on Windows the database would hold on to it for as long as it runs.
  const started = spawnSync(pg('pg_ctl'), ['start', '-w', '-t', '120', '-D', DB_DIR, '-l', path.join(LOGS, 'database.log')], { stdio: 'ignore', windowsHide: true });
  if (started.status !== 0) throw new Error(`The database did not start. See ${path.join(LOGS, 'database.log')}`);
}
const stopDatabase = () => run(pg('pg_ctl'), ['stop', '-w', '-m', 'fast', '-D', DB_DIR], { quiet: true });

// ---------- getting the database ready for this version ----------
function npmBin(app, name, command = name) {
  const require = createRequire(path.join(app.dir, 'apps', 'api', 'package.json'));
  const file = require.resolve(`${name}/package.json`);
  const { bin } = readJson(file);
  return path.join(path.dirname(file), typeof bin === 'string' ? bin : bin[command]);
}
const inApi = (app, c, args, env = {}) =>
  run(process.execPath, args, { cwd: path.join(app.dir, 'apps', 'api'), name: 'update', env: { ...nodeEnv, DATABASE_URL: dbUrl(c), ...env } });

function migrate(app, c) {
  must('Updating the database', inApi(app, c, [npmBin(app, 'prisma'), 'migrate', 'deploy']));
}

function prepareDatabase(app, c) {
  if (!databaseExists(c, DB_NAME)) sql(c, `create database ${DB_NAME}`);
  const prepared = path.join(DATA, 'prepared-version.txt');
  if (fs.existsSync(prepared) && fs.readFileSync(prepared, 'utf8') === app.id) return;
  if (hasTable(c, 'User')) backup(c, 'before-update');
  log('Updating the database for this version');
  migrate(app, c);
  firstData(app, c);
  fs.writeFileSync(prepared, app.id);
}

/** Each file of first data is loaded once per server, so a file that comes with a later version is loaded by that update. */
const FIRST_DATA = ['reference-values-seed', 'master-cleanup', 'gantt-sept-nov-seed', 'dyeing-report-seed', 'reuse-stock-seed', 'stores-seed', 'sample-schedule-seed'];

function firstData(app, c) {
  const file = path.join(DATA, 'first-data.json');
  const done = readJson(file) || [];
  const seed = (step, env = {}) => {
    log(`Loading first data: ${step}`);
    must(`Loading ${step}`, inApi(app, c, [npmBin(app, 'tsx'), `prisma/${step}.ts`], env));
    if (!done.includes(step)) { done.push(step); writeJson(file, done); }
  };
  if (!fs.existsSync(FIRST_LOGIN)) fs.writeFileSync(FIRST_LOGIN, 'NFL ERP - first passwords. Keep this file private.\r\n\r\n', { mode: 0o600 });
  // Runs at every update for the logins of new departments. After the first time it leaves accounts and master data as they are.
  seed('seed', { SEED_PASSWORDS_FILE: FIRST_LOGIN, ...(done.includes('seed') ? { SEED_ACCOUNTS_ONLY: '1' } : {}) });
  for (const step of FIRST_DATA) {
    if (!done.includes(step) && fs.existsSync(path.join(app.dir, 'apps', 'api', 'prisma', `${step}.ts`))) seed(step);
  }
}

// ---------- backup and restore ----------
const stamp = () => new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '').slice(0, 17);
const dumpsIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^nfl-erp-.*\.dump$/.test(f)).sort() : []);

/** Uploaded files get a new random name each time and never change, so only files that are not there yet are copied. */
function copyNew(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name), b = path.join(to, entry.name);
    if (entry.isDirectory()) copyNew(a, b);
    else if (!fs.existsSync(b) || fs.statSync(b).size !== fs.statSync(a).size) {
      fs.copyFileSync(a, `${b}.part`);
      fs.renameSync(`${b}.part`, b);
    }
  }
}
function prune(dir, keep) {
  for (const old of dumpsIn(dir).slice(0, -keep)) {
    fs.rmSync(path.join(dir, old), { force: true });
    fs.rmSync(path.join(dir, old.replace(/\.dump$/, '.web.json')), { force: true });
  }
}

function backup(c, reason = '') {
  fs.mkdirSync(BACKUPS, { recursive: true });
  const name = `nfl-erp-${stamp()}${reason ? `-${reason}` : ''}.dump`;
  const file = path.join(BACKUPS, name);
  const part = path.join(BACKUPS, 'unfinished.part');
  must('Backup', run(pg('pg_dump'), [...pgConn(c), '-d', DB_NAME, '-Fc', '-f', part], { env: pgEnv(c), name: 'backup' }));
  // Reading the list back proves that the file is whole.
  must('Checking the backup', run(pg('pg_restore'), ['--list', part], { quiet: true }));
  fs.renameSync(part, file);
  const web = path.join(DATA, 'web', 'technical-state.json');
  if (fs.existsSync(web)) fs.copyFileSync(web, file.replace(/\.dump$/, '.web.json'));
  copyNew(path.join(DATA, 'uploads'), path.join(BACKUPS, 'uploads'));
  prune(BACKUPS, c.keepBackups);
  const problems = [];
  for (const extra of c.extraBackupFolders) {
    try {
      fs.mkdirSync(extra, { recursive: true });
      for (const f of [name, name.replace(/\.dump$/, '.web.json')]) {
        const from = path.join(BACKUPS, f);
        if (!fs.existsSync(from)) continue;
        fs.copyFileSync(from, path.join(extra, `${f}.part`));
        fs.renameSync(path.join(extra, `${f}.part`), path.join(extra, f));
      }
      copyNew(path.join(BACKUPS, 'uploads'), path.join(extra, 'uploads'));
      prune(extra, c.keepBackups);
    } catch (e) { problems.push(`second copy to ${extra} failed: ${e.message}`); }
  }
  log(`Backup saved: ${file}${problems.length ? ` (${problems.join('; ')})` : ''}`);
  return { file, problems };
}

function newestBackupAge() {
  const last = dumpsIn(BACKUPS).map((f) => fs.statSync(path.join(BACKUPS, f)).mtimeMs).sort((a, b) => b - a)[0];
  return last ? Date.now() - last : Infinity;
}

/** The backup is loaded beside the live database and swapped in at the end, so a bad file changes nothing. */
function restore(app, c, file) {
  if (!fs.existsSync(file)) throw new Error(`No such backup: ${file}`);
  sql(c, 'drop database if exists nfl_restore with (force)');
  sql(c, 'create database nfl_restore');
  must('Reading the backup', run(pg('pg_restore'), [...pgConn(c), '-d', 'nfl_restore', '--no-owner', '--exit-on-error', file], { env: pgEnv(c), name: 'backup' }));
  backup(c, 'before-restore');
  sql(c, 'drop database if exists nfl_replaced with (force)');
  sql(c, `alter database ${DB_NAME} rename to nfl_replaced`);
  sql(c, `alter database nfl_restore rename to ${DB_NAME}`);
  copyNew(path.join(path.dirname(file), 'uploads'), path.join(DATA, 'uploads'));
  const web = file.replace(/\.dump$/, '.web.json');
  if (fs.existsSync(web)) { fs.mkdirSync(path.join(DATA, 'web'), { recursive: true }); fs.copyFileSync(web, path.join(DATA, 'web', 'technical-state.json')); }
  migrate(app, c);
  sql(c, 'drop database if exists nfl_replaced with (force)');
}

function resetPassword(app, c, email) {
  if (!/^[\w.+-]+@[\w.-]+$/.test(email)) throw new Error('That is not an email address');
  const set = 'abcdefghjkmnpqrstuvwxyz';
  const password = `N${Array.from({ length: 5 }, () => set[randomInt(set.length)]).join('')}-${randomInt(10000, 100000)}`;
  const bcrypt = createRequire(path.join(app.dir, 'apps', 'api', 'package.json'))('bcryptjs');
  const changed = sql(c, `with u as (update "User" set "passwordHash"='${bcrypt.hashSync(password, 12)}', active=true where email='${email.toLowerCase()}' returning 1) select count(*) from u`, DB_NAME);
  if (changed !== '1') throw new Error(`No account with the email ${email}`);
  return { email, password };
}

// ---------- the API and the web app ----------
const children = new Map();
let stopping = false;

function keepRunning(name, args, cwd, env) {
  const start = () => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...nodeEnv, NODE_ENV: 'production', ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    children.set(name, child);
    child.stdout.on('data', (d) => logTo(name, d));
    child.stderr.on('data', (d) => logTo(name, d));
    child.on('error', (e) => log(`${name} could not start: ${e.message}`));
    child.on('exit', (code) => {
      if (children.get(name) !== child) return; // stopped on purpose
      log(`${name} stopped (${code}); starting it again`);
      setTimeout(() => { if (children.get(name) === child) start(); }, 3000);
    });
  };
  start();
}
async function stopChildren() {
  const running = [...children.values()].filter((c) => c.exitCode === null && c.signalCode === null);
  children.clear();
  await Promise.all(running.map((c) => new Promise((done) => {
    c.once('exit', done);
    c.kill();
    setTimeout(() => c.kill('SIGKILL'), 5000).unref();
  })));
}
const answers = (url) => new Promise((done) => {
  const req = http.get(url, { timeout: 5000 }, (res) => { res.resume(); done(res.statusCode < 400); });
  req.on('error', () => done(false));
  req.on('timeout', () => { req.destroy(); done(false); });
});
async function waitFor(name, url) {
  for (let i = 0; i < 90; i++) {
    if (await answers(url)) return;
    if (stopping) return;
    await sleep(1000);
  }
  throw new Error(`${name} did not start. See ${path.join(LOGS, `${name}.log`)}`);
}

async function startApps(app, c) {
  const liveKey = path.join(DATA, 'nfl-live-key.json');
  // The API keeps uploaded files in <working folder>/uploads, so it works inside the data folder.
  keepRunning('api', [path.join(app.dir, 'apps', 'api', 'dist', 'src', 'main.js')], DATA, {
    DATABASE_URL: dbUrl(c), API_HOST: '127.0.0.1', API_PORT: String(c.apiPort), API_PUBLIC_URL: '',
    JWT_ACCESS_SECRET: c.jwtAccessSecret, JWT_REFRESH_SECRET: c.jwtRefreshSecret,
    // Read-only key of NFL Live: with this file the floor's entries come into the ERP by themselves.
    ...(fs.existsSync(liveKey) ? { NFL_LIVE_KEY_FILE: liveKey, ...(c.nflLiveFrom ? { NFL_LIVE_FROM: c.nflLiveFrom } : {}) } : {}),
  });
  await waitFor('api', `http://127.0.0.1:${c.apiPort}/api/health`);
  const web = path.join(app.dir, 'apps', 'web', '.next', 'standalone', 'apps', 'web');
  keepRunning('web', [path.join(web, 'server.js')], web, {
    PORT: String(c.webPort), HOSTNAME: '0.0.0.0', NEST_API_URL: `http://127.0.0.1:${c.apiPort}`,
    TECHNICAL_STATE_FILE: path.join(DATA, 'web', 'technical-state.json'),
  });
  await waitFor('web', `http://127.0.0.1:${c.webPort}/login`);
}

// The addresses to type on other PCs. vEthernet is a virtual network inside this PC (Docker, WSL).
const addresses = (c) => [os.hostname(), ...Object.entries(os.networkInterfaces()).filter(([name]) => !name.startsWith('vEthernet')).flatMap(([, list]) => list).filter((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.')).map((n) => n.address)].map((h) => `http://${h}:${c.webPort}`);

// ---------- run ----------
async function runServer() {
  for (const dir of [DATA, LOGS, BACKUPS]) fs.mkdirSync(dir, { recursive: true });
  const before = readJson(STATUS);
  if (before?.pid && before.pid !== process.pid && before.state !== 'stopped' && alive(before.pid) && Date.now() - before.at < 60e3) throw new Error('The ERP is already running');
  for (const f of [REQUEST, RESPONSE]) fs.rmSync(f, { force: true });
  let state = 'starting', detail = '', lastBackup = null, version = null;
  const report = () => writeJson(STATUS, { state, detail, version, pid: process.pid, at: Date.now(), addresses: config ? addresses(config) : [], lastBackup });
  let config = null;
  const set = (s, d = '') => { state = s; detail = d; try { report(); } catch (e) { log(`Status not written: ${e.message}`); } };
  const beat = setInterval(() => set(state, detail), 15e3);
  const shutdown = async () => {
    stopping = true;
    await stopChildren();
    stopDatabase();
    clearInterval(beat);
    set('stopped');
    log('Stopped');
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => shutdown().then(() => process.exit(0)));

  try {
    config = loadConfig();
    const app = currentApp();
    version = app.id;
    set('starting');
    log(`Starting version ${app.id}`);
    startDatabase(config);
    prepareDatabase(app, config);
    await startApps(app, config);
    set('ready');
    log(`Ready: ${addresses(config).join('  ')}`);

    let nextBackupTry = 0, nextDbCheck = 0;
    const doBackup = (reason) => { const b = backup(config, reason); lastBackup = { at: new Date().toISOString(), ...b }; return b; };
    while (!stopping) {
      await sleep(1000);
      const request = fs.existsSync(REQUEST) ? readJson(REQUEST) : null;
      if (request) {
        fs.rmSync(REQUEST, { force: true });
        let reply;
        try {
          if (request.action === 'stop') { await shutdown(); reply = { ok: true }; }
          else if (request.action === 'backup') reply = { ok: true, ...doBackup('') };
          else if (request.action === 'reset-admin') reply = { ok: true, ...resetPassword(app, config, request.email) };
          else if (request.action === 'restore') {
            set('restoring');
            await stopChildren();
            try { restore(app, config, request.file); reply = { ok: true, file: request.file }; }
            finally {
              // Whatever happened, a database with the live name must exist before the ERP starts again.
              if (!databaseExists(config, DB_NAME) && databaseExists(config, 'nfl_replaced')) sql(config, `alter database nfl_replaced rename to ${DB_NAME}`);
              await startApps(app, config);
              set('ready');
            }
            log(`Restored from ${request.file}`);
          } else reply = { ok: false, error: 'Unknown request' };
        } catch (e) { log(`${request.action} failed: ${e.message}`); reply = { ok: false, error: e.message }; }
        writeJson(RESPONSE, { id: request.id, ...reply });
        continue;
      }
      if (Date.now() > nextDbCheck) {
        nextDbCheck = Date.now() + 30e3;
        if (!run(pg('pg_ctl'), ['status', '-D', DB_DIR], { quiet: true }).ok) { log('The database stopped; starting it again'); try { startDatabase(config); } catch (e) { log(e.message); } }
      }
      // Once a day. A PC that was off at night makes up for it when it is on again.
      if (Date.now() > nextBackupTry && newestBackupAge() > 24 * HOUR) {
        nextBackupTry = Date.now() + HOUR;
        try { doBackup(''); } catch (e) { log(`Backup failed: ${e.message}`); lastBackup = { at: new Date().toISOString(), error: e.message }; }
      }
    }
  } catch (e) {
    log(`FAILED: ${e.message}`);
    stopping = true;
    await stopChildren();
    try { stopDatabase(); } catch { /* it may never have started */ }
    clearInterval(beat);
    set('failed', e.message);
    process.exitCode = 1;
  }
}

// ---------- build ----------
/** Installs and compiles the code in place. The folder is never moved afterwards: npm links on Windows hold full paths. */
function buildApp(source) {
  const dir = path.resolve(source);
  const api = path.join(dir, 'apps', 'api'), web = path.join(dir, 'apps', 'web');
  const step = (title, args, cwd, env = {}) => {
    console.log(`\n--- ${title}`);
    const r = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, ...nodeEnv, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, ...env } });
    if (r.status !== 0) throw new Error(`${title} failed`);
  };
  const nodeDir = path.dirname(process.execPath);
  const npm = [path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((f) => fs.existsSync(f));
  if (!npm) throw new Error('npm was not found beside Node.js');
  step('Downloading the parts (npm ci)', [npm, 'ci', '--no-audit', '--no-fund', '--loglevel=error'], dir);
  const app = { dir };
  step('Preparing the database client', [npmBin(app, 'prisma'), 'generate'], api);
  step('Compiling the API', [npmBin(app, '@nestjs/cli', 'nest'), 'build'], api);
  step('Compiling the screens', [npm, 'run', 'build'], web);
  const standalone = path.join(web, '.next', 'standalone', 'apps', 'web');
  // Next.js leaves these two folders out of the standalone server on purpose.
  fs.cpSync(path.join(web, 'public'), path.join(standalone, 'public'), { recursive: true });
  fs.cpSync(path.join(web, '.next', 'static'), path.join(standalone, '.next', 'static'), { recursive: true });
  for (const f of [path.join(api, 'dist', 'src', 'main.js'), path.join(standalone, 'server.js')]) if (!fs.existsSync(f)) throw new Error(`Missing after the build: ${f}`);
  console.log('\nBuild finished');
}
// ---------- commands sent to the running server ----------
async function ask(action, extra = {}, minutes = 30) {
  const status = readJson(STATUS);
  if (!status || ['stopped', 'failed'].includes(status.state) || !alive(status.pid)) {
    if (action === 'stop') return { ok: true };
    throw new Error('The ERP is not running. Start this computer again, or run the installer again.');
  }
  const id = randomBytes(8).toString('hex');
  fs.rmSync(RESPONSE, { force: true });
  writeJson(REQUEST, { id, action, ...extra });
  for (let i = 0; i < minutes * 120; i++) {
    await sleep(500);
    const r = readJson(RESPONSE);
    if (r?.id === id) { fs.rmSync(RESPONSE, { force: true }); if (!r.ok) throw new Error(r.error); return r; }
    if (action === 'stop' && !alive(status.pid)) return { ok: true };
  }
  throw new Error('The server did not answer in time');
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  switch (command) {
    case 'build': return buildApp(arg);
    case 'run': return runServer();
    case 'stop': await ask('stop', {}, 3); return console.log('Stopped');
    case 'backup': { const r = await ask('backup'); console.log(`Backup saved: ${r.file}`); r.problems.forEach((p) => console.log(`WARNING: ${p}`)); return; }
    case 'restore': {
      if (!arg) throw new Error('Give the backup file (.dump)');
      const r = await ask('restore', { file: path.resolve(arg) });
      return console.log(`Restored from ${r.file}`);
    }
    case 'reset-admin': { const r = await ask('reset-admin', { email: arg || 'admin@nfl.local' }); return console.log(`Email:    ${r.email}\nPassword: ${r.password}`); }
    case 'status': return console.log(JSON.stringify(readJson(STATUS) || { state: 'not installed' }, null, 2));
    default: throw new Error('Use: build | run | stop | backup | restore | reset-admin | status');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main().catch((e) => { console.error(`ERROR: ${e.message}`); process.exitCode = 1; });
}
