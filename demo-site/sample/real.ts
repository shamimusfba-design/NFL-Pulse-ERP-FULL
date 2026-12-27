// The factory's own reports in the place of the made-up data. The reports come from a folder outside the repository; only the locked
// database file (lock.mjs) goes into it. Runs in Node, on the computer of whoever makes the file.
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../server';
import { readOther } from '../../apps/web/components/imports/other-reports';
import { migrate } from '../migrate';
import { type Made, migrationsOf, pack, signIn } from './index';

type Handle = (r: Request) => Promise<Response>;
async function send(handle: Handle, token: () => Promise<string>, url: string, file: string) {
  const form = new FormData(); form.append('file', new File([fs.readFileSync(file)], path.basename(file)));
  const res = await handle(new Request(`http://demo/api${url}`, { method: 'POST', headers: { authorization: `Bearer ${await token()}` }, body: form })), text = await res.text();
  if (!res.ok) throw new Error(`${path.basename(file)}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
async function tokenOf(handle: Handle) {
  const res = await handle(new Request('http://demo/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@nflbd.com', password: 'ChangeMe123!' }) }));
  return (await res.json()).accessToken as string;
}

/** A new database: users and masters of the seed, then every report of the folder through the ERP's own import. */
export async function makeReal(root: string, folder: string, shippedTo = ''): Promise<Made> {
  const { db, handle } = await startServer({});
  await migrate(db, migrationsOf(root));
  await db.query(`insert into demo_info values ('real', $1), ('made', $1)`, [new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)]);
  const { PrismaClient } = require('../prisma-client'), prisma = new PrismaClient();
  await require('../../apps/api/prisma/seed').default();
  const token = await tokenOf(handle), api = await signIn(handle), files = fs.readdirSync(folder, { recursive: true }).map(String).filter((f) => /\.xls[xmb]?$/i.test(f) && !path.basename(f).startsWith('~$')).sort();
  const cm = (f: string) => /SMV\s*&\s*CM/i.test(f), late: string[] = [];
  const read = async (f: string) => {
    const file = path.join(folder, f), name = path.basename(f), r = await send(handle, async () => token, cm(f) ? '/ie-cm/chart/excel' : '/factory-files/file', file);
    if (cm(f)) return `${name}: CM chart, ${r.rows} garments`; if (r.known) return `${name}: ${r.reports.map((x: any) => `${x.name} ${x.to} ${x.rows}${x.older ? ' OLDER' : ''}`).join(', ')}`;
    const other = await readOther(new File([fs.readFileSync(file)], name)); if (!other) return `${name}: not used`;
    await api('POST', other.path, other.body); return `${name}: ${other.name} ${other.date} ${other.rows}`;
  };
  // The minutes for cutting and packing join a CM chart that is there already, so a file that is refused gets a second try.
  for (const f of files) try { console.log(await read(f)); } catch { late.push(f); }
  for (const f of late) console.log(await read(f));
  const result = await api('POST', '/factory-files/apply', { shippedTo: shippedTo }); console.log(JSON.stringify(result));
  // Whose work belongs to which sub-brand, where the reports do not say it: quota-picks.json in the same folder, [{ buyer, merchandiser or text, line }].
  const picks = path.join(folder, 'quota-picks.json');
  if (fs.existsSync(picks)) { const { rows } = await api('GET', '/quota/lines'); for (const { line, ...who } of JSON.parse(fs.readFileSync(picks, 'utf8'))) { const l = rows.find((x: any) => x.name === line); if (!l) throw new Error(`No sub-brand ${line}`); await api('PUT', '/quota/pick', { ...who, lineId: l.id }); } }
  await api('GET', '/tasks/board');
  await db.query(`update "User" set "passwordHash" = '!'`); // the site does not use them
  return pack(db, prisma);
}
