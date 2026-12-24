/** HR on PostgreSQL. Run: HR_DB_TEST=1 DATABASE_URL=... npx tsx --test src/hr/hr.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { HrController } from './hr.controller';

const RUN = !!process.env.HR_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36).toUpperCase(), DAY = '2025-02-11', D2 = '2025-02-12';
let db: any, c: HrController, hr: any; const boss = { user: { id: 'x', name: 'MD', roles: ['MANAGEMENT'] } };
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
const row = (x = {}) => ({ factoryCode: 'NFL', department: `Sew ${tag}`, onRoll: 100, present: 90, leave: 4, ...x }), mine = async (from: string, to = from) => (await c.board(boss, from, to)).days.filter((d) => d.department.endsWith(tag) && d.date >= from);
before(async () => { if (!RUN) return; db = new PrismaClient(); hr = { user: { id: (await db.user.create({ data: { email: `hr.${tag}@hr.test`, name: 'HR', passwordHash: 'x' } })).id, name: 'HR', roles: ['HR'] } }; c = new HrController(db); });
after(async () => { if (db) { await db.hrAttendance.deleteMany({ where: { department: { endsWith: tag } } }); await db.complianceRecord.deleteMany({ where: { name: { endsWith: tag } } }); await db.$disconnect(); } });

test('a day is saved once per department', opt, async () => {
  await rejects(c.saveDay(boss, DAY, { rows: [row()] }), /not allowed/); await rejects(c.saveDay(hr, DAY, { rows: [row({ late: 95 })] }), /late/);
  await c.saveDay(hr, DAY, { rows: [row({ late: 3, otHours: 120.5, joined: 2, quit: 1 })] }); await c.saveDay(hr, DAY, { rows: [row({ department: `sew ${tag}`, present: 92 })] });
  const l = await mine(DAY); assert.equal(l.length, 1); assert.deepEqual([l[0].department, l[0].present, l[0].late], [`Sew ${tag}`, 92, 0]);
  const next = (await c.attendance(hr, D2)).rows.find((r) => r.department === `Sew ${tag}`)!; assert.deepEqual([next.onRoll, next.present, next.saved], [100, null, false]);
  await c.saveDay(hr, D2, { rows: [row({ onRoll: 0, present: 0, leave: 0 })] }); assert.ok(!(await c.attendance(hr, '2025-02-13')).rows.some((r) => r.department === `Sew ${tag}`));
});
test('the Excel is shown first and saved after that', opt, async () => {
  const book = (present: number) => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['Attendance 14.02.2025'], ['Department', 'On roll', 'Present', 'Leave', 'OT hours'], [`Cut ${tag}`, 50, present, 2, 40]]), 'a'); return { buffer: XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }), originalname: 'a.xlsx' }; };
  const r = await c.import(hr, book(45), {}); assert.deepEqual([r.saved, r.date, r.rows[0].present], [false, '2025-02-14', 45]); assert.equal((await mine('2025-02-14')).length, 0);
  assert.equal((await c.import(hr, book(49), {})).problems.length, 1); await rejects(c.import(hr, book(49), { save: 'yes' }), /more than the roll/); await rejects(c.import(boss, book(45), { save: 'yes' }), /not allowed/);
  await c.import(hr, book(45), { save: 'yes' }); assert.equal((await mine('2025-02-14'))[0].otHours, 40);
});
test('a paper is renewed and keeps its history; audit points stay open until done', opt, async () => {
  const p = { factoryCode: 'NFL', name: `Fire ${tag}`, referenceNo: 'A1', issuedOn: '2025-01-01', expiresOn: '2025-12-31' }, { id } = await c.create(hr, { ...p, appliedOn: '2025-12-01' });
  await rejects(c.update(hr, id, { ...p, renew: true }), /later than the old/); await c.update(hr, id, { ...p, referenceNo: 'A2', issuedOn: '2026-01-01', expiresOn: '2036-12-31', appliedOn: '2025-12-01', renew: true });
  assert.deepEqual((await c.history(id)).map((h) => [h.referenceNo, h.expiresOn]), [['A1', '2025-12-31']]);
  const f = await c.addFinding(hr, id, { point: 'Exit blocked', department: 'Sewing', dueOn: '2026-02-01' }); await rejects(c.finishFinding(hr, f.id, { done: true }), /what was done/); await c.finishFinding(hr, f.id, { done: true, note: 'Cleared' });
  const r = (await c.board(boss)).records.find((x) => x.id === id)!; assert.deepEqual([r.state, r.appliedOn, r.findings[0].doneNote], ['VALID', null, 'Cleared']); await c.finishFinding(hr, f.id, { done: false });
});
