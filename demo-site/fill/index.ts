// Demo mode of the free site: what the factory's reports leave empty is filled with made-up figures that fit the real ones, and
// every following day goes on from where the day before ended. It runs in the browser, so nothing of it is in the data file.
import { addDays, dhaka, Fill } from './base';
import { daily } from './daily';
import { fabric } from './fabric';
import { roll } from './floor';
import { heads, registers } from './gaps';
import { goods, levels, numbers, orders } from './goods';
import { ie } from './ie';
import { clearCovered } from './live';
import { jobsOf, merch } from './merch';
import { type Api, dayPlan, papers, samples } from './samples';
import { sizes } from './sizes';

const info = async (db: any, key: string) => (await db.query('select value from demo_info where key = $1', [key])).rows[0]?.value as string | undefined, mark = (db: any, key: string, day: string) => db.query('insert into demo_info values ($1, $2) on conflict (key) do update set value = excluded.value', [key, day]);
const makeFill = async (db: any, today: string) => new Fill(db, today, (await db.query(`select id, name from "User" where email = 'admin@nflbd.com'`)).rows[0]);

/** Fills up to today, all or nothing. A second call on the same day does nothing. Returns true when something was added. */
export async function fillDemo(db: any, today = dhaka()): Promise<boolean> {
  const last = await info(db, 'filled'), put = await info(db, 'goods2'), f = await makeFill(db, today); if (last && last >= today && put && put >= today) return false;
  const [{ d }] = await f.rows(`select max("entryDate")::date::text d from "ProductionEntry"`), from = addDays(last || d || addDays(today, -1), 1), month = addDays(today, -30);
  await db.query('begin');
  try {
    if (!last || last < today) {
      if (!last) await heads(f);
      const lines = await roll(f, from); await sizes(f); await ie(f); await daily(f, !last && month < from ? month : from, lines);
      await fabric(f, from, !last); await samples(f, await merch(f, !last), !last); await registers(f, from, !last);
      await mark(db, 'filled', today);
    }
    await warehouse(db, today, f); await clearCovered(db); await db.query('commit');
  } catch (e) { await db.query('rollback'); throw e; }
  return true;
}
/** The Finished Goods Warehouse. A day of its own: a browser that was filled before the warehouse was there still gets it. */
export async function warehouse(db: any, today = dhaka(), f?: Fill) {
  f ??= await makeFill(db, today); if (!(await info(db, 'goods2'))) await numbers(f);
  await orders(f); const said = await levels(f); await sizes(f); await goods(f, said); await mark(db, 'goods2', today);
}
/** Samples before the order and work orders, once, and the sample room's plan of every day, through the ERP itself. It takes some seconds, so the pages do not wait for it. */
export async function fillPapers(db: any, api: Api, today = dhaka()): Promise<boolean> {
  // The bulletins are here now, so the bars of the line plan sheet get the days their pieces need. Marked apart: a browser that was filled today before this was there gets it too.
  const fit = (await info(db, 'fit')) !== today && (await api('POST', '/planning/gantt/fit').then(async () => { await mark(db, 'fit', today); return true; }).catch(() => false)); // without it the bars only stay as long as in the sheet
  const last = await info(db, 'papers'); if (last && last >= today) return fit;
  const f = await makeFill(db, today);
  if (!last) { await papers(f, await jobsOf(f), api); await api('GET', '/ie-bulletins/library'); } // the bulletins of the jobs join the library on its first visit
  await dayPlan(f, api);
  await api('GET', '/tasks/board'); await mark(db, 'papers', today); return true; // the sections get their pending work from the entries above
}
export { empty } from './empty'; export * from './base'; export * from './sizes'; export * from './floor'; export * from './goods'; export * from './daily'; export * from './ie'; export * from './fabric'; export * from './merch'; export * from './samples';
