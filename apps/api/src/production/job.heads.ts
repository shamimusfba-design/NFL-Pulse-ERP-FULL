import type { PrismaService } from '../prisma.service';
import { planFactory } from './places';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** Job facts shown on every floor list: buyer, first ship date, merchandiser and planned factory too, because the filters use them. */
export async function jobHeads(prisma: PrismaService, ids: string[]) {
  const [plans, styles] = await Promise.all([
    prisma.$queryRaw<{ id: string; factoryCode: string | null; lineCode: string | null; floorCode: string | null }[]>`SELECT id, g->>'factoryCode' AS "factoryCode", g->>'lineCode' AS "lineCode", g->>'floorCode' AS "floorCode" FROM (SELECT "id", "sourceMetadata"->'ganttPlan' AS g FROM "Style" WHERE "id" = ANY(${ids}::text[])) x WHERE jsonb_typeof(g) = 'object'`,
    prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, styleNo: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }),
  ]), factoryOf = new Map(plans.map((p) => [p.id, planFactory(p)]));
  const users = [...new Set(styles.flatMap((s) => (s.order.merchandiserId ? [s.order.merchandiserId] : [])))];
  const people = new Map((await prisma.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return new Map(styles.map((s) => [s.id, {
    jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, orderQty: s.quantity, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null,
    ccd: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, factory: factoryOf.get(s.id) || null,
  }]));
}
