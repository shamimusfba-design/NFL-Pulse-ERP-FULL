// What somebody set on the Settings pages stays when a new release brings a fresh database: lists, buyers, colours, formats, limits and their history.
const AUDITS = `'SETTINGS', 'BUYER', 'REFERENCE_VALUE'`;
export type KeptSettings = Record<'lists' | 'buyers' | 'settings' | 'limits' | 'mine' | 'history', unknown[]>;
const QUERIES: Record<keyof KeptSettings, string> = {
  lists: `select * from "ReferenceValue" where category in (select "entityId" from "AuditLog" where "entityType" = 'REFERENCE_VALUE')`,
  buyers: `select * from "Buyer" where id in (select "entityId" from "AuditLog" where "entityType" = 'BUYER')`,
  settings: `select * from "FactorySetting"`, limits: `select * from "FactoryLimit"`, mine: `select * from "UserPreference"`,
  history: `select * from "AuditLog" where "entityType" in (${AUDITS}) order by "createdAt" desc limit 1000`,
};
export async function readSettings(db: any): Promise<KeptSettings> {
  const out: any = {};
  for (const [k, sql] of Object.entries(QUERIES)) out[k] = (await db.query(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) rows from (${sql}) x`)).rows[0].rows;
  return out;
}
const rows = (table: string) => `jsonb_populate_recordset(null::"${table}", $1::jsonb) x`;
const STEPS: [keyof KeptSettings, string][] = [
  ['lists', `insert into "ReferenceValue" select x.* from ${rows('ReferenceValue')} on conflict (category, normalized) do update set value = excluded.value, active = excluded.active`],
  // A buyer whose jobs were joined to another name has them again in a fresh database, so it stays on there
  ['buyers', `update "Buyer" b set code = x.code, name = x.name, active = x.active or exists (select 1 from "Order" o where o."buyerId" = b.id) from ${rows('Buyer')} where b.id = x.id`],
  ['buyers', `insert into "Buyer" select x.* from ${rows('Buyer')} where not exists (select 1 from "Buyer" b where b.id = x.id or b.code = x.code)`],
  ['settings', `insert into "FactorySetting" select x.* from ${rows('FactorySetting')} on conflict (key) do update set value = excluded.value, "updatedByName" = excluded."updatedByName", "updatedAt" = excluded."updatedAt"`],
  ['limits', `insert into "FactoryLimit" select x.* from ${rows('FactoryLimit')} on conflict (key) do update set value = excluded.value, "updatedByName" = excluded."updatedByName", "updatedAt" = excluded."updatedAt"`],
  ['mine', `insert into "UserPreference" select x.* from ${rows('UserPreference')} on conflict ("userId") do update set data = excluded.data`],
  ['history', `insert into "AuditLog" (id, "userId", action, "entityType", "entityId", before, after, "createdAt") select x.id, (select u.id from "User" u where u.id = x."userId"), x.action, x."entityType", x."entityId", x.before, x.after, x."createdAt" from ${rows('AuditLog')} on conflict (id) do nothing`],
];
/** A part that no longer fits the new release is left out; the start of the site never fails on it. */
export async function writeSettings(db: any, kept: KeptSettings) {
  for (const [k, sql] of STEPS) if (kept[k]?.length) try { await db.query(sql, [JSON.stringify(kept[k])]); } catch (e) { console.warn(`[demo] ${k} of the settings could not be kept`, e); }
}
