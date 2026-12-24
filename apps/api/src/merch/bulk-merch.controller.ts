import { BadRequestException, Body, Controller, Get, Logger, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { styleReuse } from '../reuse/reuse.controller';
import { actorOf, audit, changeStep, ensureWorkflow, loadStyle, ownsJob, requireJobOwner, requireRole, stepDataOf, stepMapOf, toJson } from './merch.common';
import { sumBreakdowns } from '../order.rules';
import { isDay } from '../production/production.rules';
import { PlanningController, createSectionTasks } from '../planning';
import { draftPlan, finishCad, finishIe, planFromRows, rowsFromPlan, TNA_FIELDS } from './tna.link';
import { readStore, sendToStore } from '../trims/trims.link';
import { checklistInHouse, cleanBreakdown, checklistRequiredQty, finishFabricKg, handoverMissing, sizeSetChecks, greyFabricKg, labDipSummary, LAB_DIP_STATUS, MERCH_EDIT_ROLES, MERCH_ROLES, PLANNING_ROLES, stage, Step, STEP_ROLES, STEP_TASK_TITLE, canAct, OWNER_STEPS } from './merch.rules';

// ---------- DTOs ----------
/** Extra fabric finishing after dyeing. Planning gives these their own dates. */
export const FABRIC_PROCESSES = ['AOP', 'Peach Finish', 'Brush'] as const;
export const FILE_KINDS = ['MEASUREMENT', 'ARTWORK'] as const;
class CadDto { @IsArray() parts!: Array<{ part: string; fabric?: string; gsm?: number; comp?: string; consKgDz: number }>; }
class IeDto { @Type(() => Number) @IsNumber() @Min(0.01) smv!: number; @IsOptional() @Type(() => Number) @IsNumber() operations?: number; @IsOptional() @Type(() => Number) @IsNumber() machines?: number; @IsOptional() @IsBoolean() sampleCollected?: boolean; }
class ThreadDto { @IsArray() lines!: Array<{ name: string; metersPerPc: number }>; }
class FabricSheetDto { @IsObject() colorCodes!: Record<string, string>; @Type(() => Number) @IsNumber() @Min(0) @Max(60) lossPct!: number; @IsOptional() @IsArray() @IsIn(FABRIC_PROCESSES as unknown as string[], { each: true }) finishing?: string[]; @IsOptional() @IsString() @MaxLength(500) instructions?: string; }
class TnaRowsDto { @IsObject() rows!: Record<string, { s: string; e: string; d?: number }>; }
class DescriptionsDto { @IsOptional() @IsString() @MaxLength(300) itemDescription?: string; @IsOptional() @IsString() @MaxLength(300) printEmbDescription?: string; }
class HandoverDto { @IsArray() departments!: string[]; @IsArray() @IsString({ each: true }) documents!: string[]; @IsOptional() @IsBoolean() commentsDone?: boolean; }
class PreProductionDto { @IsObject() done!: Record<string, boolean>; }
class SizeSetDto { @IsObject() checks!: Record<string, boolean>; @IsOptional() @IsString() @MaxLength(2000) note?: string; }
class WaiveDto { @IsString() @MaxLength(300) reason!: string; }
class PpMeetingDto { @IsString() date!: string; @IsOptional() @IsString() time?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; }
class LabDipDto { @IsIn(LAB_DIP_STATUS as unknown as string[]) status!: string; }
class MerchFieldsDto {
  @IsOptional() @IsIn(['None', 'Print', 'Embroidery', 'Print + Embroidery']) printEmbType?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) fob?: number;
  @IsOptional() @IsIn(['NOT_STARTED', 'PREPARED', 'SENT_TO_BUYER']) packingListStatus?: string;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
}
class AssignDto { @IsArray() @ArrayNotEmpty() @IsString({ each: true }) styleIds!: string[]; @IsString() merchandiserId!: string; }
class BreakdownDto { @IsArray() @ArrayMaxSize(1000) rows!: Array<{ color: string; colorCode?: string; size: string; qty: number }>; /** colour and size of one PO instead of the whole job */ @IsOptional() @IsString() poId?: string; }
class ChecklistDto { @IsArray() lines!: Array<{ id?: string; name: string; spec?: string; unit?: string; perPc: number; wastePct?: number }>; }
class LineOrderDto { @IsIn(['NOT_ORDERED', 'ORDERED']) status!: string; }

/** When the merchandiser sends a returned document again, the 'Returned by Planning' task is done. */
const closeReturned = (tx: any, styleId: string, doc: string) => tx.task.updateMany({ where: { module: 'MERCH', entityId: styleId, title: { startsWith: `Returned by Planning (${doc})` }, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** The merchandiser's FOB, else the price that came with the order entry or the import. */
const fobOf = (s: { fob: unknown; sourceMetadata: unknown }) => { const m = (s.sourceMetadata || {}) as any; return s.fob != null ? num(s.fob) : num(m.pricePerItem) || num(m.fobPrice) || null; };
const num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };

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
    if (buyer) where.AND.push({ order: { buyer: { name: buyer } } });
    if (q) where.AND.push({ OR: [{ styleNo: { contains: q, mode: 'insensitive' } }, { order: { jobNo: { contains: q, mode: 'insensitive' } } }] });
    const rows = await this.prisma.style.findMany({
      where, orderBy: { order: { createdAt: 'desc' } },
      include: { order: { include: { buyer: true } }, breakdowns: { select: { color: true, qty: true } }, merchSteps: { select: { step: true, status: true } }, labDips: { select: { status: true } }, purchaseOrders: { select: { poNumber: true, ccd: true, shipmentDate: true } }, trimsChecklist: { select: { status: true, lines: { select: { id: true, orderStatus: true, requiredQty: true, receivedQty: true } } } } },
    });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((s) => s.order.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const [store, sent] = await Promise.all([readStore(this.prisma, rows), this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SHIP' }, _sum: { qty: true } })]);
    const shipped = new Map(sent.map((x) => [x.styleId, x._sum.qty || 0]));
    const out = rows.map((s) => {
      const steps = stepMapOf(s.merchSteps);
      const ship = s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null;
      const trims = s.trimsChecklist ? checklistInHouse(s.trimsChecklist.lines.map(store.line).map((l) => ({ orderStatus: l.orderStatus, requiredQty: num(l.requiredQty), receivedQty: l.receivedQty }))) : null;
      const fob = fobOf(s);
      return {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, qty: s.quantity, merchandiserId: s.order.merchandiserId, merchandiser: s.order.merchandiserId ? people.get(s.order.merchandiserId) || null : null,
        mine: s.order.merchandiserId ? s.order.merchandiserId === a.id : isMerch && s.order.createdById === a.id, colors: new Set(s.breakdowns.map((b) => b.color)).size, sized: s.breakdowns.reduce((n, b) => n + b.qty, 0), pos: s.purchaseOrders.map((p) => p.poNumber), shipped: shipped.get(s.id) || 0, enteredOn: ymd(new Date(s.order.createdAt.getTime() + 6 * 3600_000)), steps, stage: stage(steps), labDip: labDipSummary(s.labDips), checklist: s.trimsChecklist?.status || 'NOT_STARTED', trims, trimsStore: store.job(s), shipDate: ship,
        fob, orderValue: fob != null ? Math.round(fob * s.quantity * 100) / 100 : null, printEmbType: s.printEmbType, printEmbDesc: s.printEmbDesc, itemDescription: s.planningItemDesc, packingList: s.packingListStatus,
      };
    }).filter((r) => (!stageF || r.stage === stageF) && (!month || (r.shipDate || '').slice(0, 7) === month));
    if (all === '1') return { total: out.length, page: 1, pageSize: out.length, rows: out }; // the grid filters and sorts all rows itself
    const size = 50, p = Math.max(1, parseInt(page, 10) || 1);
    return { total: out.length, page: p, pageSize: size, rows: out.slice((p - 1) * size, p * size) };
  }

  /** Who can be given a job, and whether this user may give it. */
  @Get('merchandisers')
  async merchandisers(@Req() req: any) {
    const users = await this.prisma.user.findMany({ where: { active: true, roles: { some: { role: { code: { in: MERCH_EDIT_ROLES } } } } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return { users, canAssign: canAct(actorOf(req).roles, ['MERCH_HEAD']), canEdit: canAct(actorOf(req).roles, MERCH_EDIT_ROLES) };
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
      return { colors: keep.size, rows: rows.length };
    });
  }

  /** The technical department's list: every job from file handover to PP meeting, with its planned dates. Finished jobs stay for 60 days. */
  @Get('technical')
  async technical() {
    const since = new Date(Date.now() - 60 * 86400_000);
    const rows = await this.prisma.style.findMany({
      where: { AND: [{ merchSteps: { some: { step: 'FILE_HANDOVER', status: { in: ['READY', 'DONE'] } } } }, { NOT: { merchSteps: { some: { step: 'PP_MEETING', status: 'DONE', doneAt: { lt: since } } } } }] },
      include: { order: { include: { buyer: true } }, merchSteps: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, jobFiles: { where: { kind: 'SIZE_SET' }, select: { id: true } } }, take: 2000,
    });
    return rows.map((s) => {
      const steps = stepMapOf(s.merchSteps), data = (k: Step) => stepDataOf(s.merchSteps, k), plan = data('TNA').rows || {}, g = (s.sourceMetadata as any)?.ganttPlan || {};
      const checks = sizeSetChecks(s.printEmbType), done = data('SIZE_SET').checks || {}, meeting = data('PP_MEETING');
      return {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, qty: s.quantity, printEmb: s.printEmbType || 'None',
        shipDate: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, steps, stage: stage(steps),
        handedOverAt: ymd(s.merchSteps.find((m) => m.step === 'FILE_HANDOVER')?.doneAt), sizeDue: plan.size?.s || null, ppDue: plan.pp?.s || null,
        checksDone: steps.SIZE_SET === 'DONE' ? checks.length : checks.filter((k) => done[k]).length, checks: checks.length, nextCheck: steps.SIZE_SET === 'READY' ? checks.find((k) => !done[k]) || 'Report' : null, reports: s.jobFiles.length,
        meeting: steps.PP_MEETING === 'DONE' ? { date: meeting.date, time: meeting.time, held: true } : meeting.planned ? { ...meeting.planned, held: false } : null,
        line: g.lineCode || null, sewingStart: g.startDate ? String(g.startDate).slice(0, 10) : null,
      };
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
    const steps = stepMapOf(s.merchSteps);
    const history = await this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: styleId }, orderBy: { createdAt: 'desc' }, take: 40, include: { user: { select: { name: true } } } });
    const cost = await this.prisma.costSheet.findUnique({ where: { entityType_entityId: { entityType: 'STYLE', entityId: styleId } } });
    const files = await this.prisma.jobFile.findMany({ where: { OR: [{ styleId }, { sampleStyle: { styleId } }] }, select: { id: true, kind: true, name: true, size: true }, orderBy: { createdAt: 'asc' } });
    const g = (s.sourceMetadata as any)?.ganttPlan, own = ownsJob(a, s.order);
    // Which forms the screen shows this user. The same rules are checked again on every save.
    const can = { ...Object.fromEntries(Object.entries(STEP_ROLES).map(([k, roles]) => [k, canAct(a.roles, roles) && (own || !OWNER_STEPS.includes(k))])), PLANNING: canAct(a.roles, PLANNING_ROLES), SKIP_PP: canAct(a.roles, ['MERCH_HEAD']), EDIT: own && canAct(a.roles, MERCH_EDIT_ROLES), PLAN_MEETING: canAct(a.roles, [...STEP_ROLES.PP_MEETING, ...STEP_ROLES.SIZE_SET, ...PLANNING_ROLES]), FILES: canAct(a.roles, ['SAMPLE', 'CAD', 'PLANNING', ...MERCH_ROLES]) };
    return {
      can,
      files, sizeSetChecks: sizeSetChecks(s.printEmbType), line: g?.lineCode ? { name: [g.factoryName || g.factoryCode, g.floorName || g.floorCode, g.lineCode].filter(Boolean).join(' · '), start: g.startDate, finish: g.finishDate } : null,
      style: { ...s, trimsChecklist: s.trimsChecklist && { ...s.trimsChecklist, lines: s.trimsChecklist.lines.map(store.line) } }, trimsStore: store.job(s), steps, stage: stage(steps),
      stepData: Object.fromEntries(s.merchSteps.map((r: { step: string; data: unknown }) => [r.step, r.data] as [string, unknown])),
      labDip: labDipSummary(s.labDips), costSheet: cost ? { status: cost.status, fob: cost.fob } : null,
      history: history.map((h) => ({ at: h.createdAt, by: h.user?.name || null, action: h.action })),
    };
  }

  // ---------- CAD / IE ----------
  @Post('jobs/:styleId/cad')
  async cad(@Param('styleId') id: string, @Body() dto: CadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.CAD, 'CAD consumption');
    if (!dto.parts.length || dto.parts.some((p) => !p.part || !(num(p.consKgDz) > 0))) throw new BadRequestException('Every part needs a name and consumption (kg / dozen) above 0');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); await ensureWorkflow(tx, a, s);
      if (stepMapOf(await tx.merchStep.findMany({ where: { styleId: id } })).CAD !== 'READY') throw new BadRequestException('CAD consumption is not due for this job');
      const finishKg = finishFabricKg(dto.parts, s.quantity);
      return finishCad(tx, a, id, dto.parts, finishKg);
    });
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
  async approveFabric(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Fabric order sheet approval');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).FABRIC_SHEET !== 'SENT') throw new BadRequestException('No fabric order sheet is waiting for approval');
      if (!stepDataOf(s.merchSteps, 'FABRIC_SHEET').signedCopy) throw new BadRequestException('Record the signed physical fabric order sheet first (Planning approvals → Signed copy received)');
      if (stepDataOf(s.merchSteps, 'FABRIC_SHEET').reuseHold?.open) throw new BadRequestException('Reuse fabric check is on hold — record "Use stock" or "Not suitable" in Planning approvals first');
      return changeStep(tx, a, s, 'FABRIC_SHEET', 'DONE');
    });
  }

  // ---------- TNA (one step: merchandiser sends, Planning generates and approves) ----------
  @Post('jobs/:styleId/tna/send')
  async tnaSend(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.TNA, 'TNA sheet');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (stepMapOf(s.merchSteps).TNA !== 'READY') throw new BadRequestException('TNA sheet is not due');
      await closeReturned(tx, id, 'TNA');
      const res = await changeStep(tx, a, s, 'TNA', 'SENT', { returned: null });
      await tx.task.create({ data: { title: `${STEP_TASK_TITLE.TNA}: ${s.order.jobNo} / ${s.styleNo}`, module: 'MERCH', entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: 'PLANNING' } });
      return res;
    });
  }

  @Post('jobs/:styleId/tna/generate')
  async tnaGenerate(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'TNA generation');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).TNA !== 'SENT') throw new BadRequestException('No TNA sheet is waiting for Planning');
      const { meta, planning } = draftPlan(s, stepDataOf(s.merchSteps, 'FABRIC_SHEET').finishing, a), rows = rowsFromPlan(planning);
      await tx.style.update({ where: { id }, data: { sourceMetadata: toJson({ ...meta, planning }) } });
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'TNA' } }, data: { data: toJson({ ...stepDataOf(s.merchSteps, 'TNA'), rows, generatedAt: new Date() }) } });
      await audit(tx, a, 'MERCH_TNA_GENERATED', 'STYLE', id, null, rows);
      return { rows };
    });
  }

  @Put('jobs/:styleId/tna')
  async tnaEdit(@Param('styleId') id: string, @Body() dto: TnaRowsDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'TNA edit');
    for (const [k, r] of Object.entries(dto.rows)) {
      if (!TNA_FIELDS[k]) throw new BadRequestException(`Unknown activity ${k}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.s) || !/^\d{4}-\d{2}-\d{2}$/.test(r.e) || r.e < r.s) throw new BadRequestException(`Check the dates of ${k}: end must be on or after start`);
      if (TNA_FIELDS[k][0] === TNA_FIELDS[k][1] && r.s !== r.e) throw new BadRequestException(`${k} has one date`);
    }
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).TNA !== 'SENT') throw new BadRequestException('TNA can be edited only while it is with Planning');
      const before = stepDataOf(s.merchSteps, 'TNA'), meta = (s.sourceMetadata || {}) as any;
      if (meta.planning?.taStatus === 'APPROVED') throw new BadRequestException('This T&A is already approved. Change the dates in the T&A screen, with a reason');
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
      if (!stepDataOf(s.merchSteps, 'TNA').signedCopy) throw new BadRequestException('Record the signed physical TNA first (Planning approvals → Signed copy received)');
      const meta = (s.sourceMetadata || {}) as any, before = meta.planning || {}, now = new Date().toISOString();
      const res = await changeStep(tx, a, s, 'TNA', 'DONE');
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
      const after = await tx.style.update({ where: { id }, data: { planningItemDesc: dto.itemDescription ?? s.planningItemDesc, printEmbDesc: dto.printEmbDescription ?? s.printEmbDesc } });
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
      const missing = handoverMissing({ printEmbType: s.printEmbType, comments: stepDataOf(s.merchSteps, 'PP_SAMPLE').comments }, dto.documents, !!dto.commentsDone);
      if (missing) throw new BadRequestException(missing);
      return changeStep(tx, a, s, 'FILE_HANDOVER', 'DONE', { departments: dto.departments, documents: dto.documents, commentsDone: !!dto.commentsDone, at: new Date() });
    });
  }

  @Post('jobs/:styleId/pre-production')
  async preProduction(@Param('styleId') id: string, @Body() dto: PreProductionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.PRE_PRODUCTION, 'Pre-production update');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).PRE_PRODUCTION !== 'READY') throw new BadRequestException('Pre-production is not open for this job');
      const depts: string[] = stepDataOf(s.merchSteps, 'FILE_HANDOVER').departments || [];
      const done = Object.fromEntries(depts.map((d) => [d, !!dto.done[d]]));
      const all = depts.length > 0 && depts.every((d) => done[d]);
      if (!all) {
        await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'PRE_PRODUCTION' } }, data: { data: toJson({ done }) } });
        await audit(tx, a, 'MERCH_PRE_PRODUCTION_PROGRESS', 'STYLE', id, null, done);
        return { done, complete: false };
      }
      return { ...(await changeStep(tx, a, s, 'PRE_PRODUCTION', 'DONE', { done })), complete: true };
    });
  }

  @Post('jobs/:styleId/size-set')
  async sizeSet(@Param('styleId') id: string, @Body() dto: SizeSetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.SIZE_SET, 'Size set');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).SIZE_SET !== 'READY') throw new BadRequestException('Size set opens after pre-production is finished');
      const checks = Object.fromEntries(sizeSetChecks(s.printEmbType).map((k) => [k, !!dto.checks[k]])), note = (dto.note || '').trim();
      if (!Object.values(checks).every(Boolean)) {
        await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'SIZE_SET' } }, data: { data: toJson({ checks, note }) } });
        await audit(tx, a, 'MERCH_SIZE_SET_PROGRESS', 'STYLE', id, null, checks);
        return { checks, complete: false };
      }
      if (!note) throw new BadRequestException('Write the size set report');
      return { ...(await changeStep(tx, a, s, 'SIZE_SET', 'DONE', { checks, note })), complete: true };
    });
  }

  /** Calls the meeting for a day. It is held when the merchandiser saves it. */
  @Put('jobs/:styleId/pp-meeting/plan')
  async planPpMeeting(@Param('styleId') id: string, @Body() dto: PpMeetingDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...STEP_ROLES.PP_MEETING, ...STEP_ROLES.SIZE_SET, ...PLANNING_ROLES], 'PP meeting');
    if (!isDay(dto.date)) throw new BadRequestException('Enter the meeting date');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id), steps = stepMapOf(s.merchSteps);
      if (steps.FILE_HANDOVER !== 'DONE') throw new BadRequestException('The file is not handed over yet');
      if (steps.PP_MEETING === 'DONE') throw new BadRequestException('The PP meeting is already held');
      const before = stepDataOf(s.merchSteps, 'PP_MEETING'), planned = { date: dto.date, time: dto.time || '', note: dto.note || '', by: a.name };
      await tx.merchStep.upsert({ where: { styleId_step: { styleId: id, step: 'PP_MEETING' } }, update: { data: toJson({ ...before, planned }) }, create: { styleId: id, step: 'PP_MEETING', status: steps.PP_MEETING, data: toJson({ planned }) } });
      await audit(tx, a, 'MERCH_PP_MEETING_PLANNED', 'STYLE', id, before.planned, planned);
      return { planned };
    });
  }

  @Post('jobs/:styleId/pp-meeting')
  async ppMeeting(@Param('styleId') id: string, @Body() dto: PpMeetingDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, STEP_ROLES.PP_MEETING, 'PP meeting');
    if (!isDay(dto.date)) throw new BadRequestException('Enter the meeting date');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (stepMapOf(s.merchSteps).PP_MEETING !== 'READY') throw new BadRequestException('PP meeting is due after the size set report and the thread consumption');
      return changeStep(tx, a, s, 'PP_MEETING', 'DONE', { date: dto.date, time: dto.time || '', note: dto.note || '' });
    });
  }

  // ---------- merchandiser fields, lab dip ----------
  @Patch('jobs/:styleId/fields')
  async fields(@Param('styleId') id: string, @Body() dto: MerchFieldsDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Job update');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      const data: any = {};
      if (dto.printEmbType !== undefined) data.printEmbType = dto.printEmbType;
      if (dto.fob !== undefined) data.fob = dto.fob;
      if (dto.packingListStatus !== undefined) data.packingListStatus = dto.packingListStatus;
      if (dto.imageUrl !== undefined) data.imageUrl = dto.imageUrl;
      const after = await tx.style.update({ where: { id }, data });
      await audit(tx, a, 'MERCH_FIELDS', 'STYLE', id, { printEmbType: s.printEmbType, fob: s.fob, packingListStatus: s.packingListStatus }, data);
      return { printEmbType: after.printEmbType, fob: after.fob, packingListStatus: after.packingListStatus, imageUrl: after.imageUrl };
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
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      const cl = s.trimsChecklist;
      const store = await readStore(tx, [s]), sentBack = store.job(s)?.status === 'REVIEW_REQUESTED';
      if (!sentBack && cl?.lines.some((l) => l.orderStatus === 'ORDERED')) throw new BadRequestException('Some items are already ordered. Change those lines from the ordering screen.');
      const old = new Map((cl?.lines ?? []).map((l) => [l.id, l])), again = dto.lines.flatMap((l) => (l.id && old.has(l.id) ? [l.id] : [])), kept = new Set(again);
      if (kept.size !== again.length) throw new BadRequestException('An item is listed twice');
      const received = [...old.values()].find((l) => !kept.has(l.id) && store.line(l).receivedQty > 0);
      if (received) throw new BadRequestException(`The store has already received ${received.name}. It cannot be removed.`);
      const checklist = cl || (await tx.trimsChecklist.create({ data: { styleId: id } }));
      await tx.trimsChecklistLine.deleteMany({ where: { checklistId: checklist.id, id: { notIn: [...kept] } } });
      for (const [i, l] of dto.lines.entries()) {
        const data = { sortNo: i + 1, name: l.name.trim(), spec: l.spec || null, unit: l.unit || 'pcs', perPc: num(l.perPc), wastePct: num(l.wastePct), requiredQty: checklistRequiredQty(s.quantity, num(l.perPc), num(l.wastePct), l.unit || 'pcs') };
        // A line keeps its id, so what the store has for it stays with it.
        if (l.id && kept.has(l.id)) await tx.trimsChecklistLine.update({ where: { id: l.id }, data });
        else await tx.trimsChecklistLine.create({ data: { ...data, checklistId: checklist.id } });
      }
      await tx.trimsChecklist.update({ where: { id: checklist.id }, data: { status: 'DRAFT' } });
      await audit(tx, a, 'MERCH_CHECKLIST_SAVED', 'STYLE', id, cl?.lines.length ?? 0, dto.lines.length);
      return tx.trimsChecklist.findUnique({ where: { id: checklist.id }, include: { lines: { orderBy: { sortNo: 'asc' } } } });
    });
  }

  @Post('jobs/:styleId/checklist/ready')
  async checklistReady(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims & accessories checklist');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (!s.trimsChecklist?.lines.length) throw new BadRequestException('Add the checklist items first');
      await tx.trimsChecklist.update({ where: { id: s.trimsChecklist.id }, data: { status: 'READY' } });
      await audit(tx, a, 'MERCH_CHECKLIST_READY', 'STYLE', id, s.trimsChecklist.status, 'READY');
      await sendToStore(tx, a, s.orderId);
      return { status: 'READY' };
    });
  }

  @Post('jobs/:styleId/checklist/order-all')
  async orderAll(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Trims ordering');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order);
      if (s.trimsChecklist?.status !== 'READY') throw new BadRequestException('Mark the checklist ready before ordering');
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
      if (line.checklist.status !== 'READY') throw new BadRequestException('Mark the checklist ready before ordering');
      if (dto.status === 'NOT_ORDERED' && await tx.trimsItem.count({ where: { checklistLineId: lineId, receivedQty: { gt: 0 } } })) throw new BadRequestException('The store has already received this item; it cannot be set back to not ordered');
      const after = await tx.trimsChecklistLine.update({ where: { id: lineId }, data: { orderStatus: dto.status, orderedAt: dto.status === 'ORDERED' ? new Date() : null } });
      await audit(tx, a, 'MERCH_TRIMS_ORDER', 'STYLE', line.checklist.styleId, { line: line.name, status: line.orderStatus }, { line: line.name, status: dto.status });
      return after;
    });
  }

  // ---------- order value (management view; everyone with access can see) ----------
  @Get('order-value')
  async orderValue(@Query('month') month?: string, @Query('buyer') buyer?: string, @Query('merchandiserId') merchandiserId?: string) {
    const styles = await this.prisma.style.findMany({
      where: { AND: [buyer ? { order: { buyer: { name: buyer } } } : {}, merchandiserId ? { order: { merchandiserId } } : {}] },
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
