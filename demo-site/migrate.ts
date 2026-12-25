export type Migration = { name: string; sql: string };
/** Runs the migrations that this database does not have yet, and remembers which it has. */
export async function migrate(db: any, all: Migration[]) {
  await db.exec(`create table if not exists demo_info (key text primary key, value text not null)`);
  const done = new Set<string>(JSON.parse((await db.query(`select value from demo_info where key = 'migrations'`)).rows[0]?.value || '[]'));
  for (const { name, sql } of all) if (!done.has(name)) { await db.exec(sql); done.add(name); }
  await db.query(`insert into demo_info values ('migrations', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify([...done])]);
}
