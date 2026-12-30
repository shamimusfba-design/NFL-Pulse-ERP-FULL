/** Finished Goods Warehouse, pure rules. A carton has its number inside its purchase order; the rows say where it went, in the order they were entered. */
export const MOVE_KINDS = ['IN', 'MOVE', 'OUT'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];
export type Step = { kind: string; fromNo: number; toNo: number; perCarton: number; qty: number; block: string | null };
/** Cartons of one row. More than this in one purchase order is a typing mistake. */
export const MOST_CARTONS = 5000;
export type Carton = { block: string; pcs: number };
export type Place = { block: string; from: number; to: number; cartons: number; pcs: number };
export type Range = [from: number, to: number];

const say = (from: number, to: number) => (from === to ? `Carton ${from}` : `Cartons ${from} to ${to}`);
/** Numbers as short ranges: 1, 2, 3, 7 is 1 to 3 and 7. */
export function ranges(numbers: Iterable<number>): Range[] {
  const out: Range[] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) { const last = out[out.length - 1]; if (last && last[1] === n - 1) last[1] = n; else out.push([n, n]); }
  return out;
}
const list = (numbers: number[]) => { const l = ranges(numbers); return `${l.slice(0, 3).map(([a, b]) => (a === b ? a : `${a} to ${b}`)).join(', ')}${l.length > 3 ? ' and more' : ''}`; };

/** What cannot be right in one row on its own, or null. */
export function stepProblem(m: Step): string | null {
  const n = m.toNo - m.fromNo + 1;
  if (m.fromNo < 1 || n < 1) return 'The last carton number must not be before the first';
  if (m.toNo > MOST_CARTONS) return `Carton numbers go up to ${MOST_CARTONS.toLocaleString('en-US')}`;
  if (m.kind !== 'OUT' && !m.block) return 'Choose the block';
  if (m.kind !== 'IN') return null;
  if (m.perCarton < 1) return 'Write the pieces of a carton';
  if (m.qty > n * m.perCarton || m.qty <= (n - 1) * m.perCarton) return `${n} ${n === 1 ? 'carton' : 'cartons'} of ${m.perCarton} hold ${((n - 1) * m.perCarton + 1).toLocaleString('en-US')} to ${(n * m.perCarton).toLocaleString('en-US')} pcs`;
  return null;
}
/** Every carton after all rows: in the store with its block, or out. The first row that cannot be is the problem. */
export function replay(steps: Step[]): { store: Map<number, Carton>; out: Map<number, number>; problem: string | null } {
  const store = new Map<number, Carton>(), out = new Map<number, number>(); let problem: string | null = null;
  for (const m of steps) {
    const wrong = stepProblem(m); if (wrong) { problem ??= wrong; continue; }
    const all = Array.from({ length: m.toNo - m.fromNo + 1 }, (_, i) => m.fromNo + i);
    if (m.kind === 'IN') {
      const twice = all.filter((n) => store.has(n) || out.has(n)); if (twice.length) { problem ??= `${say(m.fromNo, m.toNo)}: ${list(twice)} already entered`; continue; }
      for (const n of all) store.set(n, { block: m.block!, pcs: n === m.toNo ? m.qty - m.perCarton * (all.length - 1) : m.perCarton });
      continue;
    }
    const gone = all.filter((n) => !store.has(n)); if (gone.length) { problem ??= `${say(m.fromNo, m.toNo)}: ${list(gone)} not in the warehouse`; continue; }
    for (const n of all) { const c = store.get(n)!; if (m.kind === 'MOVE') store.set(n, { ...c, block: m.block! }); else { store.delete(n); out.set(n, c.pcs); } }
  }
  return { store, out, problem };
}
/** Where the cartons of a purchase order lie, block by block. */
export function placesOf(store: Map<number, Carton>): Place[] {
  const by = new Map<string, number[]>(); for (const [n, c] of store) by.set(c.block, [...(by.get(c.block) || []), n]);
  return [...by].flatMap(([block, l]) => ranges(l).map(([from, to]) => { let pcs = 0; for (let n = from; n <= to; n++) pcs += store.get(n)!.pcs; return { block, from, to, cartons: to - from + 1, pcs }; }))
    .sort((a, b) => a.block.localeCompare(b.block, undefined, { numeric: true }) || a.from - b.from);
}
/** Numbers below the highest one that nobody entered. */
export function missing(numbers: Iterable<number>): Range[] {
  const have = new Set(numbers), gaps: number[] = []; let top = 0; for (const n of have) top = Math.max(top, n);
  for (let n = 1; n < top; n++) if (!have.has(n)) gaps.push(n);
  return ranges(gaps);
}

export type Need = { id: string; qty: number; /** pieces of this order that are known: its cartons, or what a later step already has */ base: number };
/** Pieces of a job on its purchase orders, which come in the order of their ship dates. First what is known of each, then up to its quantity; what is over stays with the last. The parts add up to the job. */
export function share(total: number, pos: Need[]): Map<string, number> {
  const got = new Map(pos.map((p) => [p.id, 0])); let left = Math.max(0, total);
  const give = (p: Need, want: number) => { const n = Math.min(left, Math.max(0, want)); got.set(p.id, got.get(p.id)! + n); left -= n; };
  for (const p of pos) give(p, p.base);
  for (const p of pos) give(p, p.qty - got.get(p.id)!);
  if (left && pos.length) give(pos[pos.length - 1], left);
  return got;
}

export type GoodsState = 'SEWING' | 'PACKING' | 'READY' | 'PASS' | 'FAILED' | 'SHIPPED';
/** One status per purchase order. `done`: the share of the order that counts as all of it. */
export function goodsState(p: { qty: number; sewn: number; packed: number; shipped: boolean; audit: 'PASS' | 'FAILED' | 'NONE' }, done: number): GoodsState {
  if (p.shipped) return 'SHIPPED';
  if (p.packed > 0 && p.audit === 'FAILED') return 'FAILED';
  if (p.packed < p.qty * done || !p.packed) return p.sewn < p.qty * done ? 'SEWING' : 'PACKING';
  return p.audit === 'PASS' ? 'PASS' : 'READY';
}
/** This week and the next, Sunday to Saturday, and the calendar month of a day. */
export function windows(today: string) {
  const DAY = 86400_000, t = Date.parse(today), iso = (v: number) => new Date(v).toISOString().slice(0, 10), first = t - new Date(t).getUTCDay() * DAY, [y, m] = today.split('-').map(Number);
  return { week: [iso(first), iso(first + 13 * DAY)] as [string, string], month: [`${today.slice(0, 8)}01`, iso(Date.UTC(y, m, 0))] as [string, string] };
}
