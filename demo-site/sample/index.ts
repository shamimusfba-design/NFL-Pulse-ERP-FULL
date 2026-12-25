// Fills a new database with made-up data and returns it as one file. Runs in Node, at build time.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { startServer } from '../server';
import type { DemoUser } from '../token';
import { type Ctx, type Job } from './common';
import { dyeingAndStores, yarnAndKnitting } from './fabric';
import { floor, linePlan, lines } from './floor';
import { hr, samples, trims, workflow } from './office';

export type Made = { sample: Buffer; users: DemoUser[] };
/** Runs the migrations that this database does not have yet, and remembers which it has. */
export async function migrate(db: any, root: string) {
  await db.exec(`create table if not exists demo_info (key text primary key, value text not null)`);
  const done = new Set<string>(JSON.parse((await db.query(`select value from demo_info where key = 'migrations'`)).rows[0]?.value || '[]'));
  const migrations = path.join(root, 'apps/api/prisma/migrations');
  for (const name of fs.readdirSync(migrations).sort()) {
    const file = path.join(migrations, name, 'migration.sql');
    if (fs.existsSync(file) && !done.has(name)) { await db.exec(fs.readFileSync(file, 'utf8')); done.add(name); }
  }
  await db.query(`insert into demo_info values ('migrations', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify([...done])]);
}

export async function makeSample(root: string): Promise<Made> {
  const { db, handle } = await startServer({});
  await migrate(db, root);
  await db.query(`insert into demo_info values ('made', $1)`, [new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)]);
  const { PrismaClient } = require('../prisma-client');
  const prisma = new PrismaClient();
  await require('../../apps/api/prisma/seed').default();
  const admin = await prisma.user.findUnique({ where: { email: 'admin@nfl.local' } });
  await require('../../apps/api/prisma/demo-data').loadDemoData(prisma, admin.id);

  const ctx: Ctx = { prisma, admin, jobs: await jobsOf(prisma), api: await signIn(handle) };
  for (const part of [linePlan, workflow, floor, lines, yarnAndKnitting, dyeingAndStores, samples, trims, hr]) {
    try { await part(ctx); } catch (e) { throw new Error(`Sample data: ${part.name} failed`, { cause: e }); }
  }
  await ctx.api('GET', '/tasks/board'); // the sections get their pending work from the entries above
  await noRealNames(db, root);
  return pack(db, prisma);
}

/** The database as one small file, and the accounts that can sign in. */
export async function pack(db: any, prisma: any): Promise<Made> {
  // Smaller download: tidy tables, no spare databases, no old log files
  for (const step of [
    'vacuum full', `update pg_database set datistemplate = false where datname <> current_database()`,
    ...(await db.query(`select datname from pg_database where datname <> current_database()`)).rows.map((r: any) => `drop database "${r.datname}"`),
    'checkpoint', 'select pg_switch_wal()', 'checkpoint',
  ]) await db.query(step);
  const [{ first, last }] = (await db.query(`select redo_wal_file first, pg_walfile_name(pg_current_wal_lsn()) last from pg_control_checkpoint()`)).rows;
  const dump = Buffer.from(await (await (db as any).dumpDataDir('none')).arrayBuffer());
  const users = (await prisma.user.findMany({ where: { active: true }, include: { roles: { include: { role: true } } } })).map((u: any) => ({ id: u.id, email: u.email, name: u.name, roles: u.roles.map((x: any) => x.role.code) }));
  return { sample: gzipSync(withoutOldLogs(dump, first, last), { level: 9 }), users };
}

/** Leaves the log files out of the tar that the database no longer needs: they were most of the download. */
function withoutOldLogs(tar: Buffer, first: string, last: string) {
  const keep: Buffer[] = [];
  for (let at = 0; at < tar.length;) {
    const name = tar.toString('latin1', at, at + 100).replace(/\0.*$/s, ''), size = parseInt(tar.toString('latin1', at + 124, at + 136), 8) || 0;
    const end = name ? at + 512 + Math.ceil(size / 512) * 512 : tar.length;
    const log = /pg_wal\/([0-9A-F]{24})$/.exec(name)?.[1];
    if (!log || (log >= first && log <= last)) keep.push(tar.subarray(at, end));
    at = end;
  }
  return Buffer.concat(keep);
}

/** Stops the build if a buyer, job or person from the factory's own files is in the sample. */
async function noRealNames(db: any, root: string) {
  const read = (file: string) => fs.readFileSync(path.join(root, 'apps/api/prisma', file), 'utf8'), real = new Set<string>();
  const add = (v: unknown) => { const t = String(v ?? '').trim(); if (t.length > 2 && !/^(NFL|NCL|All|Other|Advance)$/i.test(t)) real.add(t); };
  for (const file of ['gantt-sept-nov-2026.json', 'dyeing-report-2026-09-29.json', 'greige-store-2026-09-28.json', 'finished-store-2026.json', 'reuse-stock-2026.json', 'sample-schedule-2026-10.json']) {
    const data = JSON.parse(read(file));
    for (const r of (Array.isArray(data) ? [data] : Object.values(data)).flat() as any[]) for (const k of ['b', 'j', 'mr', 'kc', 'buyer', 'brand', 'job', 'jobNo', 'merchandiser', 'styleNo', 'style']) if (r && typeof r === 'object') add(r[k]);
  }
  for (const m of read('seed.ts').matchAll(/personName:'([^']+)'|'([^']+@northernfashions\.com)','([^']+)'/g)) m.slice(1).forEach(add);
  for (const m of /for \(const name of \[([^\]]*)\]\)/.exec(read('seed.ts'))![1].matchAll(/['"]([^,]+)['"]/g)) add(m[1]);
  const { rows: tables } = await db.query(`select tablename t from pg_tables where schemaname = 'public'`);
  for (const { t } of tables) {
    const words = new Set<string>();
    for (const { v } of (await db.query(`select to_jsonb(x) v from "${t}" x`)).rows) (function walk(x: any) { if (typeof x === 'string') words.add(x.trim()); else if (x && typeof x === 'object') Object.values(x).forEach(walk); })(v);
    const bad = [...words].filter((w) => real.has(w));
    if (bad.length) throw new Error(`Real names in the sample, table ${t}: ${bad.slice(0, 10).join(', ')}`);
  }
}

export async function signIn(handle: (r: Request) => Promise<Response>): Promise<Ctx['api']> {
  let token = '';
  const api: Ctx['api'] = async (method, url, body) => {
    const res = await handle(new Request(`http://demo/api${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) : null;
  };
  token = (await api('POST', '/auth/login', { email: 'admin@nfl.local', password: 'ChangeMe123!' })).accessToken;
  return api;
}

/** The 50 orders of demo-data.ts, in the form the other parts need. */
async function jobsOf(prisma: any): Promise<Job[]> {
  const styles = await prisma.style.findMany({ include: { breakdowns: true, purchaseOrders: true, order: { include: { buyer: true } } }, orderBy: { order: { jobNo: 'asc' } } });
  const users = new Map((await prisma.user.findMany()).map((u: any) => [u.id, u.name]));
  return styles.map((s: any): Job => {
    const meta = s.sourceMetadata, colors = new Map<string, number>();
    for (const b of s.breakdowns) colors.set(b.color, (colors.get(b.color) ?? 0) + b.qty);
    return {
      styleId: s.id, jobNo: s.order.jobNo, styleNo: s.styleNo, buyer: s.order.buyer.name, merch: String(users.get(s.order.merchandiserId) ?? 'Demo Merchandiser'), qty: s.quantity,
      progress: meta.sectionData.cutting.cutQty / s.quantity, colors: [...colors].map(([color, qty]) => ({ color, qty })), ship: Math.round((s.purchaseOrders[0].ccd.getTime() - Date.now()) / 86400e3),
      print: meta.sectionData.printing.applicable, emb: meta.sectionData.embroidery.applicable, line: null, smv: meta.sectionData.ie.smv, people: meta.sectionData.ie.manpower,
    };
  });
}
