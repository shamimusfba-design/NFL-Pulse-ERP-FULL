import type { PrismaService } from '../prisma.service';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** Job facts shown on every floor list: buyer, first ship date and merchandiser too, because the filters use them. */
export async function jobHeads(prisma: PrismaService, ids: string[]) {
  const styles = await prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, styleNo: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } });
  const users = [...new Set(styles.flatMap((s) => (s.order.merchandiserId ? [s.order.merchandiserId] : [])))];
  const people = new Map((await prisma.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return new Map(styles.map((s) => [s.id, {
    jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, orderQty: s.quantity, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null,
    ccd: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null,
  }]));
}
