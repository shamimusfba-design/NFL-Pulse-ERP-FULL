/**
 * Batches of a dyeing line, and its body, rib and single jersey apart.
 * apps/web/lib/dye-lots.ts and apps/api/src/dyeing/lots.ts are the same file; a test fails when they differ.
 */
export type Part = 'body' | 'lrib' | 'sj';
export const PARTS: { id: Part; name: string; col: string }[] = [{ id: 'body', name: 'Body', col: 'b' }, { id: 'lrib', name: 'Lycra rib', col: 'l' }, { id: 'sj', name: 'Single jersey', col: 's' }];
export type PartKg = Record<Part, number>;
/** Kg by part. `loose` is what was written down without saying which part it is. */
export type PartSum = PartKg & { loose: number };
export type LotEntry = { t: string; q: number; d: string; b?: string; body?: number; lrib?: number; sj?: number; x?: { inc?: boolean } };
export type Lot = { /** batch no., empty when none was written */ b: string; dyed: number; offered: number; delivered: number; left: number; /** last day it was dyed or received here, empty when only the report has it */ d: string };
type Row = Record<string, any>;

const n = (v: unknown) => Number(v) || 0, isDye = (e: { t: string }) => e.t === 'dye' || e.t === 'drcv';
/** An entry for the fabric that has no batch no. says so with this sign; an empty batch means that nobody chose one. */
export const NO_BATCH = '-';
export const batchNo = (b: unknown) => { const t = String(b ?? '').trim().replace(/\s+/g, ' ').toUpperCase(); return t === NO_BATCH ? '' : t; };

// ---------- body, rib, single jersey ----------
export const partTotal = (p: Partial<PartKg>) => n(p.body) + n(p.lrib) + n(p.sj);
/** What the order needs. A line with only a total counts as body. */
export function needOf(line: Row): PartKg { const p = { body: n(line.rb), lrib: n(line.rl), sj: n(line.rs) }; return partTotal(p) ? p : { body: n(line.rt), lrib: 0, sj: 0 }; }
export const partsNeeded = (need: PartKg) => PARTS.filter((p) => need[p.id] > 0);
/** Report ("d" dyed, "v" delivered) plus entries, by part. */
export function madeOf(line: Row, entries: LotEntry[], col: 'd' | 'v'): PartSum {
  const total = n(line[`${col}t`]), given = PARTS.reduce((s, p) => s + n(line[col + p.col]), 0), scale = given > total ? total / given : 1, out: PartSum = { body: 0, lrib: 0, sj: 0, loose: Math.max(0, total - given) };
  for (const p of PARTS) out[p.id] = n(line[col + p.col]) * scale;
  for (const e of entries) if (col === 'd' ? isDye(e) : e.t === 'dlv') { if (partTotal(e)) for (const p of PARTS) out[p.id] += n(e[p.id]); else out.loose += n(e.q); }
  return out;
}
/** What is still short, by part. More of one part never covers another; kg without a part cover all of them alike. */
export function shortOf(need: PartKg, made: PartSum): PartKg {
  const parts = partsNeeded(need), out: PartKg = { body: 0, lrib: 0, sj: 0 };
  if (parts.length === 1) { out[parts[0].id] = Math.max(0, need[parts[0].id] - partTotal(made) - made.loose); return out; }
  for (const p of parts) out[p.id] = Math.max(0, need[p.id] - made[p.id]);
  const all = partTotal(out), rest = all ? Math.max(0, 1 - made.loose / all) : 0;
  for (const p of parts) out[p.id] *= rest;
  return out;
}
/** Every part is there, but for a small share. Of a small rib two kg do not keep the line open. */
export const isComplete = (need: PartKg, short: PartKg, share = 0.02) => { const parts = partsNeeded(need); return parts.length > 0 && parts.every((p) => short[p.id] <= Math.max(need[p.id] * share, parts.length > 1 ? 2 : 0)); };

// ---------- batches ----------
/**
 * The batches of a line. What the report has is one batch under its batch no.; every dyeing entry adds to the batch it names.
 * `taken` are entries that a newer report already has: they are not counted twice, but their batches stay apart.
 */
export function lotsOf(line: Row, entries: LotEntry[] = [], taken: LotEntry[] = []): Lot[] {
  const by = new Map<string, Lot>(), inc = taken.filter((e) => e.x?.inc && (isDye(e) || e.t === 'dlv')), own = batchNo(line.bn);
  const lot = (b: string) => { let l = by.get(b); if (!l) by.set(b, (l = { b, dyed: 0, offered: 0, delivered: 0, left: 0, d: '' })); return l; };
  const incKg = (f: (e: LotEntry) => boolean) => inc.filter(f).reduce((s, e) => s + n(e.q), 0), first = Math.max(0, n(line.dt) - incKg(isDye)), gone = Math.max(0, n(line.vt) - incKg((e) => e.t === 'dlv'));
  if (first > 0.5) lot(own).dyed = first;
  /** Kg that name no batch: the oldest batch first. */
  const spread = (q: number, room: (l: Lot) => number, put: (l: Lot, kg: number) => void) => { const l = [...by.values()]; for (const x of l) { const kg = Math.min(q, Math.max(0, room(x))); if (kg > 0) { put(x, kg); q -= kg; } } if (q > 0) put(l[l.length - 1] || lot(own), q); };
  const deliver = (l: Lot, kg: number) => { l.delivered += kg; l.offered = Math.max(0, l.offered - kg); }, offer = (l: Lot, kg: number) => { l.offered += kg; };
  const all = [...inc, ...entries]; for (const e of all) if (isDye(e)) { const l = lot(batchNo(e.b)); l.dyed += n(e.q); if (e.d > l.d) l.d = e.d; }
  if (gone > 0) spread(gone, (l) => l.dyed - l.delivered, deliver);
  for (const e of all) {
    if (e.t !== 'offer' && e.t !== 'dlv') continue;
    const put = e.t === 'dlv' ? deliver : offer, named = e.b ? by.get(batchNo(e.b)) : undefined;
    if (named) put(named, n(e.q)); else spread(n(e.q), (l) => l.dyed - l.delivered - (e.t === 'offer' ? l.offered : 0), put);
  }
  return [...by.values()].map((l) => ({ ...l, left: Math.max(0, Math.round((l.dyed - l.delivered) * 100) / 100) }));
}
/** Fabric is still there. A rest under 3% of the batch is weight lost in the process. */
export const isLeft = (l: Lot) => l.left > Math.max(0.5, l.dyed * 0.03);

// ---------- lab test, inspection, release ----------
export const lotKey = (key: string, b: string) => (b ? `${key}|${b}` : key);
/**
 * The record that counts for a batch: its own, or one of the whole colour from before results were kept by batch (it has no `b`).
 * A record is never older than the fabric: what was dyed or received after it needs a new one.
 */
export function recordOf(records: Row | undefined, key: string, l: { b: string; d: string }): Row | null {
  const whole = records?.[key], r = (l.b && records?.[lotKey(key, l.b)]) || (!l.b || whole?.b === undefined ? whole : null);
  return r && (!l.d || String(r.d || '') >= l.d) ? r : null;
}
/** Delivery gate of one batch: lab test pass and final inspection pass, or a written release. */
export const gateOf = (key: string, l: { b: string; d: string }, state: Row) => { const test: string | null = recordOf(state.tests, key, l)?.res || null, inspection: string | null = recordOf(state.fqc, key, l)?.res || null, release = Boolean(recordOf(state.cond, key, l)); return { test, inspection, release, ok: (test === 'Pass' && inspection === 'Pass') || release }; };
/** All batches of a colour that have a record in one of the lists; an empty name is the whole colour. */
export const batchesIn = (key: string, ...lists: (Row | undefined)[]) => [...new Set(lists.flatMap((r) => Object.keys(r || {})).filter((k) => k === key || k.startsWith(`${key}|`)).map((k) => k.slice(key.length + 1)))].sort();
/** One result for a colour: a pass only when all its batches passed. */
export const worstOf = (results: (string | null | undefined)[]) => ['Fail', 'Hold', 'Retest'].find((x) => results.includes(x)) || (results.length && results.every((x) => x === 'Pass') ? 'Pass' : null);
