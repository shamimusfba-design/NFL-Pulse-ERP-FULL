import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { saveShipPlan, shipPlans } from './ship-plan';
import { LEDGER, subcontractRows } from './subcontract';

export type RecordKind = 'SUBCONTRACT' | 'FABRIC_TRIMS' | 'SAMPLE_PLAN' | 'SHIPMENT_MEETING';
type StyleHead = { id: string; styleNo: string; quantity: number; order: { jobNo: string; buyer: { name: string } } };
const HEAD = { id: true, styleNo: true, quantity: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } satisfies Prisma.StyleSelect;

const text = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);
const isoDay = (v: unknown, name: string) => {
  const s = text(v, 30).slice(0, 10);
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new BadRequestException(`${name} is not a valid date`);
  return s;
};
const amount = (v: unknown, name: string) => {
  const n = v === '' || v == null ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0) throw new BadRequestException(`${name} must be 0 or more`);
  return n;
};
const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10); // Dhaka

/** Turns a form into the stored record. Nothing is filled in for the user: a missing required field is an error. */
export function buildRecord(kind: RecordKind, b: Record<string, any>, styleId: string): { key: string; data: Record<string, any> } {
  if (kind === 'SUBCONTRACT') {
    const workOrderNo = text(b.workOrderNo, 60), vendorName = text(b.vendorName, 120);
    if (!workOrderNo) throw new BadRequestException('Work order no. is required');
    if (!vendorName) throw new BadRequestException('Vendor is required');
    const processType = text(b.processType, 30).toUpperCase() || 'PRINTING', orderQty = amount(b.orderQty ?? b.sentQty, 'Order qty');
    if (orderQty <= 0) throw new BadRequestException('Order qty must be more than 0');
    const common = { workOrderNo, vendorName, processType, orderQty, sentDate: isoDay(b.sentDate, 'Order date') || today(), expectedReturnDate: isoDay(b.expectedReturnDate, 'Expected return'), remarks: text(b.remarks) };
    // Print and embroidery pieces are counted from the challans of the floor, never typed here a second time.
    if (LEDGER[processType]) return { key: workOrderNo.toUpperCase(), data: common };
    const sentQty = amount(b.sentQty, 'Sent qty'), receivedQty = amount(b.receivedQty, 'Received qty'), rejectQty = amount(b.rejectQty, 'Reject qty');
    if (receivedQty + rejectQty > sentQty) throw new BadRequestException(`Received and reject (${receivedQty + rejectQty}) are more than sent (${sentQty})`);
    return { key: workOrderNo.toUpperCase(), data: { ...common, sentQty, receivedDate: isoDay(b.receivedDate, 'Received date'), receivedQty, rejectQty, challanNo: text(b.challanNo, 60) } };
  }
  if (kind === 'FABRIC_TRIMS') {
    const required = amount(b.fabricRequiredKg, 'Required kg'), received = amount(b.fabricReceivedKg, 'Received kg');
    return { key: styleId, data: { fabricRequiredKg: required, fabricReceivedKg: received, remarks: text(b.remarks) } };
  }
  if (kind === 'SAMPLE_PLAN') {
    const sampleType = text(b.sampleType, 60);
    if (!sampleType) throw new BadRequestException('Sample type is required');
    return { key: `${styleId}|${sampleType.toUpperCase()}`, data: {
      sampleType, sampleQty: amount(b.sampleQty, 'Sample qty'), targetDispatchDate: isoDay(b.targetDispatchDate, 'Planned dispatch'), actualDispatchDate: isoDay(b.actualDispatchDate, 'Actual dispatch'), awbNo: text(b.awbNo, 60), remarks: text(b.remarks),
    } };
  }
  const bottleneck = text(b.bottleneck), decision = text(b.decision);
  if (!decision) throw new BadRequestException('Decision is required');
  return { key: text(b.id, 60) || randomUUID(), data: {
    meetingDate: isoDay(b.meetingDate, 'Meeting date') || today(), bottleneck, decision, revisedCommitmentDate: isoDay(b.revisedCommitmentDate, 'Revised date'),
    actionItems: (Array.isArray(b.actionItems) ? b.actionItems : []).slice(0, 30).map((x: any) => ({ owner: text(x.owner, 80), department: text(x.department, 60), action: text(x.action), dueDate: isoDay(x.dueDate, 'Action due date'), status: text(x.status, 20) || 'OPEN' })).filter((x: any) => x.action),
  } };
}

/** Adds job, style and buyer to rows that know only the style. */
async function withJob<T extends { styleId: string }>(prisma: PrismaService, rows: T[]) {
  const heads = await jobHeads(prisma, [...new Set(rows.map((r) => r.styleId))]);
  return rows.map((r) => { const { orderQty, ...h } = heads.get(r.styleId)!; return { ...r, ...h, jobQty: orderQty }; });
}

/** Follow-up lists shown in the planning control tower. */
export async function planningFollowUp(prisma: PrismaService) {
  const records = await prisma.planningRecord.findMany({ orderBy: { updatedAt: 'desc' }, include: { style: { select: HEAD } } });
  const head = (s: StyleHead) => ({ styleId: s.id, jobNo: s.order.jobNo, styleNo: s.styleNo, buyer: s.order.buyer.name, orderQty: s.quantity });
  const of = (kind: RecordKind) => records.filter((r) => r.kind === kind);

  const saved = new Map(of('FABRIC_TRIMS').map((r) => [r.styleId, r]));
  const planned = await prisma.$queryRaw<Array<any>>`
    SELECT s.id, s."sourceMetadata"->'planning'->>'dyeingFinishingEnd' AS "fabricDue", s."sourceMetadata"->'planning'->>'trimsInhouseDate' AS "trimsDue",
      COALESCE(s."sourceMetadata"->'planning'->>'fabricRequiredKg', s."sourceMetadata"->'production'->>'fabricRequired') AS "requiredKg",
      (SELECT count(*)::int FROM "TrimsChecklist" c JOIN "TrimsChecklistLine" l ON l."checklistId" = c.id WHERE c."styleId" = s.id) AS "trimsLines"
    FROM "Style" s WHERE s."sourceMetadata"->'planning'->>'taStatus' = 'APPROVED'`;
  const plan = new Map(planned.map((p) => [p.id, p]));
  const styles = await prisma.style.findMany({ where: { id: { in: [...new Set([...plan.keys(), ...saved.keys()])] } }, select: HEAD });
  const fabricTrimsTracker = styles.map((s) => {
    const p = plan.get(s.id), d = (saved.get(s.id)?.data || {}) as any;
    const required = Number(d.fabricRequiredKg || p?.requiredKg || 0), received = Number(d.fabricReceivedKg || 0);
    return {
      ...head(s), fabricDueDate: p?.fabricDue?.slice(0, 10) || '', trimsDueDate: p?.trimsDue?.slice(0, 10) || '', fabricRequiredKg: Math.round(required), fabricReceivedKg: received,
      fabricBalanceKg: Math.max(0, Math.round(required) - received), fabricStatus: required > 0 && received >= Math.round(required) ? 'IN_HOUSE' : received > 0 ? 'PARTIAL' : 'PENDING', trimsItems: Array(p?.trimsLines || 0).fill(null), remarks: d.remarks || '',
    };
  }).sort((a, b) => (a.fabricDueDate || '9').localeCompare(b.fabricDueDate || '9'));

  const month = today().slice(0, 7);
  const quotas = await prisma.sampleQuota.findMany({ where: { month }, orderBy: { line: 'asc' } });
  const sheets = await prisma.sampleOrderSheet.groupBy({ by: ['subBrand', 'buyerName'], where: { createdAt: { gte: new Date(`${month}-01T00:00:00Z`) } }, _count: true });
  return {
    subcontractOrders: await withJob(prisma, await subcontractRows(prisma, today())),
    fabricTrimsTracker,
    samplePlanning: of('SAMPLE_PLAN').map((r) => ({ id: r.id, ...head(r.style), ...(r.data as any) })),
    shipmentMeetings: of('SHIPMENT_MEETING').map((r) => ({ ...head(r.style), ...(r.data as any), id: r.recordKey, recordedBy: r.updatedByName })),
    buyerQuota: quotas.map((q) => ({ buyer: q.line, sampleQuotaStyles: q.odQuota + q.smsQuota, sampleUsedStyles: sheets.filter((s) => (s.subBrand || s.buyerName) === q.line).reduce((n, s) => n + s._count, 0) })),
  };
}

export const SUBCONTRACT_ROLES = ['PLANNING', 'PRINTING', 'EMBROIDERY', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'];

@Controller('planning')
@UseGuards(JwtAuthGuard)
export class PlanningRecordsController {
  constructor(private prisma: PrismaService) {}

  /** Work orders with the pieces sent and received, from the challans of the floor. */
  @Get('subcontract')
  async subcontracts(@Req() req: any) { return { rows: await withJob(this.prisma, await subcontractRows(this.prisma, today())), can: canAct(actorOf(req).roles, SUBCONTRACT_ROLES) }; }
  @Post('subcontract') subcontract(@Body() b: any, @Req() req: any) { return this.save('SUBCONTRACT', b, req, SUBCONTRACT_ROLES); }
  @Post('fabric-trims-followup') fabricTrims(@Body() b: any, @Req() req: any) { return this.save('FABRIC_TRIMS', b, req, ['PLANNING', 'FINISHED_FABRIC_STORE', 'TRIMS_STORE']); }
  @Post('sample-planning') samplePlan(@Body() b: any, @Req() req: any) { return this.save('SAMPLE_PLAN', b, req, ['PLANNING', 'SAMPLE', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD']); }
  @Post('shipment-meetings') meeting(@Body() b: any, @Req() req: any) { return this.save('SHIPMENT_MEETING', b, req, ['PLANNING', 'SHIPMENT', 'MERCH_HEAD', 'MANAGEMENT']); }

  /** Who changed a follow-up record, and when. */
  @Get('records/:styleId/history')
  history(@Param('styleId') styleId: string) {
    return this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: styleId, action: { startsWith: 'PLANNING_RECORD_' } }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  private async save(kind: RecordKind, body: Record<string, any>, req: any, roles: string[]) {
    const a = actorOf(req);
    if (!canAct(a.roles, roles)) throw new ForbiddenException('Your role cannot change this record');
    const b = body || {};
    const jobNo = text(b.jobNo, 60), styleNo = text(b.styleNo, 120);
    const matches = b.styleId
      ? await this.prisma.style.findMany({ where: { id: String(b.styleId) }, select: HEAD })
      : jobNo ? await this.prisma.style.findMany({ where: { order: { jobNo }, ...(styleNo ? { styleNo } : {}) }, select: HEAD }) : [];
    if (!matches.length) throw new BadRequestException(jobNo ? `Job ${jobNo}${styleNo ? ` / ${styleNo}` : ''} not found` : 'Job no. is required');
    if (matches.length > 1) throw new BadRequestException(`Job ${jobNo} has ${matches.length} styles. Write the style no.`);
    const style = matches[0];
    const { key, data } = buildRecord(kind, b, style.id);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.planningRecord.findUnique({ where: { kind_recordKey: { kind, recordKey: key } } });
      if (kind === 'SUBCONTRACT' && before && (b.isNew || before.styleId !== style.id)) throw new BadRequestException(`Work order ${data.workOrderNo} already exists`);
      if (kind === 'SUBCONTRACT' && LEDGER[data.processType] && (before?.data as any)?.sentDate) data.sentDate = (before!.data as any).sentDate; // the day the order was given stays
      if (kind === 'SUBCONTRACT' && (before?.data as any)?.sheetId) throw new BadRequestException(`${data.workOrderNo} comes from its work order sheet. Change it there.`);
      const who = { updatedById: a.id, updatedByName: a.name || null };
      const row = await tx.planningRecord.upsert({ where: { kind_recordKey: { kind, recordKey: key } }, update: { styleId: style.id, data: toJson(data), ...who }, create: { kind, recordKey: key, styleId: style.id, data: toJson(data), ...who } });
      await audit(tx, a, `PLANNING_RECORD_${kind}`, 'STYLE', style.id, before?.data ?? null, data);
      // A new date agreed in the meeting is the factory's ship date from now on; it is not typed a second time.
      const agreed = kind === 'SHIPMENT_MEETING' && data.revisedCommitmentDate !== (before?.data as any)?.revisedCommitmentDate ? data.revisedCommitmentDate : '';
      if (agreed && agreed >= today()) {
        const plan = (await shipPlans(tx, [style.id])).get(style.id), first = style.purchaseOrders.flatMap((p) => (p.ccd || p.shipmentDate ? [(p.ccd || p.shipmentDate)!.toISOString().slice(0, 10)] : [])).sort()[0];
        if (!plan?.cancelled && agreed !== (plan?.date || first)) await saveShipPlan(tx, a, style.id, { date: agreed, reason: data.bottleneck || 'Shipment meeting', note: data.decision }, today());
      }
      return row;
    });
  }
}
