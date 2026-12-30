// The answers that were given already. The database is in this browser and changes only by a save from this browser, so an answer
// stays true until the next save or the next day. A page that was seen before opens without asking the database again, also after
// the browser was closed. sw.ts uses it.
const DAY = 86400e3, NAME = 'nfl-kept-', RETRY = 10 * 60e3, MOST = 14;
/** What a person who has not opened anything yet will most likely open. {0} is today. */
const LIKELY = ['/api/tasks/count', '/api/management/overview', '/api/management/jobs', '/api/planning/ta-ends', '/api/planning/follow-up?date={0}', '/api/production/sewing/board?from={0}&to={0}', '/api/ie-floor?from={0}&to={0}', '/api/masters/lines', '/api/production/packing?from={0}&to={0}', '/api/stores/finished/bootstrap', '/api/merch/bulk/jobs', '/api/tasks/board'];
/** Sign-in is not kept, nor anything that is only told once. */
const NEVER = /^\/api\/(auth\/(?!me$)|trims\/|files\/|demo-mode$)/;

const dhaka = (at = Date.now()) => new Date(at + 6 * 3600e3).toISOString().slice(0, 10);
/** Dates near today become {0}, {-6}, {7}: what was asked yesterday is asked for today in the same way. */
export const pattern = (path: string, today = dhaka()) => path.replace(/\d{4}-\d{2}-\d{2}/g, (d) => { const n = Math.round((Date.parse(d) - Date.parse(today)) / DAY); return Math.abs(n) <= 62 ? `{${n}}` : d; });
export const dated = (text: string, today = dhaka()) => text.replace(/\{(-?\d+)\}/g, (_, n) => new Date(Date.parse(today) + Number(n) * DAY).toISOString().slice(0, 10));

type Person = { sub: string; roles?: string[] };
export type Seen = Record<string, string[]>;
export function keeper(build: string, caches: CacheStorage) {
  const name = NAME + build;
  let saves = 0;
  const keyOf = (who: Person, path: string) => `https://kept.invalid/${encodeURIComponent([dhaka(), who.sub, ...(who.roles ?? [])].join(' '))}${path}`;
  return {
    canKeep: (path: string) => !NEVER.test(path),
    /** Taken before the question goes to the database; an answer from before a save is not kept. */
    mark: () => saves,
    async find(who: Person, path: string): Promise<{ response: Response; old: boolean } | undefined> {
      const hit = await (await caches.open(name)).match(keyOf(who, path));
      return hit && { response: hit, old: Date.now() - Number(hit.headers.get('x-kept')) > RETRY };
    },
    async keep(who: Person, path: string, answer: Response, mark: number) {
      if (answer.status !== 200 || !answer.headers.get('content-type')?.includes('json')) return;
      const body = await answer.arrayBuffer(), headers = new Headers(answer.headers); headers.set('x-kept', String(Date.now()));
      const cache = await caches.open(name);
      if (mark !== saves) return;
      await cache.put(keyOf(who, path), new Response(body, { status: 200, headers }));
      if (mark !== saves) await caches.delete(name); // a save came in between
    },
    /** Before a save and after it: nothing from before may be shown again. */
    async forget() { saves += 1; await caches.delete(name); },
    /** One question, for everybody. */
    async drop(path: string) { const cache = await caches.open(name); for (const r of await cache.keys()) if (new URL(r.url).pathname.endsWith(path)) await cache.delete(r); },
    /** Answers of another release or another day. */
    async tidy() {
      for (const old of await caches.keys()) if (old.startsWith(NAME) && old !== name) await caches.delete(old);
      const cache = await caches.open(name), today = `/${encodeURIComponent(`${dhaka()} `)}`;
      for (const r of await cache.keys()) if (!r.url.includes(today)) await cache.delete(r);
    },
  };
}

/** The last things a person asked for, the newest first. */
export const remember = (seen: Seen, who: string, path: string): Seen => { const p = pattern(path); return { ...seen, [who]: [p, ...(seen[who] ?? []).filter((x) => x !== p)].slice(0, 30) }; };
/** What is worth asking ahead, while nobody waits. */
export const ahead = (seen: Seen, who: string) => [...new Set([...(seen[who] ?? []).slice(0, MOST), ...LIKELY])].slice(0, MOST + LIKELY.length).map((p) => dated(p));
