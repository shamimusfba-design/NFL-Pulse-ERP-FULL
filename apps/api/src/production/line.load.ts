import type { PrismaService } from '../prisma.service';
import { dayTarget } from '../cutting/cutting.rules';
import { group, lineKey, Places } from './places';

const DAY = 86400_000, ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), day = (s: string) => new Date(`${s}T00:00:00.000Z`);
export type OnLine = { styleId: string; wip: number; input: string | null; colors: { color: string; wip: number }[] };

/** A job that moved to another line: its input is written on the first line and its output on the second. The pieces sewn there are taken from the lines that still show them, the fullest one first: the same colour, then the other colours of the job. What was sewn without any input stays below zero on its line. */
export function settle<T extends { styleId: string; color: string; wip: number }>(rows: T[]): T[] {
  const out = rows.map((r) => ({ ...r }));
  for (const key of [(r: T) => `${r.styleId}#${r.color.trim().toUpperCase()}`, (r: T) => r.styleId]) for (const l of group(out, key).values()) {
    const from = l.filter((r) => r.wip > 0).sort((a, b) => b.wip - a.wip);
    for (const to of l.filter((r) => r.wip < 0)) for (const f of from) { const n = Math.min(f.wip, -to.wip); f.wip -= n; to.wip += n; if (!to.wip) break; }
  }
  return out;
}

/** Pieces that wait on every sewing line, and the line's day target: IE first, then the line plan, then the average of the last 14 days. */
export async function lineLoad(prisma: PrismaService, place: Places, today: string) {
  const [flow, last, ie, plans] = await Promise.all([
    prisma.productionEntry.groupBy({ by: ['lineId', 'styleId', 'color', 'process'], where: { process: { in: ['INPUT', 'SEW'] }, lineId: { not: null } }, _sum: { qty: true, rejectQty: true }, _max: { entryDate: true } }),
    prisma.productionEntry.groupBy({ by: ['lineId', 'entryDate'], where: { process: 'SEW', lineId: { not: null }, entryDate: { gte: new Date(+day(today) - 14 * DAY), lt: day(today) } }, _sum: { qty: true } }),
    prisma.ieTargetEntry.findMany({ where: { date: day(today), status: { in: ['RELEASED', 'CLOSED'] } }, select: { factoryCode: true, lineCode: true, finalTarget: true } }),
    prisma.$queryRaw<{ factory: string | null; line: string | null; target: number | null }[]>`SELECT g->>'factoryCode' AS factory, g->>'lineCode' AS line, (g->>'dailyTarget')::float AS target FROM (SELECT "sourceMetadata"->'ganttPlan' AS g FROM "Style" WHERE left("sourceMetadata"->'ganttPlan'->>'startDate', 10) <= ${today} AND left("sourceMetadata"->'ganttPlan'->>'finishDate', 10) >= ${today}) x`,
  ]);
  const add = (m: Map<string, number>, k: string | undefined | null, q: number) => { if (k) m.set(k, (m.get(k) || 0) + q); };
  const ieBy = new Map<string, number>(), planBy = new Map<string, number>(), sewn = new Map<string, number>(), days = new Map<string, Set<string>>();
  for (const t of ie) add(ieBy, lineKey(t.factoryCode, t.lineCode), t.finalTarget);
  // On the day one job ends and the next one starts, the line still has one day of work.
  for (const p of plans) { const k = place.find(p.factory || undefined, p.line || undefined)?.key; if (k) planBy.set(k, Math.max(planBy.get(k) || 0, p.target || 0)); }
  for (const r of last) { const k = place.byId.get(r.lineId!)?.key; if (!k || !r._sum.qty) continue; add(sewn, k, r._sum.qty); days.set(k, (days.get(k) || new Set()).add(ymd(r.entryDate)!)); }
  const pieces = (rows: typeof flow) => rows.reduce((a, r) => a + (r.process === 'INPUT' ? r._sum.qty || 0 : -(r._sum.qty || 0) - (r._sum.rejectQty || 0)), 0);
  const on = new Map<string, OnLine[]>(), left = [...group(flow.filter((r) => place.byId.has(r.lineId!)), (r) => JSON.stringify([place.byId.get(r.lineId!)!.key, r.styleId, r.color])).values()].map((l) => ({ key: place.byId.get(l[0].lineId!)!.key, styleId: l[0].styleId, color: l[0].color, wip: pieces(l), input: l.filter((r) => r.process === 'INPUT').map((r) => ymd(r._max.entryDate)!).sort().pop() || null }));
  for (const rows of group(settle(left), (r) => `${r.key}#${r.styleId}`).values()) {
    const { key, styleId } = rows[0], colors = rows.filter((c) => c.wip).map(({ color, wip }) => ({ color, wip }));
    if (colors.length) on.set(key, [...(on.get(key) || []), { styleId, wip: colors.reduce((n, c) => n + c.wip, 0), colors, input: rows.map((r) => r.input).filter(Boolean).sort().pop() || null }]);
  }
  return [...place.by.values()].map((l) => {
    const target = dayTarget(ieBy.get(l.key) || 0, planBy.get(l.key) || 0, (sewn.get(l.key) || 0) / Math.max(1, days.get(l.key)?.size || 0));
    return { key: l.key, line: l.line, floor: l.floor, factory: l.factory, lineId: l.ids[0], ids: l.ids, jobs: (on.get(l.key) || []).sort((a, b) => b.wip - a.wip), target: target?.qty || null, targetFrom: target?.from || null };
  });
}
