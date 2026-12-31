// What NFL Live sends by itself: every saved entry, as locked text in the Firebase database of the site (rules: database.rules.json). The place and
// the key come from the factory's data, so only a device that is signed in has them. NFL Live gets both from the ERP (NflLiveFrame.tsx).
//   m: time of the last change   e/<name>: { d: day, s: time it arrived, v: locked record }   t/<day>/<name>: the record's own time
export type Feed = { /** the place in the database */ url: string; /** the key of the lock, base64 */ key: string };
export type Sent = { collection: string; id: string; data: Record<string, any> };
/** Which ERP job a job text of NFL Live means, chosen by hand on one computer. It counts on all. They stand under a day of their own. */
export const JOBS = 'jobs', JOBS_DAY = '2000-01-01';
const PAGE = 500, OVERLAP = 5_000;

const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }, bytes = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function feedOf(base: string, secret: ArrayBuffer): Promise<Feed> {
  const from = (what: string) => crypto.subtle.digest('SHA-256', new Uint8Array([...new TextEncoder().encode(`nfl-live ${what} `), ...new Uint8Array(secret)]));
  return { url: `${base}/live/${hex(await from('place'))}`, key: b64(new Uint8Array(await from('key'))) };
}
const keys = new Map<string, Promise<CryptoKey>>();
const keyOf = (f: Feed) => { let k = keys.get(f.key); if (!k) keys.set(f.key, k = crypto.subtle.importKey('raw', bytes(f.key), 'AES-GCM', false, ['encrypt', 'decrypt'])); return k; };
async function open(f: Feed, text: unknown): Promise<Sent | null> {
  try {
    const all = bytes(String(text)), r = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await keyOf(f), all.slice(12))));
    return typeof r?.collection === 'string' && typeof r.id === 'string' && r.data && typeof r.data === 'object' ? r : null;
  } catch { return null; } // not ours
}
export async function get(f: Feed, path: string): Promise<any> {
  const r = await fetch(`${f.url}/${path}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`The entries of NFL Live could not be read (${r.status})`); return r.json();
}
type Row = { d: string; s: number; v: string };
const opened = async (f: Feed, found: Record<string, Row> | null) => (await Promise.all(Object.values(found || {}).sort((a, b) => a.s - b.s).map(async (r) => { const record = await open(f, r.v); return record && { ...record, day: r.d }; }))).filter((x) => x !== null);

/** What arrived after `mark`, oldest first and a page at a time. */
export async function since(f: Feed, mark: number): Promise<{ rows: (Sent & { day: string })[]; mark: number; more: boolean }> {
  const found: Record<string, Row> | null = await get(f, `e.json?orderBy="s"&startAt=${Math.max(0, mark)}&limitToFirst=${PAGE}`), times = Object.values(found || {}).map((r) => r.s), newest = Math.max(mark, ...times), more = times.length === PAGE && newest > mark;
  // The next look starts a little earlier: two phones that save at the same moment do not arrive in the order of their times.
  return { rows: await opened(f, found), mark: more ? newest : Math.max(mark, newest - OVERLAP), more };
}
/** Every record of one day. */
export const ofDay = async (f: Feed, day: string) => opened(f, await get(f, `e.json?orderBy="d"&equalTo="${day}"`));

export async function send(f: Feed, r: Sent, day: string, name: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(f), new TextEncoder().encode(JSON.stringify(r)))), now = { '.sv': 'timestamp' };
  const res = await fetch(`${f.url}.json?print=silent`, { method: 'PATCH', body: JSON.stringify({ [`e/${name}`]: { d: day, s: now, v: b64(new Uint8Array([...iv, ...body])) }, m: now }) }); if (!res.ok) throw new Error(`The other computers could not be told (${res.status})`);
}
