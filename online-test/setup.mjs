// Prepares the database of the online test site. Runs in Render's build step, from the repository root.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const api = path.resolve('apps/api');
const require = createRequire(path.join(api, 'package.json'));
const bin = (name) => { const file = require.resolve(`${name}/package.json`); const { bin: b } = JSON.parse(fs.readFileSync(file, 'utf8')); return path.join(path.dirname(file), typeof b === 'string' ? b : b[name]); };

const { DATABASE_URL, SEED_PASSWORD } = process.env;
if (!/^postgres(ql)?:\/\//.test(DATABASE_URL || '')) throw new Error('DATABASE_URL is missing: paste the connection string from Neon (it starts with postgresql://).');
if ((SEED_PASSWORD || '').length < 8) throw new Error('SEED_PASSWORD is missing or shorter than 8 characters.');
// Neon gives the address of its connection pool first; migrations need the database itself.
const env = { ...process.env, CHECKPOINT_DISABLE: '1', DATABASE_URL: DATABASE_URL.trim().replace(/-pooler\./, '.') };

function step(title, args, extra = {}) {
  console.log(`--- ${title}`);
  if (spawnSync(process.execPath, args, { cwd: api, stdio: 'inherit', env: { ...env, ...extra } }).status !== 0) throw new Error(`${title} failed`);
}
step('Updating the database', [bin('prisma'), 'migrate', 'deploy']);

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
// The store lines are the last of the big files: when they are there, the first load was finished.
const loaded = (await prisma.storeLine.count()) > 0;
await prisma.$disconnect();
const seed = (name, extra) => step(name, [bin('tsx'), `prisma/${name}.ts`], extra);
seed('seed', loaded ? { SEED_ACCOUNTS_ONLY: '1' } : {});
if (!loaded) {
  for (const name of ['reference-values-seed', 'master-cleanup', 'gantt-sept-nov-seed', 'dyeing-report-seed', 'reuse-stock-seed', 'sample-schedule-seed', 'stores-seed']) {
    if (fs.existsSync(path.join(api, 'prisma', `${name}.ts`))) seed(name);
  }
}
console.log('The database of the test site is ready');
