// What the boards on a TV show, as small files beside the database: a TV cannot run the database (sw.ts).
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { addDays, dhaka, fillDemo, warehouse } from '../fill';
import { startServer } from '../server';
import { migrate } from '../migrate';
import { type DemoUser, session } from '../token';
import { migrationsOf } from './index';

/** File in data/ → the pages that read it. `dated`: the board says of which day its figures are. */
export const TV_FILES: Record<string, { pages: string[]; dated: boolean }> = {
  'tv.bin': { pages: ['/modules/finished-fabric/entry'], dated: false },
  'tv-goods.bin': { pages: ['/modules/finished-goods'], dated: true },
  'tv-sewing.bin': { pages: ['/floor-display', '/modules/sewing'], dated: true },
};

/** For each file: address → answer, asked from the ERP's own API on this database. Without the right to enter, because nothing can be entered there. */
export async function tvAnswers(root: string, sample: Uint8Array, users: DemoUser[], schedules = ''): Promise<{ day: string; files: Record<string, Buffer> }> {
  const { db, handle } = await startServer({ loadDataDir: new Blob([sample as BlobPart]) });
  await migrate(db, migrationsOf(root));
  const user = users.find((u) => u.roles.includes('ADMIN')); if (!user) throw new Error('No administrator in the data');
  const ask = async (url: string, body?: FormData) => {
    const res = await handle(new Request(`http://demo${url}`, { method: body ? 'POST' : 'GET', body, headers: { authorization: `Bearer ${session(user).accessToken}` } }));
    if (!res.ok) throw new Error(`${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  /* each answer stays text, so a TV does not have to take it apart */ const pack = (answers: object) => gzipSync(JSON.stringify(Object.fromEntries(Object.entries(answers).map(([url, a]) => [url, JSON.stringify(a)]))), { level: 9 }), store = '/api/stores/finished/bootstrap', desk = await ask(store), day = dhaka();
  const files: Record<string, Buffer> = { 'tv.bin': pack({ [store]: { ...desk, user: { ...desk.user, uiRoles: [] } } }) };

  // The floors as Demo mode shows them on a PC on this day (sw.ts, fillUp), with the shipment schedules read in
  await fillDemo(db, day);
  for (const name of schedules ? fs.readdirSync(schedules).filter((f) => /\.xls[xmb]?$/i.test(f)) : []) {
    const body = new FormData(); body.append('file', new File([fs.readFileSync(path.join(schedules, name))], name));
    const { floor, orders, pcs, missing } = await ask('/api/production/cartons/schedule', body); console.log(`${name}: ${floor}, ${orders} POs, ${pcs} pcs, not in the ERP: ${missing.join(', ') || 'none'}`);
  }
  if (schedules) await warehouse(db, day);
  const goods = '/api/production/cartons'; files['tv-goods.bin'] = pack({ [goods]: { ...(await ask(goods)), canEdit: false } });
  // The periods of the sewing board (SewingWorkspace.tsx)
  const sewing: Record<string, unknown> = {};
  for (const [from, to] of [[day, day], [addDays(day, -1), addDays(day, -1)], [addDays(day, -6), day], [addDays(day, -29), day], [`${day.slice(0, 8)}01`, day]]) {
    const board = `/api/production/sewing/board?from=${from}&to=${to}`, ie = `/api/ie-floor?from=${from}&to=${to}`;
    sewing[board] = { ...(await ask(board)), canSew: false, canInput: false }; sewing[ie] = await ask(ie);
  }
  files['tv-sewing.bin'] = pack(sewing);
  return { day, files };
}
