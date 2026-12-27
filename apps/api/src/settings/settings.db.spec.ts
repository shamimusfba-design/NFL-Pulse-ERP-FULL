/** Limits and display on PostgreSQL. Run: SETTINGS_DB_TEST=1 DATABASE_URL=... npx tsx --test src/settings/settings.db.spec.ts */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { expiryState } from '../hr/hr.rules';
import { DEFAULTS, LIMIT } from './limits';
import { LISTS } from './lists';
import { ListsController } from './lists.controller';
import { loadParts } from '../planning-records/parts';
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
test('each user has an own display', opt, async () => { await c.saveMine(store, { theme: 'dark', startPage: '/modules/trims' }); assert.deepEqual((await c.all(store)).mine, { theme: 'dark', startPage: '/modules/trims', accent: '', menu: '' }); assert.equal((await c.all(md)).mine, null); });
test('management changes formats and labels for the whole factory', opt, async () => {
  const was = await db.factorySetting.findUnique({ where: { key: 'words' } }), good = { formats: { date: 'DD/MM/YYYY', week: '1W' }, labels: { Buyer: ' Customer ', Job: 'Job' } };
  await rejects(c.saveWords(store, good), /not allowed/); await rejects(c.saveWords(md, { ...good, formats: { date: 'x', week: 'W1' } }), /Unknown format/); await rejects(c.saveWords(md, { ...good, labels: { Buyer: 'x'.repeat(61) } }), /60 letters/);
  assert.deepEqual((await c.saveWords(md, good)).labels, { Buyer: 'Customer' }); assert.deepEqual((await c.all(store)).words, { formats: good.formats, labels: { Buyer: 'Customer' } });
  assert.deepEqual((await c.history(md))[0].after, { 'Date format': 'DD/MM/YYYY', 'Week format': '1W', Buyer: 'Customer' });
  if (was) await db.factorySetting.update({ where: { key: 'words' }, data: { value: was.value } }); else await db.factorySetting.delete({ where: { key: 'words' } });
});

test('a department changes its own list, and every page gets the values', opt, async () => {
  const lists = new ListsController(db), key = 'KNIT_DELAY', user = (role: string) => ({ user: { ...md.user, roles: [role] } }), knit = user('KNITTING'), was = await db.referenceValue.findMany({ where: { category: key } }); await db.referenceValue.deleteMany({ where: { category: key } });
  try {
    await rejects(lists.add(key, { values: ['Rain'] }, store), /not allowed/); await rejects(lists.add(key, { values: [' '] }, knit), /Enter the name/); await rejects(lists.add('bad key', { values: ['x'] }, md), /not found/);
    const r = await lists.add(key, { values: [' Rain ', 'RAIN', 'Manpower'] }, knit); assert.equal(r.added, 1); assert.equal(r.values.at(-1), 'RAIN'); await rejects(lists.add(key, { values: ['rain'] }, knit), /already/);
    await lists.change(key, { was: 'Power failure', value: 'No power', active: true }, knit); const now = await c.all(store); assert.ok(now.lists.values[key].includes('No power')); assert.ok(!now.lists.values[key].includes('Power failure')); assert.ok(!now.lists.can.includes(key)); assert.ok((await c.all(knit)).lists.can.includes(key));
    await rejects(lists.change('KNIT_DEFECT', { was: 'No defect', value: 'None', active: true }, knit), /stays as it is/); await rejects(lists.change(key, { was: 'No power', value: 'Other', active: true }, knit), /already/);
    await lists.change(key, { was: 'No power', value: 'No power', active: false }, knit); assert.ok(!(await c.all(knit)).lists.values[key].includes('No power')); assert.equal((await lists.add(key, { values: ['no power'] }, knit)).added, 1);
    for (const k of Object.keys(LISTS)) assert.ok(Array.isArray((await lists.one(k, knit)).rows), k); assert.ok((await c.history(md)).some((x: any) => x.action === 'LIST_VALUE_ADDED'));
  } finally { await db.referenceValue.deleteMany({ where: { category: key } }); if (was.length) await db.referenceValue.createMany({ data: was }); }
});
test('management gives everyone a colour, a user keeps an own one', opt, async () => {
  const was = await db.factorySetting.findUnique({ where: { key: 'colours' } });
  await rejects(c.saveColours(store, { accent: '#0f766e', menu: '' }), /not allowed/); await c.saveColours(md, { accent: '#0f766e', menu: '#17191d' }); await c.saveMine(store, { theme: 'light', accent: '#7c3aed' });
  const r = await c.all(store); assert.deepEqual(r.colours, { accent: '#0f766e', menu: '#17191d' }); assert.equal((r.mine as any).accent, '#7c3aed');
  if (was) await db.factorySetting.update({ where: { key: 'colours' }, data: { value: was.value } }); else await db.factorySetting.delete({ where: { key: 'colours' } });
});
test('management hides parts of the dashboards, only known kinds of names are kept', opt, async () => {
  const was = await db.factorySetting.findUnique({ where: { key: 'dashboard' } });
  await rejects(c.saveDashboard(store, { hidden: { ALL: ['main.stock'] } }), /not allowed/); if (!was) assert.deepEqual((await c.all(store)).dashboard, { hidden: { ALL: [], OWN: [] } });
  const r = await c.saveDashboard(md, { hidden: { ALL: ['main.stock', 'main.stock', '<b>', 5 as any], OWN: ['fig.cm'], OTHER: ['x.y'] } as any });
  assert.deepEqual([r.can, r.hidden], [true, { ALL: ['main.stock'], OWN: ['fig.cm'] }]); assert.deepEqual((await c.all(store)).dashboard, { hidden: { ALL: ['main.stock'], OWN: ['fig.cm'] } }); assert.equal((await c.dashboard(store)).can, false);
  if (was) await db.factorySetting.update({ where: { key: 'dashboard' }, data: { value: was.value } }); else await db.factorySetting.delete({ where: { key: 'dashboard' } });
});
test('Planning keeps the parts and types of print and embroidery', opt, async () => {
  const lists = new ListsController(db), key = 'PRINT_TYPE', planner = { user: { ...md.user, roles: ['PLANNING'] } }, was = await db.referenceValue.findMany({ where: { category: key } }), types = async () => (await loadParts(db, 'none')).words.types.PRINT; await db.referenceValue.deleteMany({ where: { category: key } });
  try {
    await rejects(lists.add(key, { values: ['Velvet'] }, { user: { ...md.user, roles: ['MERCH_BULK'] } }), /not allowed/); await lists.add(key, { values: ['Velvet'] }, planner); await lists.change(key, { was: 'Suede', value: 'Suede', active: false }, planner);
    const now = await types(); assert.ok(now.includes('Velvet') && now.includes('Rubber') && !now.includes('Suede'));
  } finally { await db.referenceValue.deleteMany({ where: { category: key } }); if (was.length) await db.referenceValue.createMany({ data: was }); }
});
