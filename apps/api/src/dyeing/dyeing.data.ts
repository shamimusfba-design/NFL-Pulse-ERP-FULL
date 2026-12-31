import { toJson } from '../merch/merch.common';
import { headsByCode } from '../yarn-knit/yk.data';
import { EMPTY, Slice } from './dyeing.rules';

/** Database side of the dyeing desk that the two controllers share. */
export const REPORT_AS_OF = '2026-09-29'; // date of the Finish Fabric Plan & Execution report loaded by prisma/dyeing-report-seed.ts
export type Actor = { id: string; name?: string | null };

/** Two writers of the same slice wait for each other. The stores use the same key when they write into dyeing. */
export async function lockSlices(tx: any, names: string[], desk = 'DYEING') { for (const n of [...names].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`slice:${desk}:${n}`}))`; }
export async function readSlices(db: any, names: Slice[]): Promise<Record<string, any>> {
  const rows: any[] = await db.dyeingStateSlice.findMany({ where: { slice: { in: names } } });
  return Object.fromEntries(names.map((n) => [n, rows.find((r) => r.slice === n)?.data ?? EMPTY[n]]));
}
export async function writeSlice(tx: any, slice: Slice, data: unknown, a: Actor, summary: string) {
  const d = toJson(data);
  await tx.dyeingStateSlice.upsert({ where: { slice }, create: { slice, data: d, version: 1, updatedById: a.id }, update: { data: d, version: { increment: 1 }, updatedById: a.id } });
  await tx.dyeingChange.create({ data: { slice, summary: summary.slice(0, 2000), actorId: a.id, actorName: a.name || null } });
}
/** Merchandiser and shipment date of every job that is in the order book. */
export async function jobsOf(prisma: any, codes: string[]) {
  const head = await headsByCode(prisma, codes), out: Record<string, { id?: string; ship?: string; mr?: string; st?: string }> = {};
  for (const c of codes) { const h = head(c); if (h.styleId) out[c] = { id: h.styleId, ship: h.ccd || undefined, mr: h.merchandiser || undefined, st: h.styleNo || undefined }; }
  return out;
}

const n = (v: unknown) => Number(v) || 0, eq = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
/** The line of the finished fabric store that a dyeing line delivers to, by its position in the store's list. */
export function storeLineFor(line: any, store: any[]): number {
  const all = (x: any, keys: string[]) => keys.every((k) => eq(x[k], line[k]));
  const own = store.map((x, i) => ({ x, i })), hits = own.filter(({ x }) => (line.ol ? x.ol === line.ol && all(x, ['c', 'f']) : all(x, ['b', 'j', 'c', 'f', 'sl', 'm'])));
  const best = hits.length > 1 ? hits.filter(({ x }) => all(x, ['gsm', 'dia', 'rb'])) : hits;
  return best.length ? best[0].i : -1;
}
const SOURCE = 'Dyeing Production';
type Delivery = { id: string; line: any; ch: string; body: number; lrib: number; sj: number; rolls: number; d: string };
/** Fabric delivered by dyeing waits in the finished fabric store as a challan. Returns the deliveries that no store line fits. */
export async function postDeliveries(tx: any, list: Delivery[], a: Actor) {
  if (!list.length) return [];
  await lockSlices(tx, ['ddel', 'dseq'], 'FINISHED');
  const store = (await tx.storeLine.findMany({ where: { desk: 'FINISHED', kind: 'F' }, orderBy: { sourceRow: 'asc' }, select: { data: true } })).map((x: any) => x.data), lost: Delivery[] = [], add: any[] = [];
  for (const x of list) { const i = storeLineFor(x.line, store); if (i < 0) lost.push(x); else add.push({ id: `y${x.id}`, i, ch: x.ch, body: x.body, lrib: x.lrib, sj: x.sj, rolls: x.rolls, d: x.d, by: SOURCE, st: 'Pending' }); }
  if (add.length) {
    const at = (slice: string) => ({ desk_slice: { desk: 'FINISHED', slice } }), cur = await tx.storeSlice.findUnique({ where: at('ddel') }), seq = n((await tx.storeSlice.findUnique({ where: at('dseq') }))?.data) + add.length;
    for (const [slice, data] of [['ddel', [...((cur?.data as any[]) || []), ...add]], ['dseq', seq]] as [string, unknown][]) await tx.storeSlice.upsert({ where: at(slice), create: { desk: 'FINISHED', slice, data: toJson(data), version: 1, updatedById: a.id }, update: { data: toJson(data), version: { increment: 1 }, updatedById: a.id } });
    await tx.storeChange.create({ data: { desk: 'FINISHED', slice: 'ddel', summary: `From dyeing: ${add.map((x) => x.ch).join(', ')}`.slice(0, 250), actorId: a.id, actorName: a.name || null } });
  }
  return lost;
}
/** Takes a delivery back out of the store. false = the store has already taken it in. */
export async function dropDelivery(tx: any, entryId: string, a: Actor) {
  await lockSlices(tx, ['ddel'], 'FINISHED');
  const where = { desk_slice: { desk: 'FINISHED', slice: 'ddel' } }, cur = await tx.storeSlice.findUnique({ where }), list: any[] = (cur?.data as any[]) || [], hit = list.find((x) => x.id === `y${entryId}`);
  if (!hit) return true;
  if (hit.st !== 'Pending') return false;
  await tx.storeSlice.update({ where, data: { data: toJson(list.filter((x) => x !== hit)), version: { increment: 1 }, updatedById: a.id } });
  await tx.storeChange.create({ data: { desk: 'FINISHED', slice: 'ddel', summary: `${hit.ch} taken back by dyeing`, actorId: a.id, actorName: a.name || null } });
  return true;
}
