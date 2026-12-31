import { SEWING_KINDS } from '../../apps/api/src/nfl-live/live.rules';

/**
 * A line that is entered in NFL Live shows only what was entered there: from its first day in NFL Live on, its made-up sewing goes, and an hour
 * without an entry stays empty. Lines that nobody enters yet keep their made-up figures. Does nothing when no line or day has come since the last time.
 */
export async function clearCovered(db: any): Promise<void> {
  const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as any[], name = (v: string) => v.replace(/\s+/g, '').toUpperCase();
  const units = await rows(`select unit, min("workDate")::date::text d from "LiveEntry" where kind = any($1::text[]) group by unit`, [SEWING_KINDS]); if (!units.length) return;
  const lines = await rows(`select l.id, l.name, l.code from "Line" l join "Floor" o on o.id = l."floorId" join "Section" s on s.id = o."sectionId" join "Factory" f on f.id = s."factoryId" where f.code = 'NFL' and s.code <> 'SEW-TNA'`), known = new Set(lines.map((l) => name(l.name)));
  const first = new Map<string, string>();
  for (const { unit, d } of units) { const n = name(unit), line = known.has(n) ? n : n.replace(/[AB]$/, ''); if (known.has(line) && !(first.get(line)! <= d)) first.set(line, d); }
  const list = lines.filter((l) => first.has(name(l.name))).map((l) => ({ id: l.id, d: first.get(name(l.name)), names: [name(l.name), name(l.code)] })), info = async (key: string) => (await rows('select value from demo_info where key = $1', [key]))[0]?.value;
  const now = JSON.stringify([await info('filled') ?? '', [...first].sort()]); if (!list.length || (await info('covered')) === now) return;
  const from = `jsonb_to_recordset($1::jsonb) x(id text, d date, names jsonb)`, given = [JSON.stringify(list)];
  await db.query(`delete from "ProductionEntry" e using ${from} where e.id like 'dm%' and e.process = 'SEW' and e."lineId" = x.id and e."entryDate" >= x.d`, given);
  for (const [table, day] of [['QualityCheck', 'checkDate'], ['SectionCheck', 'checkDate'], ['NeedleLog', 'logDate']]) await db.query(`delete from "${table}" e using ${from} where e.id like 'dm%' and e."lineId" = x.id and e."${day}" >= x.d`, given);
  for (const table of ['MisPerformanceRecord', 'IeTargetEntry', 'IeActualAssignment', 'IeNptRecord', 'IeQcoRecord']) await db.query(`delete from "${table}" e using ${from} where e.id like 'dm%' and coalesce(e."factoryCode", 'NFL') = 'NFL' and x.names ? regexp_replace(upper(e."lineCode"), '\\s', '', 'g') and e.date >= x.d`, given);
  await db.query(`insert into demo_info values ('covered', $1) on conflict (key) do update set value = excluded.value`, [now]);
}
