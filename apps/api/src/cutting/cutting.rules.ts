/**
 * Cutting plan rules (no database): cutting tables, automatic day plan, and the lay planner that turns a size breakdown
 * into cuttings (size ratio × plies).
 */
import { LISTS } from '../settings/lists';
import { extraPct, plus, Work } from './extra-cut.rules';

export type CuttingTable = { code: string; floor: string };
export const tableOf = (value: string): CuttingTable => { const [code, ...floor] = value.split('·').map((x) => x.trim()); return { code, floor: floor.join(' · ') }; };
/** Tables of the cutting section and the sewing floor each one feeds, before anyone changes the list in Settings > Lists ("T1 · Sewing-03"). */
export const DEFAULT_TABLES: CuttingTable[] = LISTS.CUTTING_TABLE.start!.map(tableOf);

// ---------- plan against cut ----------
export type Planned = { id: string; date: string; table: string; styleId: string; color: string; qty: number };
export type Cut = { date: string; table: string | null; styleId: string; color: string; qty: number };
/** An order without a colour breakdown is planned as one row; the pieces cut in every colour count for it. */
export const ALL = 'ALL';
/**
 * Pieces cut for every planned line. Pieces entered with a table belong to that table; pieces without one fill the lines of that
 * job and day in order, and what is left over stays with the last line. `loose` = cut without a plan, by day and table.
 */
export function shareCut(plan: Planned[], cuts: Cut[]) {
  const done = new Map(plan.map((p) => [p.id, 0])), loose: Cut[] = [];
  const same = (p: Planned, c: Cut) => p.date === c.date && p.styleId === c.styleId && (p.color === ALL || p.color.toLowerCase() === c.color.toLowerCase());
  const add = (p: Planned, q: number) => done.set(p.id, done.get(p.id)! + q);
  for (const c of [...cuts].sort((a, b) => Number(!a.table) - Number(!b.table))) { // with a table first
    const own = plan.filter((p) => same(p, c) && (!c.table || p.table === c.table));
    if (!own.length) { loose.push(c); continue; }
    let rest = c.qty;
    for (const p of own) { const q = Math.min(rest, Math.max(0, p.qty - done.get(p.id)!)); add(p, q); rest -= q; }
    if (rest) add(own[own.length - 1], rest); // more than planned, or a correction below zero
  }
  return { done, loose };
}

// ---------- input to the sewing lines ----------
/** Date of the oldest pieces that are still at the printer or embroiderer: what came back closes the oldest challans first. */
export function outSince(sent: { date: string; qty: number }[], back: number) {
  let left = back;
  for (const s of [...sent].sort((a, b) => a.date.localeCompare(b.date))) { left -= s.qty; if (left < 0) return s.date; }
  return null;
}
/** Day target of a line: IE's target of today, else the running line plan, else its own average output. */
export const dayTarget = (ie: number, plan: number, average: number) => (ie > 0 ? { qty: ie, from: 'IE' as const } : plan > 0 ? { qty: plan, from: 'PLAN' as const } : average > 0 ? { qty: Math.round(average), from: 'AVERAGE' as const } : null);

// ---------- automatic day plan ----------
export type Need = { styleId: string; color: string; qty: number; floor: string | null; sewingStart: string | null; ccd: string | null; blocked: string | null };
export type Slot = { styleId: string; color: string; date: string; table: string; qty: number };

/** Fills the tables day by day, the earliest sewing start first, then the earliest shipment. What does not fit is returned with the reason. */
export function autoPlan(needs: Need[], days: string[], tables: CuttingTable[], capacity: number, used: Map<string, number> = new Map()) {
  const load = new Map(used), slots: Slot[] = [], left: Array<Need & { why: string }> = [];
  const order = [...needs].sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9') || (a.ccd || '9').localeCompare(b.ccd || '9'));
  for (const need of order) {
    if (need.blocked) { left.push({ ...need, why: need.blocked }); continue; }
    const own = tables.filter((t) => t.floor === need.floor);
    if (!own.length) { left.push({ ...need, why: 'No cutting table for this floor' }); continue; }
    let rest = need.qty;
    for (const date of days) for (const t of own) {
      const k = `${date}|${t.code}`, q = Math.min(rest, capacity - (load.get(k) || 0));
      if (q <= 0) continue;
      load.set(k, (load.get(k) || 0) + q); rest -= q;
      slots.push({ styleId: need.styleId, color: need.color, date, table: t.code, qty: q });
    }
    if (rest > 0) left.push({ ...need, qty: rest, why: 'Tables are full' });
  }
  return { slots, left };
}

// ---------- lay planner ----------
export const GOALS = ['balanced', 'runs', 'overcut', 'ratio'] as const;
export type Goal = (typeof GOALS)[number];
export type LayRow = { color: string; ratio: number[]; ply: number; locked?: boolean };
export type LayInput = {
  sizes: string[]; qty: Record<string, number[]>;
  /** extra pieces cut on top of the order */
  allowance: { mode: 'matrix' | 'pct' | 'pcs' | 'none'; value: number; /** what the matrix goes by */ work?: Work };
  maxPly: number; minPly: number; maxGarments: number; tolerancePct: number; goal: Goal; ratio: number[]; rows: LayRow[];
};
type Limits = { maxPly: number; minPly: number; maxGarments: number };
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** % that is cut above the order for one colour. */
export const allowedPct = (qty: number[], a: LayInput['allowance']) => (a.mode === 'matrix' ? extraPct({ qty: sum(qty), ...a.work }).cut : a.mode === 'pct' ? a.value : 0);
/** Pieces to cut of one colour, per size: the order and the % of the matrix, or an allowance of the planner, rounded up. */
export const targetOf = (qty: number[], a: LayInput['allowance']) => a.mode === 'matrix' ? qty.map((q) => plus(q, allowedPct(qty, a))) : qty.map((q) => q + (a.mode === 'pct' ? Math.ceil((q * a.value) / 100) : a.mode === 'pcs' && q ? Math.round(a.value) : 0));

export function layStats(rows: LayRow[], target: number[]) {
  const planned = target.map((_, k) => sum(rows.map((r) => (r.ratio[k] || 0) * r.ply)));
  return {
    cuttings: rows.length, markers: new Set(rows.map((r) => r.ratio.join(':'))).size, planned, pcs: sum(planned),
    short: sum(planned.map((v, k) => Math.max(0, target[k] - v))), over: sum(planned.map((v, k) => Math.max(0, v - target[k]))),
  };
}

/** Takes the cutting that covers the most missing pieces, again and again. `extra` = pieces per size that may be overcut. */
function greedy(target: number[], o: Limits, extra: number[]): LayRow[] {
  const cut = target.map(() => 0), rows: LayRow[] = [], min = Math.max(1, Math.min(o.minPly || 1, o.maxPly));
  for (let step = 0; step < 80; step++) {
    const rest = target.map((t, k) => t - cut[k]);
    if (rest.every((x) => x <= 0)) break;
    let best: { ply: number; ratio: number[]; covers: number } | null = null;
    for (const low of [min, 1]) {
      if (best) break;
      for (let ply = o.maxPly; ply >= low; ply--) {
        // No size can have more than the whole marker, so the loop below stays short for a large order.
        let ratio = rest.map((x, k) => (x > 0 ? Math.min(o.maxGarments, Math.floor((x + extra[k]) / ply)) : 0));
        // The last few pieces: one short cutting at the smallest practical ply.
        if (ratio.every((x) => x === 0) && ply === min && low === min && rest.every((x) => x <= min)) ratio = rest.map((x) => (x > 0 ? 1 : 0));
        while (sum(ratio) > o.maxGarments) {
          let drop = -1, least = Infinity;
          ratio.forEach((v, k) => { if (v > 0 && rest[k] / v < least) { least = rest[k] / v; drop = k; } });
          ratio[drop]--;
        }
        if (ratio.every((x) => x === 0)) continue;
        const covers = sum(ratio.map((v, k) => Math.min(v * ply, Math.max(0, rest[k]))));
        if (!best || covers > best.covers || (covers === best.covers && ply > best.ply)) best = { ply, ratio, covers };
      }
    }
    if (!best) break;
    best.ratio.forEach((v, k) => { cut[k] += v * best!.ply; });
    rows.push({ color: '', ratio: best.ratio, ply: best.ply });
  }
  return rows;
}

/** Cuttings with the same marker share the plies evenly: 80 + 20 becomes 50 + 50. */
function evenPlies(rows: LayRow[], maxPly: number): LayRow[] {
  const groups = new Map<string, { ratio: number[]; plies: number }>();
  for (const r of rows) { const k = r.ratio.join(':'), g = groups.get(k); if (g) g.plies += r.ply; else groups.set(k, { ratio: r.ratio, plies: r.ply }); }
  return [...groups.values()].flatMap((g) => { const n = Math.ceil(g.plies / maxPly), base = Math.floor(g.plies / n), more = g.plies - base * n; return Array.from({ length: n }, (_, i) => ({ color: '', ratio: [...g.ratio], ply: base + (i < more ? 1 : 0) })); });
}

export function solveColour(target: number[], o: Limits & { tolerancePct: number }, goal: Goal, ratio: number[] = []): LayRow[] {
  if (!target.some((t) => t > 0)) return [];
  const none = target.map(() => 0), full = target.map((t) => Math.ceil((t * o.tolerancePct) / 100)), half = target.map((t) => Math.ceil((t * o.tolerancePct) / 200));
  if (goal === 'ratio') {
    if (!ratio.some((x) => x > 0) || sum(ratio) > o.maxGarments) return solveColour(target, o, 'balanced');
    const cut = target.map(() => 0), rows: LayRow[] = [];
    for (;;) {
      const ply = Math.min(o.maxPly, ...ratio.map((v, k) => (v ? Math.floor((target[k] - cut[k]) / v) : Infinity)));
      if (ply < 1) break;
      rows.push({ color: '', ratio: [...ratio], ply }); ratio.forEach((v, k) => { cut[k] += v * ply; });
    }
    const rest = target.map((t, k) => Math.max(0, t - cut[k])), a = greedy(rest, o, none), b = greedy(rest, o, full);
    return [...evenPlies(rows, o.maxPly), ...evenPlies(b.length < a.length ? b : a, o.maxPly)];
  }
  const found = [...new Set([1, 0.9, 0.8, 0.7].map((x) => Math.round(o.maxPly * x)))].filter((x) => x > 0)
    .flatMap((maxPly) => [none, half, full].map((extra) => { const rows = evenPlies(greedy(target, { ...o, maxPly }, extra), o.maxPly); return { rows, s: layStats(rows, target) }; }));
  const complete = found.filter((c) => !c.s.short), pool = complete.length ? complete : found;
  // Balanced: one more cutting is worth about 1% of the target in extra pieces.
  const worth = Math.max(5, Math.round(sum(target) * 0.01));
  const score = (c: (typeof found)[number]) => (goal === 'runs' ? [c.s.cuttings, c.s.over] : goal === 'overcut' ? [c.s.over, c.s.cuttings] : [c.s.cuttings * worth + c.s.over + c.s.markers * Math.ceil(worth / 4), c.s.cuttings]);
  return pool.sort((a, b) => score(a)[0] - score(b)[0] || score(a)[1] - score(b)[1])[0].rows;
}

/** Plans every colour. Locked cuttings stay and only the rest is planned again. */
export function solveLay(p: LayInput, goal: Goal = p.goal): LayRow[] {
  return Object.entries(p.qty).flatMap(([color, qty]) => {
    const target = targetOf(qty, p.allowance), locked = p.rows.filter((r) => r.color === color && r.locked);
    const have = layStats(locked, target).planned;
    return [...locked, ...solveColour(target.map((t, k) => Math.max(0, t - have[k])), p, goal, p.ratio).map((r) => ({ ...r, color }))];
  });
}

/** What stops the plan from being approved. */
export function layIssues(p: LayInput): string[] {
  const out: string[] = [];
  if (!p.rows.length) out.push('No cuttings are planned');
  for (const [color, qty] of Object.entries(p.qty)) {
    const target = targetOf(qty, p.allowance), rows = p.rows.filter((r) => r.color === color), s = layStats(rows, target);
    rows.forEach((r, i) => {
      if (r.ply > p.maxPly) out.push(`${color} cutting ${i + 1}: ${r.ply} plies, the limit is ${p.maxPly}`);
      if (sum(r.ratio) > p.maxGarments) out.push(`${color} cutting ${i + 1}: ${sum(r.ratio)} garments in the marker, the limit is ${p.maxGarments}`);
    });
    s.planned.forEach((v, k) => {
      const over = v - target[k], limit = Math.ceil((target[k] * p.tolerancePct) / 100);
      if (over < 0) out.push(`${color} ${p.sizes[k]}: ${-over} pcs short`);
      else if (over > limit) out.push(`${color} ${p.sizes[k]}: ${over} pcs over, the limit is ${limit}`);
    });
  }
  return out;
}

/** Returns what is wrong with typed values, or null. Keeps the solver from running on nonsense. */
export function layProblem(p: LayInput): string | null {
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (!Array.isArray(p.sizes) || !p.sizes.length || p.sizes.length > 30 || new Set(p.sizes).size !== p.sizes.length || p.sizes.some((s) => typeof s !== 'string' || !s.trim())) return 'Enter the sizes, each one once';
  const colours = Object.entries(p.qty || {});
  if (!colours.length || colours.length > 60) return 'Enter the colours';
  if (colours.some(([, q]) => !Array.isArray(q) || q.length !== p.sizes.length || q.some((x) => !whole(x, 0, 1_000_000)))) return 'Enter a quantity for every size';
  if (!whole(p.maxPly, 1, 500)) return 'Enter the highest number of plies';
  if (!whole(p.minPly, 1, p.maxPly)) return 'The lowest plies cannot be more than the highest';
  if (!whole(p.maxGarments, 1, 40)) return 'Enter the garments per marker';
  if (!(p.tolerancePct >= 0 && p.tolerancePct <= 20)) return 'The overcut limit is between 0 and 20%';
  if (!p.allowance || !['matrix', 'pct', 'pcs', 'none'].includes(p.allowance.mode) || !(p.allowance.value >= 0 && p.allowance.value <= (p.allowance.mode === 'pct' ? 20 : 10_000))) return 'Check the extra cutting';
  if (!GOALS.includes(p.goal)) return 'Choose how to plan';
  if (p.goal === 'ratio' && (!Array.isArray(p.ratio) || p.ratio.length !== p.sizes.length || !p.ratio.some((x) => x > 0) || p.ratio.some((x) => !whole(x, 0, 40)))) return 'Enter one ratio number for every size';
  if (!Array.isArray(p.rows) || p.rows.length > 2000 || p.rows.some((r) => !(r.color in p.qty) || !whole(r.ply, 1, 1000) || !Array.isArray(r.ratio) || r.ratio.length !== p.sizes.length || r.ratio.some((x) => !whole(x, 0, 40)) || !r.ratio.some((x) => x > 0))) return 'Check the ratio and plies of every cutting';
  return null;
}

const LETTERS = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
/** Sizes from small to large: letters, then numbers and ages. The database gives them back in any order. */
export function sizeOrder(sizes: string[]): string[] {
  const rank = (z: string) => { const l = LETTERS.indexOf(z.trim().toUpperCase()), n = parseFloat(z); return l >= 0 ? l : Number.isFinite(n) ? 100 + n : 100_000; };
  return [...new Set(sizes)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true }));
}
