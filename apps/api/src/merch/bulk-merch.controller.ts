import { BadRequestException, Body, Controller, Get, Logger, NotFoundException, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { jobHolders } from './job-holders';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { garmentOf } from '../planning-records/parts.rules';
import { checkJob, loadQuota, passQuota } from '../quota/quota.data';
import { PrismaService } from '../prisma.service';
import { styleReuse } from '../reuse/reuse.controller';
import { actorOf, audit, changeStep, closeTasks, ensureWorkflow, loadStyle, openTask, ownJobs, ownsJob, requireJobOwner, requireRole, seesAllJobs, seesMoney, stepDataOf, stepMapOf, stylePictures, toJson } from './merch.common';
import { pictureOf, sumBreakdowns } from '../order.rules';
import { PlanningController, createSectionTasks } from '../planning';
import { CadDto, RECHECK, saveCad } from './cad.link';
import { draftPlan, readLead, finishIe, planFromRows, rowsFromPlan, TNA_FIELDS } from './tna.link';
import { ManagementController } from '../management/management.controller';
import { taOfJob } from '../management/job-ta';
import { furtherLot } from '../management/management.rules';
import { mayTick } from '../technical/technical.rules';
import { readStore, sendToStore } from '../trims/trims.link';
import { CHECKLIST_TITLE, checklistInHouse, checklistNeed, cleanBreakdown, handoverMissing, greyFabricKg, labDipSummary, LAB_DIP_STATUS, MERCH_EDIT_ROLES, MERCH_ROLES, PLANNING_ROLES, stageBy, stepsBy, Step, STEP_ROLES, STEP_TASK_TITLE, canAct, OWNER_STEPS, hasLace, laceDue, tnaPending } from './merch.rules';

// ---------- DTOs ----------
/** Extra fabric finishing after dyeing. Planning gives these their own dates. */
export const FABRIC_PROCESSES = ['AOP', 'Peach Finish', 'Brush'] as const;
export const FILE_KINDS = ['MEASUREMENT', 'ARTWORK'] as const;
class IeDto { @Type(() => Number) @IsNumber() @Min(0.01) smv!: number; @IsOptional() @Type(() => Number) @IsNumber() operations?: number; @IsOptional() @Type(() => Number) @IsNumber() machines?: number; @IsOptional() @IsBoolean() sampleCollected?: boolean; }
class ThreadDto { @IsArray() lines!: Array<{ name: string; metersPerPc: number }>; }
class FabricSheetDto { @IsObject() colorCodes!: Record<string, string>; @Type(() => Number) @IsNumber() @Min(0) @Max(60) lossPct!: number; @IsOptional() @IsArray() @IsIn(FABRIC_PROCESSES as unknown as string[], { each: true }) finishing?: string[]; @IsOptional() @IsString() @MaxLength(500) instructions?: string; }
class TnaRowsDto { @IsObject() rows!: Record<string, { s: string; e: string; d?: number }>; }
class DescriptionsDto { @IsOptional() @IsString() @MaxLength(300) itemDescription?: string; @IsOptional() @IsString() @MaxLength(300) printEmbDescription?: string; }
class HandoverDto { @IsArray() departments!: string[]; @IsArray() @IsString({ each: true }) documents!: string[]; @IsOptional() @IsBoolean() commentsDone?: boolean; }
class PreProductionDto { @IsObject() done!: Record<string, boolean>; }
class WaiveDto { @IsString() @MaxLength(300) reason!: string; }
class LabDipDto { @IsIn(LAB_DIP_STATUS as unknown as string[]) status!: string; }
class MerchFieldsDto {
  @IsOptional() @IsIn(['None', 'Print', 'Embroidery', 'Print + Embroidery']) printEmbType?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) fob?: number;
  @IsOptional() @IsIn(['NOT_STARTED', 'PREPARED', 'SENT_TO_BUYER']) packingListStatus?: string;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
  /** the garment has lace: CAD needs its consumption too */ @IsOptional() @IsBoolean() lace?: boolean;
}
class AssignDto { @IsArray() @ArrayNotEmpty() @IsString({ each: true }) styleIds!: string[]; @IsString() merchandiserId!: string; }
class BreakdownDto { @IsArray() @ArrayMaxSize(1000) rows!: Array<{ color: string; colorCode?: string; size: string; qty: number }>; /** colour and size of one PO instead of the whole job */ @IsOptional() @IsString() poId?: string; }
class ChecklistDto { @IsArray() @ArrayMaxSize(300) lines!: Array<{ id?: string; name: string; colour?: string; size?: string; spec?: string; supplier?: string; imported?: boolean; forColour?: string; unit?: string; perPc: number; wastePct?: number; /** counts only without a per piece figure */ requiredQty?: number }>; }
class LineOrderDto { @IsIn(['NOT_ORDERED', 'ORDERED']) status!: string; }

/** When the merchandiser sends a returned document again, the 'Returned by Planning' task is done. */
const closeReturned = (tx: any, styleId: string, doc: string) => tx.task.updateMany({ where: { module: 'MERCH', entityId: styleId, title: { startsWith: `Returned by Planning (${doc})` }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/** The merchandiser's FOB, else the price that came with the order entry or the import. */
const fobOf = (s: { fob: unknown; sourceMetadata: unknown }) => { const m = (s.sourceMetadata || {}) as any; return s.fob != null ? num(s.fob) : num(m.pricePerItem) || num(m.fobPrice) || null; };
const num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };

class QuotaReasonDto { @IsOptional() @IsString() @MaxLength(300) quotaReason?: string; }

@Controller('merch/bulk')
@UseGuards(JwtAuthGuard)
export class BulkMerchController {
  constructor(private prisma: PrismaService) {}

  // ---------- list & detail ----------
  @Get('jobs')
  async list(@Req() req: any, @Query('q') q?: string, @Query('buyer') buyer?: string, @Query('stage') stageF?: string, @Query('month') month?: string, @Query('page') page = '1', @Query('all') all?: string) {
    const a = actorOf(req);
    const isMerch = a.roles.some((r) => MERCH_ROLES.includes(r));
    const where: any = { AND: [] as any[] };
    if (!seesAllJobs(a)) where.AND.push({ order: ownJobs(a) });
    if (buyer) where.AND.push({ order: { buyer: { name: buyer } } });
    if (q) where.AND.push({ OR: [{ styleNo: { contains: q, mode: 'insensitive' } }, { order: { jobNo: { contains: q, mode: 'insensitive' } } }] });
    const rows = await this.prisma.style.findMany({
      where, orderBy: { order: { createdAt: 'desc' } },
      include: { order: { include: { buyer: true } }, breakdowns: { select: { color: true, qty: true } }, merchSteps: { select: { step: true, status: true } }, labDips: { select: { status: true } }, purchaseOrders: { select: { poNumber: true, ccd: true, shipmentDate: true } }, trimsChecklist: { select: { status: true, returnNote: true, lines: { select: { id: true, orderStatus: true, requiredQty: true, receivedQty: true, imported: true } } } } },
    });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((s) => s.order.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const [store, status, image] = await Promise.all([readStore(this.prisma, rows), new ManagementController(this.prisma).statusByStyle(), stylePictures(this.prisma)]);
    const out = rows.map((s) => {
      const { now = [], made = {} } = status.get(s.id) || {}, steps = stepsBy(stepMapOf(s.merchSteps), s.merchSteps.length > 0, made);
      const ship = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      const trims = s.trimsChecklist ? { imported: s.trimsChecklist.lines.filter((l) => l.imported).length, ...checklistInHouse(s.trimsChecklist.lines.map(store.line).map((l) => ({ orderStatus: l.orderStatus, requiredQty: num(l.requiredQty), receivedQty: l.receivedQty }))) } : null;
      const price = fobOf(s), fob = seesMoney(a, s.order) ? price : null;
      return {
        /** a price is entered; the price itself goes only to who may see it */ hasFob: price != null,
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, qty: s.quantity, merchandiserId: s.order.merchandiserId, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null,
        mine: s.order.merchandiserId ? s.order.merchandiserId === a.id : isMerch && s.order.createdById === a.id, colors: new Set(s.breakdowns.map((b) => b.color)).size, sized: s.breakdowns.reduce((n, b) => n + b.qty, 0), pos: s.purchaseOrders.map((p) => p.poNumber), shipped: made.SHIP || 0, orderQty: s.quantity, now, made, enteredOn: ymd(new Date(s.order.createdAt.getTime() + 6 * 3600_000)), /** the day the order was confirmed: the PO date of a job from the reports */ orderDate: ymd(new Date((s.order.confirmedAt || s.order.createdAt).getTime() + 6 * 3600_000)), steps, stage: stageBy(steps, made, s.quantity), labDip: labDipSummary(s.labDips), checklist: s.trimsChecklist?.status === 'DRAFT' && s.trimsChecklist.returnNote ? 'RETURNED' : s.trimsChecklist?.status || 'NOT_STARTED', trims, trimsStore: store.job(s), shipDate: ship,
        /** has T&A dates */ ta: !!(s.sourceMetadata as any)?.planning?.sewingEnd,
        fob, orderValue: fob != null ? Math.round(fob * s.quantity * 100) / 100 : null, printEmbType: s.printEmbType, printEmbDesc: s.printEmbDesc, itemDescription: s.planningItemDesc, packingList: s.packingListStatus, image: image(s.imageUrl, s.order.buyer.name, s.styleNo), picture: pictureOf(s, !!(s.order.sourceMetadata as any)?.jobType),
      };
    }).filter((r) => (!stageF || r.stage === stageF) && (!month || (r.shipDate || '').slice(0, 7) === month));
    if (all === '1') return { total: out.length, page: 1, pageSize: out.length, rows: out }; // the grid filters and sorts all rows itself
    const size = 50, p = Math.max(1, parseInt(page, 10) || 1);
    return { total: out.length, page: p, pageSize: size, rows: out.slice((p - 1) * size, p * size) };
  }

  /** The T&A of one job to look at: plan, what really happened and how much is finished. Dates are changed in Planning only. */
  @Get('jobs/:styleId/ta')
  async ta(@Param('styleId') styleId: string) {
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, select: { id: true, styleNo: true, quantity: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } }, itemDescription: true, planningItemDesc: true, printEmbType: true, printEmbDesc: true, purchaseOrders: { orderBy: { ccd: 'asc' }, select: { poNumber: true, totalQty: true, ccd: true, shipmentDate: true } } } });
    if (!s) throw new NotFoundException('Job not found');
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), m = (s.sourceMetadata || {}) as any, p = m.planning || {}, rows = (await taOfJob(this.prisma, s.order.jobNo, [s], today)).get(s.id)!;
    return { today, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, qty: s.quantity, item: s.planningItemDesc || s.itemDescription, print: s.printEmbDesc || (s.printEmbType && s.printEmbType !== 'None' ? s.printEmbType : null), fabric: m.fabricProfile?.fabricDescription || null, fabricKg: num(m.production?.fabricRequired) || null,
      issued: day(p.taPlanDate), poReceived: day(p.poReceivedDate), taStatus: p.taStatus || null, pos: s.purchaseOrders.map((o) => ({ no: o.poNumber, qty: o.totalQty, date: ymd(o.ccd || o.shipmentDate) })), rows };
  }

  /** Who can be given a job, and whether this user may give it. */
  @Get('merchandisers')
  async merchandisers(@Req() req: any) {
    return { users: await jobHolders(this.prisma), me: actorOf(req).id, canAssign: canAct(actorOf(req).roles, ['MERCH_HEAD']), canEdit: canAct(actorOf(req).roles, MERCH_EDIT_ROLES) };
  }

  /** Gives jobs to a merchandiser. Imported jobs come without one, and only the job's own merchandiser can work on it. */
  @Put('assign')
  async assign(@Body() dto: AssignDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['MERCH_HEAD'], 'Giving jobs to a merchandiser');
    const user = await this.prisma.user.findFirst({ where: { id: dto.merchandiserId, active: true, roles: { some: { role: { code: { in: MERCH_EDIT_ROLES } } } } }, select: { id: true, name: true } });
    if (!user) throw new BadRequestException('Select an active merchandiser');
    return this.prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({ where: { styles: { some: { id: { in: dto.styleIds } } } }, select: { id: true, merchandiserId: true } });
      const moved = orders.filter((o) => o.merchandiserId !== user.id);
      await tx.order.updateMany({ where: { id: { in: moved.map((o) => o.id) } }, data: { merchandiserId: user.id } });
      // Open work of these jobs goes with them.
      await tx.task.updateMany({ where: { orderId: { in: moved.map((o) => o.id) }, status: { in: ['PENDING', 'IN_PROGRESS'] }, ownerRoleCode: { in: MERCH_EDIT_ROLES } }, data: { ownerUserId: user.id } });
      await tx.auditLog.createMany({ data: moved.map((o) => ({ userId: a.id, action: 'MERCHANDISER_SET', entityType: 'ORDER', entityId: o.id, before: toJson({ merchandiserId: o.merchandiserId }), after: toJson({ merchandiserId: user.id }) })) });
      return { orders: moved.length, merchandiser: user.name };
    });
  }

  /** Colour × size quantities of a job that came without them, or a correction. The total stays the order qty. */
  @Put('jobs/:styleId/breakdown')
  async breakdown(@Param('styleId') id: string, @Body() dto: BreakdownDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Colour and size');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      const po = dto.poId ? s.purchaseOrders.find((p) => p.id === dto.poId) : null;
      if (dto.poId && !po) throw new BadRequestException('This PO is not in the job any more');
      let given; try { given = cleanBreakdown(dto.rows, po ? po.totalQty : s.quantity); } catch (e: any) { throw new BadRequestException(e.message); }
      const lots = await tx.productionLot.count({ where: { styleId: id, status: { not: 'CANCELLED' } } });
      if (lots) throw new BadRequestException('This job has production lots. Cancel the lots before changing colour and size');
      // Barcodes from the buyer's file stay with their colour and size.
      const codes = new Map([...s.breakdowns, ...(po?.breakdowns || [])].filter((b) => b.ean).map((b) => [`${b.color}|${b.size}`.toLowerCase(), b.ean!]));
      given = given.map((r) => { const ean = r.ean || codes.get(`${r.color}|${r.size}`.toLowerCase()); return ean ? { ...r, ean } : r; });
      // The table of the job is the sum of its POs once every PO has its own.
      const own = s.purchaseOrders.map((p) => ({ id: p.id, breakdowns: p.id === po?.id ? given : p.breakdowns.map(({ color, colorCode, size, qty, ean }) => ({ color, colorCode, size, qty, ...(ean ? { ean } : {}) })) }));
      const sum = po ? sumBreakdowns(own) : given, rows = sum.length ? sum : null;
      const setPo = async (id: string, list: typeof given) => { await tx.purchaseOrderBreakdown.deleteMany({ where: { purchaseOrderId: id } }); await tx.purchaseOrderBreakdown.createMany({ data: list.map((r) => ({ ...r, purchaseOrderId: id })) }); };
      if (po) await setPo(po.id, given);
      else if (own.length === 1) await setPo(own[0].id, given);
      else {
        // A new table of the whole job takes away the PO tables that no longer add up to it.
        const text = (l: typeof given) => l.filter((r) => r.qty).map((r) => `${r.color}|${r.size}|${r.qty}`.toLowerCase()).sort().join();
        if (text(sumBreakdowns(own)) !== text(given)) await tx.purchaseOrderBreakdown.deleteMany({ where: { purchaseOrder: { styleId: id } } });
      }
      if (!rows) { await audit(tx, a, 'MERCH_BREAKDOWN', 'STYLE', id, null, { po: po!.poNumber, rows: given.map((r) => [r.color, r.size, r.qty]) }); return { colors: 0, rows: given.length }; }
      const keep = new Set(rows.map((r) => r.color)), gone = [...new Set(s.breakdowns.map((b) => b.color))].filter((c) => !keep.has(c));
      const used = gone.length ? await tx.productionEntry.findFirst({ where: { styleId: id, color: { in: gone } }, select: { color: true } }) : null;
      if (used) throw new BadRequestException(`${used.color} already has production entries and must stay`);
      await tx.styleBreakdown.deleteMany({ where: { styleId: id } });
      await tx.styleBreakdown.createMany({ data: rows.map((r) => ({ ...r, styleId: id })) });
      await tx.labDip.deleteMany({ where: { styleId: id, color: { in: gone }, status: 'NOT_STARTED' } });
      await audit(tx, a, 'MERCH_BREAKDOWN', 'STYLE', id, s.breakdowns.map((b) => [b.color, b.size, b.qty]), rows.map((r) => [r.color, r.size, r.qty]));
      // Trims of one garment colour follow the pieces of that colour.
      const perColour = (s.trimsChecklist?.lines ?? []).filter((l) => l.forColour && l.orderStatus !== 'ORDERED');
      for (const l of perColour) await tx.trimsChecklistLine.update({ where: { id: l.id }, data: { requiredQty: checklistNeed(l, s.quantity, rows) } });
      if (perColour.length && s.trimsChecklist?.status === 'READY') await sendToStore(tx, a, s.orderId);
      return { colors: keep.size, rows: rows.length };
    });
  }

  @Get('jobs/:styleId')
  async detail(@Param('styleId') styleId: string, @Req() req: any) {
    const a = actorOf(req);
    let s = await loadStyle(this.prisma, styleId);
    if (!s.merchSteps.length && a.roles.some((r) => [...MERCH_EDIT_ROLES, 'ADMIN'].includes(r))) {
      await this.prisma.$transaction((tx) => ensureWorkflow(tx, a, s));
      s = await loadStyle(this.prisma, styleId);
    }
    const store = await readStore(this.prisma, [s]);
    const done = await this.prisma.productionEntry.groupBy({ by: ['process'], where: { styleId }, _sum: { qty: true } }), made = Object.fromEntries(done.map((x) => [x.process, x._sum.qty || 0])), steps = stepsBy(stepMapOf(s.merchSteps), s.merchSteps.length > 0, made);
    const history = await this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: styleId }, orderBy: { createdAt: 'desc' }, take: 40, include: { user: { select: { name: true } } } });
    const cost = await this.prisma.costSheet.findUnique({ where: { entityType_entityId: { entityType: 'STYLE', entityId: styleId } } });
    const files = await this.prisma.jobFile.findMany({ where: { OR: [{ styleId }, { sampleStyle: { styleId } }] }, select: { id: true, kind: true, name: true, size: true }, orderBy: { createdAt: 'asc' } });
    const samples = await this.prisma.sampleOrderSheet.findMany({ where: { sampleStyle: { styleId } }, select: { id: true, sampleType: true, round: true, requiredDate: true, sentAt: true, sentQty: true, result: true, comments: true }, orderBy: { createdAt: 'asc' } });
    const g = (s.sourceMetadata as any)?.ganttPlan, own = ownsJob(a, s.order), money = seesMoney(a, s.order);
    if (!money) { const { pricePerItem: _p, fobPrice: _f, ...meta } = (s.sourceMetadata || {}) as any; s = { ...s, fob: null, sourceMetadata: meta }; }
    // Which forms the screen shows this user. The same rules are checked again on every save.
    const can: Record<string, boolean> = { ...Object.fromEntries(Object.entries(STEP_ROLES).map(([k, roles]) => [k, canAct(a.roles, roles) && (own || !OWNER_STEPS.includes(k))])), PLANNING: canAct(a.roles, PLANNING_ROLES), SKIP_PP: canAct(a.roles, ['MERCH_HEAD']), EDIT: own && canAct(a.roles, MERCH_EDIT_ROLES), PLAN_MEETING: canAct(a.roles, [...STEP_ROLES.PP_MEETING, ...STEP_ROLES.SIZE_SET, ...PLANNING_ROLES]), FILES: canAct(a.roles, ['TECHNICAL', 'SAMPLE', 'CAD', 'PLANNING', ...MERCH_ROLES]) };
    const preDepts = ((stepDataOf(s.merchSteps, 'FILE_HANDOVER').departments || []) as string[]).filter((d) => mayTick(a.roles, d));
    return {
      can: { ...can, PRE_PRODUCTION: can.PRE_PRODUCTION || preDepts.length > 0 }, preDepts,
      /** consumptions the T&A needs, each with its state */ consumptions: [['CAD', 'CAD consumption'], ['IE', 'IE bulletin'], ['THREAD', 'Thread consumption']].map(([key, name]) => ({ key, name, done: steps[key as Step] === 'DONE' })).concat(hasLace(s.sourceMetadata) ? [{ key: 'LACE', name: 'Lace consumption', done: !laceDue(s.sourceMetadata, stepDataOf(s.merchSteps, 'CAD')) }] : []), lace: hasLace(s.sourceMetadata),
      files, samples, line: g?.lineCode ? { name: [g.factoryName || g.factoryCode, g.floorName || g.floorCode, g.lineCode].filter(Boolean).join(' · '), start: g.startDate, finish: g.finishDate } : null,
      style: { ...s, trimsChecklist: s.trimsChecklist && { ...s.trimsChecklist, lines: s.trimsChecklist.lines.map(store.line) } }, trimsStore: store.job(s), steps, further: furtherLot(s.order.jobNo), jobStyles: await this.prisma.style.count({ where: { orderId: s.orderId } }), stage: stageBy(steps, made, s.quantity),
      // An approved T&A that came in with the job has its dates in the plan only.
      stepData: Object.fromEntries(s.merchSteps.map((r: { step: string; status: string; data: any }) => [r.step, r.step === 'TNA' && r.status === 'DONE' && !r.data?.rows ? { ...r.data, rows: rowsFromPlan((s.sourceMetadata as any)?.planning || {}) } : r.data] as [string, unknown])),
      labDip: labDipSummary(s.labDips), costSheet: cost ? { status: cost.status, fob: money ? cost.fob : null } : null,
      history: history.map((h) => ({ at: h.createdAt, by: h.user?.name || null, action: h.action })),
    };
  }

  // ---------- CAD / IE ----------
  @Post('jobs/:styleId/cad')
  async cad(@Param('styleId') id: string, @Body() dto: CadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.CAD, 'CAD consumption');
    return this.prisma.$transaction((tx) => saveCad(tx, a, id, dto));
  }

  @Post('jobs/:styleId/ie')
  async ie(@Param('styleId') id: string, @Body() dto: IeDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.IE, 'IE bulletin');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); await ensureWorkflow(tx, a, s);
      if (stepMapOf(await tx.merchStep.findMany({ where: { styleId: id } })).IE !== 'READY') throw new BadRequestException('IE bulletin is not due for this job');
      return finishIe(tx, a, id, dto);
    });
  }

  @Post('jobs/:styleId/thread')
  async thread(@Param('styleId') id: string, @Body() dto: ThreadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.THREAD, 'Thread consumption');
    if (!dto.lines.length || dto.lines.some((l) => !l.name || !(num(l.metersPerPc) > 0))) throw new BadRequestException('Every thread line needs a name and metres per piece above 0');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).THREAD !== 'READY') throw new BadRequestException('Thread consumption opens after the IE bulletin');
      return changeStep(tx, a, s, 'THREAD', 'DONE', { lines: dto.lines });
    });
  }

  // ---------- fabric order sheet ----------
  @Post('jobs/:styleId/fabric-sheet')
  async fabricSheet(@Param('styleId') id: string, @Body() dto: FabricSheetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.FABRIC_SHEET, 'Fabric order sheet');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (stepMapOf(s.merchSteps).FABRIC_SHEET !== 'READY') throw new BadRequestException('Fabric order sheet is not due (needs the CAD consumption first)');
      const colours: string[] = [...new Set<string>(s.breakdowns.map((b: { color: string }) => String(b.color)))];
      const missing = colours.filter((c) => !String(dto.colorCodes[c] || '').trim());
      if (missing.length) throw new BadRequestException(`Add the colour / code for: ${missing.join(', ')}`);
      const finishKg = num(stepDataOf(s.merchSteps, 'CAD').finishKg);
      await closeReturned(tx, id, 'fabric order sheet');
      // Reuse check: suggest left-over greige / finished fabric that matches this job before new knitting / dyeing
      const reuse = await styleReuse(tx, s);
      const res = await changeStep(tx, a, s, 'FABRIC_SHEET', 'SENT', { returned: null, colorCodes: dto.colorCodes, lossPct: dto.lossPct, instructions: dto.instructions || '', finishing: dto.finishing || [], finishKg, greyKg: greyFabricKg(finishKg, dto.lossPct), reuse, reuseHold: null });
      if (reuse.matchedLines) {
        await tx.task.create({ data: { title: `Check reuse fabric before approving fabric order sheet: ${s.order.jobNo} / ${s.styleNo} (${reuse.matchKg} kg matching)`, module: 'MERCH', entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: 'PLANNING' } });
      }
      return { ...(res as object), reuse };
    });
  }

  @Post('jobs/:styleId/fabric-sheet/approve')
  async approveFabric(@Param('styleId') id: string, @Req() req: any, @Body() dto?: QuotaReasonDto) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Fabric order sheet approval');
    const check = checkJob(await loadQuota(this.prisma), id);
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).FABRIC_SHEET !== 'SENT') throw new BadRequestException('No fabric order sheet is waiting for approval');
      if (!stepDataOf(s.merchSteps, 'FABRIC_SHEET').signedCopy) throw new BadRequestException('Record the signed physical fabric order sheet first (Planning approvals → Signed copy received)');
      if (stepDataOf(s.merchSteps, 'FABRIC_SHEET').reuseHold?.open) throw new BadRequestException('Reuse fabric check is on hold — record "Use stock" or "Not suitable" in Planning approvals first');
      // The first yes of Planning to an order: its sub-brand must have room, or there is a reason.
      return changeStep(tx, a, s, 'FABRIC_SHEET', 'DONE', { quota: passQuota(check, dto?.quotaReason, a) });
    });
  }

  // ---------- TNA (the merchandiser makes it from the ship date and takes it to Planning; Planning checks, corrects and approves) ----------
  /** With the merchandiser while it is due, with Planning once it is sent. */
  /** Until the job is released its T&A is open: an approved one goes back to "with Planning" and is approved again with the release (owner, 1 January 2027). */
  private async tnaReopen(tx: any, a: ReturnType<typeof actorOf>, s: Awaited<ReturnType<typeof loadStyle>>) {
    if (stepMapOf(s.merchSteps).TNA !== 'DONE' || stepDataOf(s.merchSteps, 'FABRIC_SHEET').release) return s;
    requireRole(a, PLANNING_ROLES, 'The T&A is with Planning. Changing it');
    await changeStep(tx, a, s, 'TNA', 'SENT');
    // the signed paper has the old dates: the new one is ticked at the release
    const { signedCopy: _, ...rest } = stepDataOf((await loadStyle(tx, s.id)).merchSteps, 'TNA');
    await tx.merchStep.update({ where: { styleId_step: { styleId: s.id, step: 'TNA' } }, data: { data: toJson(rest) } }); return loadStyle(tx, s.id);
  }
  private tnaDesk(a: ReturnType<typeof actorOf>, s: Awaited<ReturnType<typeof loadStyle>>) {
    const at = stepMapOf(s.merchSteps).TNA;
    if (at === 'SENT') requireRole(a, PLANNING_ROLES, 'The T&A is with Planning. Changing it');
    else if (at === 'READY') { requireRole(a, STEP_ROLES.TNA, 'T&A plan'); requireJobOwner(a, s.order); this.tnaReady(s); } else throw new BadRequestException(at === 'DONE' ? 'This T&A is already approved. Change the dates in the T&A screen, with a reason' : 'The T&A opens after the CAD consumption, the IE bulletin and the thread consumption');
  }
  private tnaReady(s: Awaited<ReturnType<typeof loadStyle>>) {
    const pending = tnaPending(stepMapOf(s.merchSteps), s.sourceMetadata, stepDataOf(s.merchSteps, 'CAD'));
    if (pending.length) throw new BadRequestException(`${pending.join(', ')} pending. The T&A needs every consumption`);
  }
  @Post('jobs/:styleId/tna/send')
  async tnaSend(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.TNA, 'TNA sheet');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (stepMapOf(s.merchSteps).TNA !== 'READY') throw new BadRequestException('TNA sheet is not due');
      this.tnaReady(s);
      if (!['SENT', 'DONE'].includes(stepMapOf(s.merchSteps).FABRIC_SHEET)) throw new BadRequestException('Send the fabric order sheet first');
      const rows = stepDataOf(s.merchSteps, 'TNA').rows;
      if (!rows) throw new BadRequestException('Make the T&A dates first');
      if (stepDataOf(s.merchSteps, 'FABRIC_SHEET').finishing?.length && !rows.aop) throw new BadRequestException(`Add the dates of ${stepDataOf(s.merchSteps, 'FABRIC_SHEET').finishing.join(', ')}`);
      await closeReturned(tx, id, 'TNA');
      return changeStep(tx, a, s, 'TNA', 'SENT', { returned: null });
    });
  }

  @Post('jobs/:styleId/tna/generate')
  async tnaGenerate(@Param('styleId') id: string, @Req() req: any, /** asked on Planning's approval page, as a person may hold both desks. "new": also approved dates are worked out again */ @Query('plan') plan?: string) {
    const a = actorOf(req);
    return this.prisma.$transaction(async (tx) => {
      let s = await loadStyle(tx, id); const st = stepMapOf(s.merchSteps), plans = !!plan && canAct(a.roles, PLANNING_ROLES);
      // Planning makes the T&A itself as soon as the fabric order sheet is with it. A consumption that is not there yet stops the approval, not the dates (owner, 30 December 2026).
      if (plans && !['SENT', 'DONE'].includes(st.TNA) && ['SENT', 'DONE'].includes(st.FABRIC_SHEET)) { await changeStep(tx, a, s, 'TNA', 'SENT', { returned: null }); s = await loadStyle(tx, id); }
      s = await this.tnaReopen(tx, a, s); this.tnaDesk(a, s); await readLead(tx);
      const holidays = ((await new PlanningController(this.prisma).capacityPolicies()) as any).holidays || [], { meta, planning } = draftPlan(s, undefined, a, holidays, plans, plan === 'new'), rows = rowsFromPlan(planning);
      await tx.style.update({ where: { id }, data: { sourceMetadata: toJson({ ...meta, planning }) } });
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'TNA' } }, data: { data: toJson({ ...stepDataOf(s.merchSteps, 'TNA'), rows, generatedAt: new Date() }) } });
      await audit(tx, a, 'MERCH_TNA_GENERATED', 'STYLE', id, null, rows);
      return { rows };
    });
  }

  @Put('jobs/:styleId/tna')
  async tnaEdit(@Param('styleId') id: string, @Body() dto: TnaRowsDto, @Req() req: any) {
    const a = actorOf(req);
    for (const [k, r] of Object.entries(dto.rows)) {
      if (!TNA_FIELDS[k]) throw new BadRequestException(`Unknown activity ${k}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.s) || !/^\d{4}-\d{2}-\d{2}$/.test(r.e) || r.e < r.s) throw new BadRequestException(`Check the dates of ${k}: end must be on or after start`);
      if (TNA_FIELDS[k][0] === TNA_FIELDS[k][1] && r.s !== r.e) throw new BadRequestException(`${k} has one date`);
    }
    return this.prisma.$transaction(async (tx) => {
      const s = await this.tnaReopen(tx, a, await loadStyle(tx, id)); this.tnaDesk(a, s);
      const before = stepDataOf(s.merchSteps, 'TNA'), meta = (s.sourceMetadata || {}) as any;
      if (meta.planning?.taStatus === 'APPROVED' && stepMapOf(s.merchSteps).TNA !== 'SENT') throw new BadRequestException('This T&A is already approved. Change the dates in the T&A screen, with a reason');
      await tx.style.update({ where: { id }, data: { sourceMetadata: toJson({ ...meta, planning: { ...(meta.planning || {}), ...planFromRows(dto.rows), taStatus: 'DRAFT', taLastUpdatedAt: new Date(), taLastUpdatedByUserId: a.id, taLastUpdatedByName: a.name } }) } });
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'TNA' } }, data: { data: toJson({ ...before, rows: dto.rows }) } });
      await audit(tx, a, 'MERCH_TNA_EDITED', 'STYLE', id, before.rows, dto.rows);
      return { rows: dto.rows };
    });
  }

  @Post('jobs/:styleId/tna/approve')
  async tnaApprove(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'TNA approval');
    const done = await this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).TNA !== 'SENT') throw new BadRequestException('No TNA is waiting for approval');
      if (stepMapOf(s.merchSteps).FABRIC_SHEET !== 'DONE') throw new BadRequestException('Approve the fabric order sheet first');
      if (!stepDataOf(s.merchSteps, 'TNA').rows) throw new BadRequestException('Generate the TNA dates first');
      this.tnaReady(s);
      if (!stepDataOf(s.merchSteps, 'TNA').signedCopy) throw new BadRequestException('Record the signed physical TNA first (Planning approvals → Signed copy received)');
      const meta = (s.sourceMetadata || {}) as any, before = meta.planning || {}, now = new Date().toISOString();
      const res = await changeStep(tx, a, s, 'TNA', 'DONE');
      // Knitting may have the fabric already: its last day comes with this T&A.
      const knit = stepDataOf(s.merchSteps, 'FABRIC_SHEET').release?.knitJobId, end = day(stepDataOf(s.merchSteps, 'TNA').rows?.knit?.e);
      if (knit && end) { await tx.knitJob.updateMany({ where: { id: knit, taClose: null }, data: { taClose: new Date(end) } }); await tx.knitLine.updateMany({ where: { jobId: knit, taClose: null }, data: { taClose: new Date(end) } }); }
      if (before.taStatus !== 'APPROVED') {
        const planning = { ...before, taStatus: 'APPROVED', taVersion: Number(before.taVersion || 1), baselinePlan: before.baselinePlan || planFromRows(rowsFromPlan(before)), taPlanDate: before.taPlanDate || now, taApprovedAt: now, taApprovedByUserId: a.id, taApprovedByName: a.name };
        await tx.style.update({ where: { id }, data: { sourceMetadata: toJson({ ...meta, planning }) } });
        await createSectionTasks(tx, { id: s.orderId, jobNo: s.order.jobNo }, s, planning);
      }
      return { ...res, orderId: s.orderId };
    });
    // The approved T&A gets a sewing line, floor and factory; Planning changes them on the Gantt.
    // The approval is already saved, so a failure here must not look like a failed approval: the job shows "no sewing line" and the Gantt can load it again.
    await new PlanningController(this.prisma).autoLoadGanttForOrder(done.orderId, { id: a.id, name: a.name }).catch((e) => new Logger('TnaApprove').error(`Sewing line for order ${done.orderId}: ${e?.message}`));
    return done;
  }

  @Put('jobs/:styleId/descriptions')
  async descriptions(@Param('styleId') id: string, @Body() dto: DescriptionsDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Item and print/emb description');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      const after = await tx.style.update({ where: { id }, data: { planningItemDesc: dto.itemDescription ?? s.planningItemDesc, printEmbDesc: garmentOf(s.sourceMetadata) ? s.printEmbDesc : dto.printEmbDescription ?? s.printEmbDesc } });
      await audit(tx, a, 'MERCH_DESCRIPTIONS', 'STYLE', id, { item: s.planningItemDesc, pe: s.printEmbDesc }, { item: after.planningItemDesc, pe: after.printEmbDesc });
      return { itemDescription: after.planningItemDesc, printEmbDescription: after.printEmbDesc };
    });
  }

  /** For a buyer or a repeat order that needs no PP sample. */
  @Post('jobs/:styleId/pp-sample/waive')
  async waivePp(@Param('styleId') id: string, @Body() dto: WaiveDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['MERCH_HEAD'], 'Skipping the PP sample');
    if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).PP_SAMPLE !== 'READY') throw new BadRequestException('The PP sample is not open for this job');
      return changeStep(tx, a, s, 'PP_SAMPLE', 'DONE', { waived: dto.reason.trim() });
    });
  }

  // ---------- handover → pre-production → size set → PP meeting ----------
  @Post('jobs/:styleId/file-handover')
  async handover(@Param('styleId') id: string, @Body() dto: HandoverDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.FILE_HANDOVER, 'File handover');
    if (!dto.departments.length) throw new BadRequestException('Select at least one department');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (stepMapOf(s.merchSteps).FILE_HANDOVER !== 'READY') throw new BadRequestException('File handover opens after the fabric order sheet, the TNA and the PP sample are approved');
      const missing = handoverMissing({ further: furtherLot(s.order.jobNo), printEmbType: s.printEmbType, comments: stepDataOf(s.merchSteps, 'PP_SAMPLE').comments }, dto.documents, !!dto.commentsDone);
      if (missing) throw new BadRequestException(missing);
      return changeStep(tx, a, s, 'FILE_HANDOVER', 'DONE', { departments: dto.departments, documents: dto.documents, commentsDone: !!dto.commentsDone, at: new Date() });
    });
  }

  @Post('jobs/:styleId/pre-production')
  async preProduction(@Param('styleId') id: string, @Body() dto: PreProductionDto, @Req() req: any) {
    const a = actorOf(req), mine = (d: string) => mayTick(a.roles, d);
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).PRE_PRODUCTION !== 'READY') throw new BadRequestException('Pre-production is not open for this job');
      const depts: string[] = stepDataOf(s.merchSteps, 'FILE_HANDOVER').departments || [];
      if (!depts.some(mine)) requireRole(a, STEP_ROLES.PRE_PRODUCTION, 'Pre-production update');
      const was = stepDataOf(s.merchSteps, 'PRE_PRODUCTION').done || {}, done = Object.fromEntries(depts.map((d) => [d, mine(d) && dto.done[d] !== undefined ? !!dto.done[d] : !!was[d]]));
      const all = depts.length > 0 && depts.every((d) => done[d]);
      if (!all) {
        await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'PRE_PRODUCTION' } }, data: { data: toJson({ done }) } });
        await audit(tx, a, 'MERCH_PRE_PRODUCTION_PROGRESS', 'STYLE', id, null, done);
        return { done, complete: false };
      }
      return { ...(await changeStep(tx, a, s, 'PRE_PRODUCTION', 'DONE', { done })), complete: true };
    });
  }

  // ---------- merchandiser fields, lab dip ----------
  @Patch('jobs/:styleId/fields')
  async fields(@Param('styleId') id: string, @Body() dto: MerchFieldsDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Job update');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      const data: any = {};
      if (dto.printEmbType !== undefined && dto.printEmbType !== s.printEmbType && garmentOf(s.sourceMetadata)) throw new BadRequestException('Planning has entered print and embroidery by part. Ask Planning to change it');
      if (dto.printEmbType !== undefined) data.printEmbType = dto.printEmbType;
      if (dto.fob !== undefined) data.fob = dto.fob;
      if (dto.packingListStatus !== undefined) data.packingListStatus = dto.packingListStatus;
      if (dto.imageUrl !== undefined) data.imageUrl = dto.imageUrl;
      if (dto.lace !== undefined) data.sourceMetadata = toJson({ ...((s.sourceMetadata || {}) as object), lace: dto.lace });
      const after = await tx.style.update({ where: { id }, data });
      // CAD had finished without lace: its work comes back for the lace consumption, and goes again when the tick is taken off.
      if (dto.lace !== undefined && dto.lace !== hasLace(s.sourceMetadata) && stepMapOf(s.merchSteps).CAD === 'DONE') {
        const title = `${RECHECK}: ${s.order.jobNo} / ${s.styleNo}, lace`, open = { module: 'CAD', entityId: id, title, status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[] } };
        await tx.task.updateMany({ where: open, data: { status: 'CANCELLED' } });
        if (dto.lace && laceDue({ lace: true }, stepDataOf(s.merchSteps, 'CAD'))) await tx.task.create({ data: { title, module: 'CAD', entityType: 'STYLE', entityId: id, orderId: s.orderId, ownerRoleCode: 'CAD', priority: 'HIGH' } });
      }
      const { sourceMetadata: _meta, ...changed } = data;
      await audit(tx, a, 'MERCH_FIELDS', 'STYLE', id, { lace: hasLace(s.sourceMetadata), printEmbType: s.printEmbType, fob: s.fob, packingListStatus: s.packingListStatus }, { ...changed, ...(dto.lace !== undefined ? { lace: dto.lace } : {}) });
      return { printEmbType: after.printEmbType, fob: after.fob, packingListStatus: after.packingListStatus, imageUrl: after.imageUrl, lace: hasLace(after.sourceMetadata) };
    });
  }

  @Patch('jobs/:styleId/lab-dips/:color')
  async labDip(@Param('styleId') id: string, @Param('color') color: string, @Body() dto: LabDipDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Lab dip update');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (!s.breakdowns.some((b) => b.color === color)) throw new BadRequestException(`Colour ${color} is not in this job`);
      const cur = s.labDips.find((l) => l.color === color);
      const rounds = (cur?.rounds || 0) + (dto.status === 'SUBMITTED' ? 1 : 0);
      const after = await tx.labDip.upsert({ where: { styleId_color: { styleId: id, color } }, update: { status: dto.status, rounds }, create: { styleId: id, color, status: dto.status, rounds } });
      await audit(tx, a, 'MERCH_LAB_DIP', 'STYLE', id, cur ? { color, status: cur.status } : null, { color, status: dto.status, rounds });
      return after;
    });
  }

  // ---------- trims & accessories checklist ----------
  @Put('jobs/:styleId/checklist')
  async saveChecklist(@Param('styleId') id: string, @Body() dto: ChecklistDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims & accessories checklist');
    if (dto.lines.some((l) => !String(l.name || '').trim() || !(num(l.perPc) >= 0))) throw new BadRequestException('Every line needs an item name and a per-piece quantity');
    if (dto.lines.some((l) => num(l.wastePct) < 0 || num(l.requiredQty) < 0)) throw new BadRequestException('Quantities cannot be negative');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      const colours = new Set(s.breakdowns.map((b) => b.color)), strange = dto.lines.find((l) => l.forColour && !colours.has(l.forColour));
      if (strange) throw new BadRequestException(`${strange.name}: the job has no colour ${strange.forColour}`);
      const cl = s.trimsChecklist, text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;
      const store = await readStore(tx, [s]), sentBack = store.job(s)?.status === 'REVIEW_REQUESTED';
      if (!sentBack && cl?.lines.some((l) => l.orderStatus === 'ORDERED')) throw new BadRequestException('Some items are already ordered. Change those lines from the ordering screen.');
      const old = new Map((cl?.lines ?? []).map((l) => [l.id, l])), again = dto.lines.flatMap((l) => (l.id && old.has(l.id) ? [l.id] : [])), kept = new Set(again);
      if (kept.size !== again.length) throw new BadRequestException('An item is listed twice');
      const received = [...old.values()].find((l) => !kept.has(l.id) && store.line(l).receivedQty > 0);
      if (received) throw new BadRequestException(`The store has already received ${received.name}. It cannot be removed.`);
      const checklist = cl || (await tx.trimsChecklist.create({ data: { styleId: id } }));
      await tx.trimsChecklistLine.deleteMany({ where: { checklistId: checklist.id, id: { notIn: [...kept] } } });
      for (const [i, l] of dto.lines.entries()) {
        const own = { unit: l.unit || 'pcs', perPc: num(l.perPc), wastePct: num(l.wastePct), forColour: l.forColour || null };
        const data = { ...own, sortNo: i + 1, name: l.name.trim().slice(0, 180), colour: text(l.colour, 100), size: text(l.size, 100), spec: text(l.spec, 200), supplier: text(l.supplier, 180), imported: l.imported === true, requiredQty: checklistNeed({ ...own, requiredQty: l.requiredQty }, s.quantity, s.breakdowns) };
        // A line keeps its id, so what the store has for it stays with it.
        if (l.id && kept.has(l.id)) await tx.trimsChecklistLine.update({ where: { id: l.id }, data });
        else await tx.trimsChecklistLine.create({ data: { ...data, checklistId: checklist.id } });
      }
      await tx.trimsChecklist.update({ where: { id: checklist.id }, data: { status: 'DRAFT' } });
      if (cl?.status === 'SUBMITTED') await closeTasks(tx, id, [CHECKLIST_TITLE], 'CANCELLED'); // taken back from Planning
      await audit(tx, a, 'MERCH_CHECKLIST_SAVED', 'STYLE', id, cl?.lines.length ?? 0, dto.lines.length);
      return tx.trimsChecklist.findUnique({ where: { id: checklist.id }, include: { lines: { orderBy: { sortNo: 'asc' } } } });
    });
  }

  /** To Planning. The store gets the list when Planning has approved it (planning-approvals). */
  @Post('jobs/:styleId/checklist/submit')
  async submitChecklist(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims & accessories checklist');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (!s.trimsChecklist?.lines.length) throw new BadRequestException('Add the checklist items first');
      if (s.trimsChecklist.status !== 'DRAFT') throw new BadRequestException(s.trimsChecklist.status === 'SUBMITTED' ? 'The checklist is already with Planning' : 'The checklist is already approved');
      await tx.trimsChecklist.update({ where: { id: s.trimsChecklist.id }, data: { status: 'SUBMITTED', submittedAt: new Date(), returnNote: null } });
      await closeReturned(tx, id, 'trims checklist');
      await openTask(tx, s, CHECKLIST_TITLE, 'PLANNING');
      await audit(tx, a, 'MERCH_CHECKLIST_SUBMITTED', 'STYLE', id, s.trimsChecklist.status, 'SUBMITTED');
      return { status: 'SUBMITTED' };
    });
  }

  @Post('jobs/:styleId/checklist/order-all')
  async orderAll(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims ordering');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (s.trimsChecklist?.status !== 'READY') throw new BadRequestException('Planning has not approved the checklist yet');
      const r = await tx.trimsChecklistLine.updateMany({ where: { checklistId: s.trimsChecklist.id, orderStatus: 'NOT_ORDERED' }, data: { orderStatus: 'ORDERED', orderedAt: new Date() } });
      await audit(tx, a, 'MERCH_TRIMS_ORDER_ALL', 'STYLE', id, null, { lines: r.count });
      return { ordered: r.count };
    });
  }

  @Patch('checklist-lines/:lineId/order')
  async lineOrder(@Param('lineId') lineId: string, @Body() dto: LineOrderDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims ordering');
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.trimsChecklistLine.findUnique({ where: { id: lineId }, include: { checklist: { include: { style: { include: { order: true } } } } } });
      if (!line) throw new BadRequestException('Checklist line not found');
      requireJobOwner(a, line.checklist.style.order);
      if (line.checklist.status !== 'READY') throw new BadRequestException('Planning has not approved the checklist yet');
      if (dto.status === 'NOT_ORDERED' && await tx.trimsItem.count({ where: { checklistLineId: lineId, receivedQty: { gt: 0 } } })) throw new BadRequestException('The store has already received this item; it cannot be set back to not ordered');
      const after = await tx.trimsChecklistLine.update({ where: { id: lineId }, data: { orderStatus: dto.status, orderedAt: dto.status === 'ORDERED' ? new Date() : null } });
      await audit(tx, a, 'MERCH_TRIMS_ORDER', 'STYLE', line.checklist.styleId, { line: line.name, status: line.orderStatus }, { line: line.name, status: dto.status });
      return after;
    });
  }

  // ---------- order value: the admin and the management see all, a merchandiser the jobs that are theirs ----------
  @Get('order-value')
  async orderValue(@Req() req: any, @Query('month') month?: string, @Query('buyer') buyer?: string, @Query('merchandiserId') merchandiserId?: string) {
    const a = actorOf(req), all = a.roles.includes('ADMIN') || a.roles.includes('MANAGEMENT');
    requireRole(a, ['MANAGEMENT', ...MERCH_ROLES], 'Order value');
    const styles = await this.prisma.style.findMany({
      where: { AND: [all ? {} : { order: ownJobs(a) }, buyer ? { order: { buyer: { name: buyer } } } : {}, merchandiserId ? { order: { merchandiserId } } : {}] },
      select: { id: true, styleNo: true, quantity: true, fob: true, sourceMetadata: true, itemDescription: true, order: { select: { jobNo: true, merchandiserId: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } },
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(styles.map((s) => s.order.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } });
    const uname = new Map(users.map((u) => [u.id, u.name]));
    const rows = styles.map((s) => {
      const fob = fobOf(s);
      const ship = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      return { styleId: s.id, jobNo: s.order.jobNo, styleNo: s.styleNo, buyer: s.order.buyer.name, merchandiser: s.order.merchandiserId ? uname.get(s.order.merchandiserId) || null : null, qty: s.quantity, fob, value: fob != null ? fob * s.quantity : null, shipMonth: ship ? ship.slice(0, 7) : null };
    }).filter((r) => !month || r.shipMonth === month);
    const group = (key: 'shipMonth' | 'merchandiser' | 'buyer') => {
      const m = new Map<string, { key: string; value: number; qty: number; jobs: number }>();
      for (const r of rows) { if (r.value == null) continue; const k = r[key] || 'Not set'; const g = m.get(k) || { key: k, value: 0, qty: 0, jobs: 0 }; g.value += r.value; g.qty += r.qty; g.jobs++; m.set(k, g); }
      return [...m.values()].sort((x, y) => (key === 'shipMonth' ? x.key.localeCompare(y.key) : y.value - x.value));
    };
    const withValue = rows.filter((r) => r.value != null);
    const totalValue = withValue.reduce((s, r) => s + (r.value || 0), 0), valuedQty = withValue.reduce((s, r) => s + r.qty, 0);
    return {
      totals: { orderValue: Math.round(totalValue * 100) / 100, orderQty: rows.reduce((s, r) => s + r.qty, 0), averageFob: valuedQty ? Math.round((totalValue / valuedQty) * 100) / 100 : 0, jobs: rows.length, jobsWithoutFob: rows.length - withValue.length },
      byMonth: group('shipMonth'), byMerchandiser: group('merchandiser'), byBuyer: group('buyer'), rows,
    };
  }
}
