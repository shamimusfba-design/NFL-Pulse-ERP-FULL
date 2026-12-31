// Fills a new database with made-up data and returns it as one file. Runs in Node, at build time.
import { addDays, dhaka, empty, fillDemo, fillPapers, warehouse } from '../fill';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { JOBS, type Sent } from '../feed';
import { withLive } from '../live-board';
import { startServer } from '../server';
import { type Migration, migrate } from '../migrate';
import type { DemoUser } from '../token';
import { type Ctx, type Job } from './common';
import { dyeingAndStores, yarnAndKnitting } from './fabric';
import { floor, linePlan, lines } from './floor';
import { hr, samples, trims, workflow, workOrders } from './office';

export type Made = { sample: Buffer; users: DemoUser[] };
export function migrationsOf(root: string): Migration[] {
  const dir = path.join(root, 'apps/api/prisma/migrations');
  return fs.readdirSync(dir).sort().map((name) => ({ name, file: path.join(dir, name, 'migration.sql') })).filter((m) => fs.existsSync(m.file)).map((m) => ({ name: m.name, sql: fs.readFileSync(m.file, 'utf8') }));
}

export async function makeSample(root: string): Promise<Made> {
  const { db, handle, live } = await startServer({});
  await migrate(db, migrationsOf(root));
  await db.query(`insert into demo_info values ('made', $1)`, [new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)]);
  const { PrismaClient } = require('../prisma-client');
  const prisma = new PrismaClient();
  await require('../../apps/api/prisma/seed').default();
  const admin = await prisma.user.findUnique({ where: { email: 'admin@nflbd.com' } });
  await require('../../apps/api/prisma/demo-data').loadDemoData(prisma, admin.id);

  const ctx: Ctx = { prisma, admin, jobs: await jobsOf(prisma), api: await signIn(handle) };
  for (const part of [linePlan, workflow, floor, lines, yarnAndKnitting, dyeingAndStores, samples, trims, workOrders, hr]) {
    try { await part(ctx); } catch (e) { throw new Error(`Sample data: ${part.name} failed`, { cause: e }); }
  }
  await ctx.api('GET', '/tasks/board'); // the sections get their pending work from the entries above
  // The jobs in work without a shipment, and every second one of the others, leave this week or the next, so that the warehouse has something to show
  await db.query(`update "PurchaseOrder" p set ccd = x.d, "shipmentDate" = x.d from (select id, $1::date + (row_number() over (order by id) % 8)::int d, row_number() over (order by id) n from "PurchaseOrder" p where exists (select 1 from "ProductionEntry" e where e."styleId" = p."styleId" and e.process = 'CUT')) x where p.id = x.id and (x.n % 2 = 0 or not exists (select 1 from "ProductionEntry" e where e."styleId" = p."styleId" and e.process = 'SHIP'))`, [dhaka()]);
  await warehouse(db); await db.query(`delete from demo_info where key = 'goods2'`);
  await noRealNames(db, root);
  const made = await pack(db, prisma);
  await demoMode(db, ctx.api, live);
  return made;
}

/** The two modes on the finished sample (it is packed by now), so a change of the tables that breaks one stops the build and not the site. */
async function demoMode(db: any, api: Ctx['api'], live: (rows: Sent[], mark: number) => Promise<number>) {
  const one = async (sql: string) => Number((await db.query(sql)).rows[0].n), must = (ok: boolean, what: string) => { if (!ok) throw new Error(`Demo mode: ${what}`); };
  const pcs = `select coalesce(sum(qty), 0) n from "StyleBreakdown"`, entries = `select count(*) n from "ProductionEntry"`, today = dhaka(), before = await one(pcs);
  must(await fillDemo(db, today), 'the first fill added nothing'); must(await fillPapers(db, api, today), 'no samples and work orders added');
  must((await one(pcs)) === before, 'the sizes do not add up to the order'); must((await one(`select count(*) n from "StyleBreakdown" where size = 'ALL'`)) === 0, 'orders without sizes');
  const cartons = `select count(*) n from "CartonMove"`, boxes = await one(cartons), byPo = `select count(*) n from "PurchaseOrder" p join "Style" s on s.id = p."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId"`;
  must(boxes > 0, 'no cartons in the warehouse');
  must((await one(`${byPo} where y.name ~* '^(only|name it|bs)' and p."poNumber" !~ '^NOF[0-9]{6}$'`)) === 0, 'a Bestseller order without its NOF number');
  must((await one(`select count(*) n from (select "styleId", sum("totalQty") q from "PurchaseOrder" group by 1 having count(*) > 1) p join "Style" s on s.id = p."styleId" where s.quantity <> p.q`)) === 0, 'the orders of a job do not add up');
  must((await one(`select count(*) n from (select "purchaseOrderId", sum(qty) q from "PurchaseOrderBreakdown" group by 1) b join "PurchaseOrder" p on p.id = b."purchaseOrderId" where p."totalQty" <> b.q`)) === 0, 'the sizes of an order do not add up');
  const fits = async (when: string) => { must((await one(`select count(*) n from (select "styleId", sum(qty) q from "CartonMove" where kind = 'IN' group by 1) c where c.q > (select coalesce(sum(e.qty), 0) from "ProductionEntry" e where e."styleId" = c."styleId" and e.process = 'PACK')`)) === 0, `more in cartons than packed, ${when}`); must((await one(`select count(*) n from "CartonMove" a join "CartonMove" b on a."purchaseOrderId" = b."purchaseOrderId" and a.id < b.id and a."fromNo" <= b."toNo" and b."fromNo" <= a."toNo" where a.kind = 'IN' and b.kind = 'IN'`)) === 0, `a carton number twice, ${when}`); };
  await fits('first day');
  const now = await one(entries); must(!(await fillDemo(db, today)) && (await one(entries)) === now && (await one(cartons)) === boxes, 'the same day was filled twice');
  for (const day of [1, 2]) await fillDemo(db, addDays(today, day)); // two, as one may be a Sunday
  must((await one(entries)) > now, 'the next days got no entries'); await fits('later');
  // The level of the sewing floors is made with entries: no step may give more than the one before it (the made-up orders round their input by a few pieces)
  must((await one(`select count(*) n from (select sum(case process when 'CUT' then qty else 0 end) c, sum(case process when 'INPUT' then qty else 0 end) i, sum(case process when 'SEW' then qty + "rejectQty" else 0 end) s, sum(case process when 'SEW' then qty else 0 end) sg, sum(case when process in ('FINISH', 'PACK') then "rejectQty" else 0 end) f, sum(case process when 'PACK' then qty else 0 end) p, sum(case process when 'SHIP' then qty else 0 end) x from "ProductionEntry" group by "styleId", lower(color)) t where i > c + 10 or s > i or p + f > sg or x > p`)) === 0, 'a step with more pieces than the step before it');
  await fromNflLive(db, api, live, today);
  const lines = await one(`select count(*) n from "Line"`); await empty(db);
  must((await one(entries)) + (await one(`select count(*) n from "Order"`)) === 0, 'entries left when it is off'); must((await one(`select count(*) n from "Line"`)) === lines, 'the lists are gone');
}

/** Entries of NFL Live: their line shows only them, every other line keeps its made-up figures, and the board of a TV says the same as that of a PC. */
async function fromNflLive(db: any, api: Ctx['api'], live: (rows: Sent[], mark: number) => Promise<number>, today: string) {
  const must = (ok: boolean, what: string) => { if (!ok) throw new Error(`Entries of NFL Live: ${what}`); }, rows = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as any[], period = `?from=${today}&to=${today}`;
  // What the sample has typed in the ERP itself would count before NFL Live: here every line has made-up figures only
  for (const [table, day] of [['ProductionEntry', 'entryDate'], ['QualityCheck', 'checkDate'], ['SectionCheck', 'checkDate'], ['IeTargetEntry', 'date'], ['IeActualAssignment', 'date'], ['IeNptRecord', 'date'], ['MisPerformanceRecord', 'date']]) await rows(`delete from "${table}" where id not like 'dm%' and "${day}" >= $1::date`, [today]);
  await rows(`delete from "ProductionEntry" where "entryDate" > $1::date`, [today]); // the days that demoMode has filled ahead
  const read = async () => ({ board: await api('GET', `/production/sewing/board${period}`), ie: await api('GET', `/ie-floor${period}`) }), before = await read(), sewn = (b: any, key: string) => { const by = new Map<string, number>(); for (const r of b.flow) if (r.key === key && r.process === 'SEW') by.set(r.styleId, (by.get(r.styleId) || 0) + r.qty); return [...by].sort(); };
  const line = before.board.lines.find((l: any) => l.key.startsWith('NFL|') && sewn(before.board, l.key).length), other = before.board.lines.find((l: any) => l !== line && sewn(before.board, l.key).length); if (!line || !other) { console.log('[demo] entries of NFL Live not checked: nobody sews today'); return; }
  const job = before.board.jobs.find((j: any) => j.styleId === sewn(before.board, line.key)[0][0]), at = { lineId: line.line, floor: 'Sew 1', date: today }, start = Date.parse(`${today}T09:10:00+06:00`), rec = (collection: string, id: string, data: object): Sent => ({ collection, id, data: { ...at, ...data } });
  const sent = [
    rec('daily_setups', `${line.line}_${today}`, { jobNo: job.jobNo, styleNo: job.styleNo, smv: 6, operatorsCount: 30, helpersCount: 5, finishingStaffCount: 2, targetDailyPcs: 1600, targetHourlyPcs: 200, totalShiftHours: 8, targetEfficiencyPct: 57 }),
    rec('production_entries', 'P1', { hourSlot: '08:00 - 09:00', outputQty: 111 }), rec('production_entries', 'P2', { hourSlot: '09:00 - 10:00', outputQty: 90 }), rec('production_entries', 'P3', { hourSlot: '10:00 - 11:00', outputQty: 33, jobNo: 'QX 99999' }),
    rec('quality_entries', 'Q1', { hourSlot: '08:00 - 09:00', entryType: 'DHU', checkedGarments: 111, defectiveGarments: 4, totalDefects: 5, defects: [{ defectType: 'Hole', count: 5 }] }), rec('factory_alerts', 'N1', { category: 'MACHINE_BREAKDOWN', startTimeMillis: start, endTimeMillis: start + 20 * 60_000, affectedManpower: 10 }),
  ];
  const tv = (records: Sent[], jobs = {}) => withLive(before.board, before.ie, { since: { [line.line]: today }, jobs, today: dhaka(), days: [{ shown: today, real: today, records }] });
  const same = async (records: Sent[], jobs?: object) => {
    const pc = await read(), on = tv(records, jobs), day = (ie: any) => JSON.stringify(ie.days.filter((r: any) => r.key === line.key).map((r: any) => [r.styleId, r.output, r.hours, r.target, r.due, r.people, r.smv, Math.round(r.earned), Math.round(r.available)]).sort()), check = (b: any) => JSON.stringify(b.checks.filter((r: any) => r.key === line.key).map((r: any) => [r.styleId, r.checked, r.defects]).sort()), stop = (ie: any) => JSON.stringify(ie.stops.filter((r: any) => r.key === line.key).map((r: any) => [r.type, r.hour, r.lost, r.styleId]));
    must(JSON.stringify(sewn(pc.board, line.key)) === JSON.stringify(sewn(on.board, line.key)), `the output on a TV is another one: ${JSON.stringify(sewn(pc.board, line.key))} ${JSON.stringify(sewn(on.board, line.key))}`); must(day(pc.ie) === day(on.ie), `the line-day on a TV is another one: ${day(pc.ie)} ${day(on.ie)}`); must(check(pc.board) === check(on.board), 'the checks on a TV are others'); must(stop(pc.ie) === stop(on.ie), 'the stoppages on a TV are others');
    const onLine = (b: any) => { const l = b.lines.find((x: any) => x.key === line.key); return JSON.stringify([l.jobs.map((j: any) => [j.styleId, j.wip]).sort(), records.length ? l.target : 0]); }; must(onLine(pc.board) === onLine(on.board), `the pieces on the line or its target on a TV are others: ${onLine(pc.board)} ${onLine(on.board)}`);
    must(JSON.stringify(sewn(pc.board, other.key)) === JSON.stringify(sewn(before.board, other.key)) && JSON.stringify(sewn(on.board, other.key)) === JSON.stringify(sewn(before.board, other.key)), 'another line has changed'); must(pc.board.lines.every((l: any) => !!l.live === (l.key === line.key)), 'the wrong lines count as entered in NFL Live'); return pc;
  };
  must((await live(sent, 1)) > 0, 'nothing was taken'); let pc = await same(sent);
  must(JSON.stringify(sewn(pc.board, line.key)) === JSON.stringify([[job.styleId, 201]]), `output ${JSON.stringify(sewn(pc.board, line.key))} and not 201`); must(pc.ie.stops.some((s: any) => s.key === line.key && s.lost === 200), 'the stoppage is not there');
  must(!(await rows(`select 1 from "ProductionEntry" where id like 'dm%' and process = 'SEW' and "lineId" = any($1) and "entryDate" >= $2::date`, [line.ids, today])).length, 'made-up output is left on the line');
  must((await live(sent, 1)) === 0, 'the same entries changed something');
  const status = await api('GET', '/nfl-live'); must(status.connected && status.waiting.length === 1 && status.waiting[0].jobNo === 'QX 99999', 'the unknown job does not wait');
  // Chosen on another computer, and one hour deleted in NFL Live
  const chosen = { jobText: status.waiting[0].jobText, styleId: job.styleId, jobNo: job.jobNo, styleNo: job.styleNo }, gone = rec('production_entries', 'P2', { isDeleted: true });
  must((await live([{ collection: JOBS, id: 'x', data: chosen }], 2)) === 1, 'the pages are not told about the chosen job'); await live([gone], 2); pc = await same([...sent.filter((r) => r.id !== 'P2'), gone], { [chosen.jobText]: job.styleId }); must(sewn(pc.board, line.key)[0][1] === 144, 'the chosen job does not count');
  await live(sent.map((r) => ({ ...r, data: { ...r.data, isDeleted: true } })), 3); must(!sewn((await read()).board, line.key).length, 'made-up figures came back'); console.log(`[demo] entries of NFL Live: checked on ${line.line}`);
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
  for (const m of read('seed.ts').matchAll(/personName:'([^']+)'|'([^'@.]+\.[^'@.]+@nflbd\.com)','([^']+)'/g)) m.slice(1).forEach(add);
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
  token = (await api('POST', '/auth/login', { email: 'admin@nflbd.com', password: 'ChangeMe123!' })).accessToken;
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
