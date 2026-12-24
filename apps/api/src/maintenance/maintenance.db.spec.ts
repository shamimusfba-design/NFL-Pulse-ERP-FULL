/** Machine register on PostgreSQL. Run: MAINTENANCE_DB_TEST=1 DATABASE_URL=... npx tsx --test src/maintenance/maintenance.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { MaintenanceController } from './maintenance.controller';

const RUN = !!process.env.MAINTENANCE_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase();
let db: any, c: MaintenanceController, line: any, id = ''; const ids: Record<string, string> = {};
const as = (role: string, who = role) => ({ user: { id: ids[who] || who, name: who, roles: [role] } });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString(), rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const type = async () => (await c.board(as('MANAGEMENT'))).types.find((t) => t.name.startsWith(`Tester ${tag}`))!;

before(async () => { if (!RUN) return; db = new PrismaClient(); for (const k of ['MAINTENANCE', 'SEWING', 'CUTTING']) ids[k] = (await db.user.create({ data: { email: `${k}.${tag}@mt.test`, name: k, passwordHash: 'x' } })).id; c = new MaintenanceController(db); line = (await c.board(as('MANAGEMENT'))).lines.find((l) => l.factory === 'NFL'); });
after(async () => { if (db) await db.$disconnect(); });

test('maintenance keeps the machine list', opt, async () => {
  const t = { factory: 'NFL', name: `Tester ${tag}`, total: 10, rent: 2, broken: 0 };
  await rejects(c.saveType(as('SEWING'), t), /not allowed/); await rejects(c.saveType(as('MAINTENANCE'), { ...t, broken: 13 }), /More broken/);
  ({ id } = await c.saveType(as('MAINTENANCE'), t)); await rejects(c.saveType(as('MAINTENANCE'), t), /already in the list/);
  await c.saveType(as('MAINTENANCE'), { ...t, id, total: 12 }); const r = await type(); assert.deepEqual([r.total, r.rent, r.broken], [12, 2, 0]);
});
test('a breakdown goes from the line to the mechanic, and its lost time to IE', opt, async () => {
  const b = { machineId: id, machineNo: `m-${tag}`, line: line.key, problem: 'Skipped stitch', reportedAt: ago(60) };
  await rejects(c.report(as('HR'), b), /not allowed/); const r = await c.report(as('SEWING'), b); await rejects(c.report(as('SEWING'), b), /already reported/);
  await rejects(c.fix(as('MAINTENANCE'), r.id, { fixedAt: ago(1), work: 'Hook set' }), /Start the repair first/);
  await rejects(c.start(as('SEWING'), r.id, { mechanic: 'Rahim', startedAt: ago(50) }), /not allowed/); await c.start(as('MAINTENANCE'), r.id, { mechanic: 'Rahim', startedAt: ago(50) });
  await rejects(c.fix(as('MAINTENANCE'), r.id, { fixedAt: ago(20), work: 'Hook set', stopMinutes: 15 }), /how many people/);
  await c.fix(as('MAINTENANCE'), r.id, { fixedAt: ago(20), work: 'Hook set', stopMinutes: 15, people: 40 });
  const npt = () => db.ieNptRecord.findFirst({ where: { responsiblePerson: 'Rahim', machineType: `Tester ${tag}` }, orderBy: { createdAt: 'desc' } }), n = await npt(); assert.deepEqual([n.lineCode, n.totalMinutes, n.waitingMinutes, n.repairMinutes, n.voidedAt], [line.line, 600, 10, 30, null]);
  await c.reopen(as('MAINTENANCE'), r.id, { reason: 'Broke again' }); assert.ok((await npt()).voidedAt);
  await rejects(c.saveType(as('MAINTENANCE'), { factory: 'NFL', name: `Tester ${tag}`, total: 12, rent: 2, broken: 0, id, active: false }), /under repair/);
  await c.fix(as('MAINTENANCE'), r.id, { fixedAt: ago(5), work: 'Hook changed', parts: 'Hook' }); assert.equal((await c.board(as('IE'))).breakdowns.find((x) => x.id === r.id)!.parts, 'Hook');
});
test('a wrong report is cancelled by the person who made it, until the repair starts', opt, async () => {
  const r = await c.report(as('CUTTING'), { machineId: id, floor: 'Cutting', problem: 'Noise', reportedAt: ago(5) });
  await rejects(c.cancel(as('CUTTING', 'other'), r.id, { reason: 'wrong' }), /person who made it/); await c.cancel(as('CUTTING'), r.id, { reason: 'wrong machine' }); await rejects(c.start(as('MAINTENANCE'), r.id, { mechanic: 'Rahim', startedAt: ago(1) }), /cancelled/);
});
test('the Excel report is shown first and saved when asked; an old report leaves the quantity', opt, async () => {
  const file = (date: string, total: number) => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([[`Date ${date}`], ['Machine Name', 'Factory Total', 'Breakdown', 'Rent'], [`Tester ${tag}`, total, 1, 0]]), 'S'); return { buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }), originalname: 'machines.xlsx' }; };
  const p = await c.import(as('MAINTENANCE'), file('01.12.2026', 99), { factory: 'NFL' }); assert.deepEqual([p.saved, p.date, p.rows[0].total], [false, '2026-12-01', 99]); assert.equal((await type()).total, 12);
  await c.import(as('MAINTENANCE'), file('01.12.2026', 99), { factory: 'NFL', save: 'yes' }); assert.equal((await type()).total, 12);
  const now = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('.'); await c.import(as('MAINTENANCE'), file(now, 15), { factory: 'NFL', save: 'yes' }); assert.deepEqual([(await type()).total, (await type()).broken], [15, 1]);
  await rejects(c.import(as('IE'), file(now, 1), { save: 'yes' }), /not allowed/);
  await c.saveType(as('MAINTENANCE'), { factory: 'NFL', name: `Tester ${tag}`, total: 0, rent: 0, broken: 0, id, active: false }); assert.equal(await type(), undefined);
});
