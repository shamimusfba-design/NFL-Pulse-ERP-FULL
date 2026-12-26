// What the TV of the finished fabric store shows, as a small file beside the database: a TV cannot run the database (sw.ts).
import { gzipSync } from 'node:zlib';
import { startServer } from '../server';
import { migrate } from '../migrate';
import { type DemoUser, session } from '../token';
import { migrationsOf } from './index';

/** Address → answer, asked from the ERP's own API on this database. Without roles, because nothing can be entered there. */
export async function tvAnswers(root: string, sample: Uint8Array, users: DemoUser[]): Promise<Buffer> {
  const { db, handle } = await startServer({ loadDataDir: new Blob([sample as BlobPart]) });
  await migrate(db, migrationsOf(root));
  const user = users.find((u) => u.roles.includes('ADMIN')); if (!user) throw new Error('No administrator in the data');
  const url = '/api/stores/finished/bootstrap', res = await handle(new Request(`http://demo${url}`, { headers: { authorization: `Bearer ${session(user).accessToken}` } }));
  if (!res.ok) throw new Error(`${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const desk = await res.json();
  return gzipSync(JSON.stringify({ [url]: { ...desk, user: { ...desk.user, uiRoles: [] } } }), { level: 9 });
}
