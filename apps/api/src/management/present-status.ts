import type { PrismaService } from '../prisma.service';
import { planFactory, sewingPlaces } from '../production/places';
import type { Facts } from './management.rules';

/** What the import writes on entries that no report has day by day: they say nothing about the day. */
export const BROUGHT = 'Brought forward from the reports';
/** What the import writes on a shipment it only assumes because the ship date is over: its day is made up too. */
export const ASSUMED = 'Assumed shipped, the ship date is over';
/** What the present status needs besides the pieces and the steps: is the job still on a line, is it packed, did it pass the audit. */
export async function statusFacts(db: PrismaService, styles: { id: string; sourceMetadata: any }[]): Promise<(styleId: string) => Facts> {
  const real = { OR: [{ remarks: null }, { remarks: { not: BROUGHT } }] }, sum = { _sum: { qty: true } } as const;
  const [last] = await db.productionEntry.findMany({ where: { process: 'SEW', ...real }, orderBy: { entryDate: 'desc' }, take: 1, select: { entryDate: true } });
  const since = new Date((last?.entryDate.getTime() || 0) - 30 * 864e5);
  const [days, sewn, packed, audits, places] = await Promise.all([
    db.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'lineId'], where: { process: 'SEW', entryDate: { gte: since }, ...real }, ...sum }),
    db.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SEW' }, ...sum }),
    db.productionEntry.groupBy({ by: ['styleId'], where: { process: 'PACK', ...real }, ...sum }),
    db.qualityCheck.findMany({ where: { checkType: 'AUDIT', voidedAt: null, result: { not: null } }, orderBy: [{ checkDate: 'asc' }, { createdAt: 'asc' }], select: { styleId: true, result: true, releasedAt: true } }),
    sewingPlaces(db),
  ]);
  const factory = new Map(styles.map((s) => [s.id, planFactory(s.sourceMetadata?.ganttPlan) || 'NFL'])), made = days.filter((d) => (d._sum.qty || 0) > 0);
  // The last two sewing days on the lines of each factory. A factory without day by day output is never called stopped.
  const recent = new Map<string, Set<number>>(); for (const d of [...made].sort((a, b) => b.entryDate.getTime() - a.entryDate.getTime())) { const f = places.byId.get(d.lineId || '')?.factory; if (!f) continue; const set = recent.get(f) || new Set(); if (set.size < 2) set.add(d.entryDate.getTime()); recent.set(f, set); }
  const running = new Set(made.filter((d) => recent.get(factory.get(d.styleId) ?? 'NFL')?.has(d.entryDate.getTime())).map((d) => d.styleId)), begun = new Set(sewn.filter((x) => (x._sum.qty || 0) > 0).map((x) => x.styleId)), pack = new Map(packed.map((x) => [x.styleId, x._sum.qty || 0])), audit = new Map(audits.map((a) => [a.styleId, a.result === 'PASS' || a.releasedAt ? ('PASS' as const) : ('FAIL' as const)]));
  return (id) => ({ stopped: begun.has(id) && !running.has(id) && (recent.get(factory.get(id) ?? 'NFL')?.size || 0) === 2, packed: pack.get(id) || 0, audit: audit.get(id) || null });
}
