// The demo's server: the real API of apps/api, running on a PostgreSQL inside the browser (PGlite).
import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { setAdapter } from './prisma-client';
import { createApp } from './nest';
import { files } from './node-shims';
import { JOBS, type Sent } from './feed';
import { clearCovered } from './fill/live';

/**
 * PostgreSQL in the browser has one connection. On a real server, code that asks the pool for a second one while its transaction
 * is open just gets it; here it would wait for itself for ever. So a query made during an open transaction runs inside it.
 * That is safe because requests are answered one at a time.
 */
function oneConnection(db: PGlite) {
  let open: { tx: any; inner: Set<Promise<unknown>> } | null = null;
  return {
    query: (...args: any[]) => ((open?.tx ?? db) as any).query(...args),
    exec: (...args: any[]) => ((open?.tx ?? db) as any).exec(...args),
    transaction(run: (tx: any) => Promise<unknown>) {
      if (open) {
        const holder = open, job = run(holder.tx);
        holder.inner.add(job);
        return job.finally(() => holder.inner.delete(job));
      }
      return db.transaction(async (tx) => {
        const own = (open = { tx, inner: new Set() });
        try {
          const result = await run(tx);
          await Promise.allSettled(own.inner);
          return result;
        } finally { if (open === own) open = null; }
      });
    },
  } as unknown as PGlite;
}

export async function startServer(options: PGliteOptions) {
  const db = await PGlite.create(options);
  setAdapter(new PrismaPGlite(oneConnection(db)));
  // Loaded after the adapter is set, because the API makes its database client when it is built
  const { AppModule } = require('../apps/api/dist/src/app.module.js');
  // As FlowInterceptor does: a save of one department may give work to the next
  const { entriesChanged } = require('../apps/api/dist/src/tasks/flow.js');
  const app = createApp(AppModule, (path) => files.get(path));
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => { const answer = last.then(run); last = answer.catch(() => undefined); return answer; };
  const handle = (request: Request): Promise<Response> => inTurn(() => app(request).then((r: Response) => { if (request.method !== 'GET' && r.ok) entriesChanged(); return r; }));
  const { PrismaService } = require('../apps/api/dist/src/prisma.service.js'), { LiveSync, SENT } = require('../apps/api/dist/src/nfl-live/live.sync.js'), prisma = new PrismaService(), sync = new LiveSync(prisma, null, '');
  /** Entries that NFL Live has sent (feed.ts). Gives how many lines and days changed. */
  const live = (rows: Sent[], mark: number): Promise<number> => inTurn(async () => {
    const jobs: Record<string, string> = {};
    for (const { data } of rows.filter((r) => r.collection === JOBS)) {
      const at = { select: { id: true } }, style = (await prisma.style.findUnique({ where: { id: String(data.styleId) }, ...at })) || (await prisma.style.findFirst({ where: { styleNo: String(data.styleNo), order: { jobNo: String(data.jobNo) } }, ...at }));
      if (style) jobs[String(data.jobText)] = style.id;
    }
    const n = await sync.take(rows.filter((r) => r.collection !== JOBS).map(({ collection, id, data }) => ({ collection, doc: { id, data } })), mark, jobs, () => clearCovered(db)); if (n) entriesChanged(); return n;
  });
  /** Up to where they were taken; 0 before the first time. */
  const liveMark = async (): Promise<number> => Number((await prisma.liveFeed.findUnique({ where: { id: 'NFL' } }))?.cursors?.[SENT]) || 0;
  /** Resolves when everything is on the disk. PGlite's own syncToFs() does not wait with relaxedDurability, and without it every read would wait. */
  const save = () => db.runExclusive(() => (db as any).fs.syncToFs(false));
  return { db, handle, save, live, liveMark };
}
