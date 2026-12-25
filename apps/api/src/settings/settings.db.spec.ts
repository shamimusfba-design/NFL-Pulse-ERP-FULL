/** Limits and display on PostgreSQL. Run: SETTINGS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/settings/settings.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { expiryState } from '../hr/hr.rules';
import { DEFAULTS, LIMIT } from './limits';
import { SettingsController } from './settings.controller';

const RUN = !!process.env.SETTINGS_DB_TEST, opt = { skip: !RUN }, tag = Date.now().toString(36); let db: any, c: SettingsController, md: any, store: any, kept: any[] = [];
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: any) => { assert.match(String(e?.response?.message || e?.message), re); return true; });
before(async () => { if (!RUN) return; db = new PrismaClient(); kept = await db.factoryLimit.findMany(); await db.factoryLimit.deleteMany(); const user = async (role: string) => ({ user: { id: (await db.user.create({ data: { email: `${role}.${tag}@set.test`, name: role, passwordHash: 'x' } })).id, name: role, roles: [role] } }); md = await user('MANAGEMENT'); store = await user('TRIMS_STORE'); c = new SettingsController(db); });
after(async () => { if (db) { await db.factoryLimit.deleteMany(); if (kept.length) await db.factoryLimit.createMany({ data: kept }); await db.$disconnect(); } });

test('management changes a limit and the server follows it', opt, async () => {
  assert.equal(expiryState('2027-03-24', '2026-12-24').state, 'VALID'); await rejects(c.saveLimits(store, { values: { licenceDays: 90 } }), /not allowed/); await rejects(c.saveLimits(md, { values: { licenceDays: 9999 } }), /1 to 365/); await rejects(c.saveLimits(md, { values: { other: 1 } }), /Unknown/); await rejects(c.saveLimits(md, { values: { absentAmber: 9 } }), /cannot be more/);
  const r = await c.saveLimits(md, { values: { licenceDays: 90 } }); assert.deepEqual([r.values.licenceDays, r.changed.licenceDays.by], [90, 'MANAGEMENT']); assert.equal(expiryState('2027-03-24', '2026-12-24').state, 'SOON');
  assert.deepEqual((await c.history(md))[0].after, { 'Licence shows as due before its end by': 90 }); await rejects(c.history(store), /not allowed/);
  await c.saveLimits(md, { values: { licenceDays: DEFAULTS.licenceDays } }); assert.equal(await db.factoryLimit.count(), 0); assert.deepEqual(LIMIT, DEFAULTS);
});
test('each user has an own display', opt, async () => { await c.saveMine(store, { theme: 'dark', startPage: '/modules/trims' }); assert.deepEqual((await c.all(store)).mine, { theme: 'dark', startPage: '/modules/trims' }); assert.equal((await c.all(md)).mine, null); });
test('management changes formats and labels for the whole factory', opt, async () => {
  const was = await db.factorySetting.findUnique({ where: { key: 'words' } }), good = { formats: { date: 'DD/MM/YYYY', week: '1W' }, labels: { Buyer: ' Customer ', Job: 'Job' } };
  await rejects(c.saveWords(store, good), /not allowed/); await rejects(c.saveWords(md, { ...good, formats: { date: 'x', week: 'W1' } }), /Unknown format/); await rejects(c.saveWords(md, { ...good, labels: { Buyer: 'x'.repeat(61) } }), /60 letters/);
  assert.deepEqual((await c.saveWords(md, good)).labels, { Buyer: 'Customer' }); assert.deepEqual((await c.all(store)).words, { formats: good.formats, labels: { Buyer: 'Customer' } });
  assert.deepEqual((await c.history(md))[0].after, { 'Date format': 'DD/MM/YYYY', 'Week format': '1W', Buyer: 'Customer' });
  if (was) await db.factorySetting.update({ where: { key: 'words' }, data: { value: was.value } }); else await db.factorySetting.delete({ where: { key: 'words' } });
});
