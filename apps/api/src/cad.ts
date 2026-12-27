import { Body, Controller, Get, NotFoundException, Param, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth';
import { CadPart, cadState, kgPerDozen } from './cad.rules';
import { CadDto, RECHECK, saveCad } from './merch/cad.link';
import { actorOf, requireRole, stepDataOf, stepMapOf } from './merch/merch.common';
import { canAct, hasLace, STEP_ROLES } from './merch/merch.rules';
import { colourQty } from './planning-approvals/pa.rules';
import { PrismaService } from './prisma.service';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), local = (d?: Date | null) => (d ? ymd(new Date(d.getTime() + 6 * 3600_000)) : null);
const HEAD = { order: { select: { jobNo: true, merchandiserId: true, createdAt: true, buyer: { select: { name: true } } } }, breakdowns: { select: { color: true, qty: true } }, merchSteps: true, purchaseOrders: { select: { poNumber: true, ccd: true, shipmentDate: true } } } as const;

/** Fabric consumption of every style: what CAD has to do, what is confirmed, and what the cutting really used. */
@Controller('cad')
@UseGuards(JwtAuthGuard)
export class CadController {
  constructor(private prisma: PrismaService) {}

  @Get('jobs')
  async jobs(@Req() req: any) {
    const [styles, tasks, users, cut, sent, files] = await Promise.all([
      this.prisma.style.findMany({ include: { ...HEAD, cadVersions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { order: { createdAt: 'desc' } } }),
      this.prisma.task.findMany({ where: { module: 'CAD', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, select: { title: true, entityType: true, entityId: true, orderId: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { process: 'CUT', fabricKg: { not: null } }, _sum: { fabricKg: true, qty: true, rejectQty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SHIP' }, _sum: { qty: true } }),
      this.prisma.jobFile.groupBy({ by: ['styleId'], where: { kind: { in: ['PATTERN', 'MARKER'] }, styleId: { not: null } }, _count: true }),
    ]);
    const names = new Map(users.map((u) => [u.id, u.name])), used = new Map(cut.map((c) => [c.styleId, c._sum])), shipped = new Map(sent.map((x) => [x.styleId, x._sum.qty || 0])), papers = new Map(files.map((f) => [f.styleId, f._count]));
    const recheck = new Map(tasks.filter((t) => t.title.startsWith(RECHECK)).map((t) => [t.entityId, t])), asked = new Map(tasks.filter((t) => t.entityType === 'ORDER').map((t) => [t.orderId, t.createdAt]));
    const rows = styles.map((s) => {
      const step = s.merchSteps.find((m) => m.step === 'CAD'), again = recheck.get(s.id), state = cadState(step?.status || null, !!again), data = (step?.data || {}) as any, parts: CadPart[] = step?.status === 'DONE' ? data.parts || [] : [], last = s.cadVersions[0], u = used.get(s.id), pcs = (u?.qty || 0) + (u?.rejectQty || 0), sheet = s.merchSteps.find((m) => m.step === 'FABRIC_SHEET');
      return {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, qty: s.quantity, merchandiser: s.order.merchandiserId ? names.get(s.order.merchandiserId) || null : null, colors: colourQty(s.breakdowns).length, pos: s.purchaseOrders.map((p) => p.poNumber),
        shipDate: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, shipped: shipped.get(s.id) || 0, state, note: again ? again.title.match(/\(([^()]*)\)$/)?.[1] || null : null,
        askedOn: local(state === 'TODO' ? asked.get(s.orderId) || step?.createdAt : again?.createdAt), doneOn: step?.status === 'DONE' ? local(last?.createdAt || step.doneAt) : null, doneBy: step?.status === 'DONE' ? last?.createdByName || names.get(step.doneById || '') || null : null, version: last?.version || (parts.length ? 1 : 0),
        kgDz: kgPerDozen(parts, s.quantity, colourQty(s.breakdowns)) || null, finishKg: step?.status === 'DONE' ? Number(data.finishKg) || null : null, importedKg: state === 'DONE' ? null : Number((s.sourceMetadata as any)?.production?.fabricRequired) || null, fabric: [...new Set(parts.map((p) => p.fabric || p.part))].join(', '), gsm: parts[0]?.gsm || null,
        usedKg: Number(u?.fabricKg) || 0, usedPcs: pcs, sheet: sheet?.status || null, sheetKg: Number((sheet?.data as any)?.finishKg) || null, files: papers.get(s.id) || 0,
      };
    });
    return { can: canAct(actorOf(req).roles, STEP_ROLES.CAD), rows };
  }

  /** One style with its colours, every version, its papers, and finished styles that look like it. */
  @Get('jobs/:styleId')
  async job(@Param('styleId') styleId: string, @Req() req: any) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, include: { ...HEAD, cadVersions: { orderBy: { version: 'desc' } } } }); if (!s) throw new NotFoundException('Style not found');
    const [files, like, again] = await Promise.all([
      this.prisma.jobFile.findMany({ where: { OR: [{ styleId }, { sampleStyle: { styleId } }] }, select: { id: true, kind: true, name: true, size: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.style.findMany({ where: { id: { not: styleId }, merchSteps: { some: { step: 'CAD', status: 'DONE' } }, OR: [{ styleNo: { equals: s.styleNo, mode: 'insensitive' } }, ...(s.itemDescription ? [{ itemDescription: { equals: s.itemDescription, mode: 'insensitive' as const } }] : [])] }, include: { order: { select: { jobNo: true, buyer: { select: { name: true } } } }, merchSteps: { where: { step: 'CAD' } } }, orderBy: { order: { createdAt: 'desc' } }, take: 30 }),
      this.prisma.task.findFirst({ where: { module: 'CAD', entityId: styleId, title: { startsWith: RECHECK }, status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, orderBy: { createdAt: 'desc' }, select: { title: true } }),
    ]);
    const steps = stepMapOf(s.merchSteps), data = stepDataOf(s.merchSteps, 'CAD'), a = actorOf(req), sheet = stepDataOf(s.merchSteps, 'FABRIC_SHEET');
    return {
      can: canAct(a.roles, STEP_ROLES.CAD), canFile: canAct(a.roles, ['CAD', 'TECHNICAL', 'SAMPLE', 'PLANNING', 'MERCH_BULK', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD']), styleId, orderId: s.orderId, imageUrl: s.imageUrl, backImageUrl: s.backImageUrl, ...(s.topBottom ? { bottomImageUrl: s.bottomImageUrl, bottomBackImageUrl: s.bottomBackImageUrl } : {}), jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, qty: s.quantity, shipDate: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null,
      state: cadState(s.merchSteps.length ? steps.CAD : null, !!again), note: again?.title.match(/\(([^()]*)\)$/)?.[1] || null, colours: colourQty(s.breakdowns), parts: data.parts || [], hasLace: hasLace(s.sourceMetadata), lace: data.lace || [], sheetFabrics: (s.sourceMetadata as any)?.sheet?.fabrics || [], remarks: data.remarks || '', finishKg: Number(data.finishKg) || null, sheet: s.merchSteps.length ? steps.FABRIC_SHEET : null, sheetKg: Number(sheet.finishKg) || null, files,
      versions: s.cadVersions.map((v) => ({ version: v.version, qty: v.qty, kgDz: Number(v.kgDz), finishKg: Number(v.finishKg), parts: v.parts, reason: v.reason, remarks: v.remarks, by: v.createdByName, at: local(v.createdAt) })),
      like: like.map((x) => ({ styleId: x.id, jobNo: x.order.jobNo, buyer: x.order.buyer.name, styleNo: x.styleNo, item: x.itemDescription, parts: (x.merchSteps[0]?.data as any)?.parts || [] })).filter((x) => x.parts.length).sort((x, y) => Number(y.styleNo === s.styleNo) - Number(x.styleNo === s.styleNo) || Number(y.buyer === s.order.buyer.name) - Number(x.buyer === s.order.buyer.name)).slice(0, 8),
    };
  }

  @Put('jobs/:styleId')
  async save(@Param('styleId') styleId: string, @Body() dto: CadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.CAD, 'CAD consumption');
    return this.prisma.$transaction((tx) => saveCad(tx, a, styleId, dto));
  }
}
