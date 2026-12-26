import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { Actor, actorOf, audit, changeStep, loadStyle, ownsJob, requireJobOwner, requireRole, stepDataOf, stepMapOf, toJson, Tx } from '../merch/merch.common';
import { canAct, MERCH_ROLES, PLANNING_ROLES, stage, STEP_ROLES, STEP_TASK_ROLE, STEP_TASK_TITLE } from '../merch/merch.rules';
import { lastOf } from '../last-of';
import { PrismaService } from '../prisma.service';
import { isDay } from '../production/production.rules';
import { directLot } from '../management/management.rules';
import { cleanPoints, CORRECTION, DEPARTMENT, outCount, readSizeSet, saveSizeSet, sizeSetOpen, Todo } from './technical.rules';

class SizeSetDto { @IsOptional() @IsIn(['FULL', 'BULK']) route?: 'FULL' | 'BULK'; @IsOptional() @IsObject() checks?: Record<string, any>; @IsOptional() @IsArray() @ArrayMaxSize(80) measure?: any[]; @IsOptional() @IsString() @MaxLength(300) accepted?: string; @IsOptional() @IsString() @MaxLength(2000) note?: string; @IsOptional() @IsBoolean() finish?: boolean; }
class CallDto { @IsString() date!: string; @IsOptional() @IsString() @MaxLength(5) time?: string; @IsOptional() @IsString() @MaxLength(300) note?: string; }
class MeetingDto extends CallDto { @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) people?: string[]; @IsOptional() @IsArray() @ArrayMaxSize(40) points?: any[]; }
class PointsDto { @IsArray() @ArrayMaxSize(40) points!: any[]; }
class PointDto { @IsBoolean() done!: boolean; }
class BackDto { @IsIn(['SIZE_SET', 'PP_MEETING']) step!: 'SIZE_SET' | 'PP_MEETING'; @IsString() @MaxLength(300) reason!: string; }

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), local = (d?: Date | null) => (d ? ymd(new Date(d.getTime() + 6 * 3600_000)) : null), dhaka = () => local(new Date())!;
const SIZE = STEP_ROLES.SIZE_SET, MEET = STEP_ROLES.PP_MEETING, CALLERS = [...MEET, ...SIZE, ...PLANNING_ROLES];
const POINT = 'PP meeting', OPEN = ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[];

const sizeOf = (s: { printEmbType: string | null; sourceMetadata: any; order: { jobNo: string }; merchSteps: { step: string; data: any }[] }, route?: string) => { const data = stepDataOf(s.merchSteps, 'SIZE_SET'); return readSizeSet(route ? { ...data, route } : data, s.printEmbType, directLot(s.order.jobNo, s.sourceMetadata?.merchandisingFollowUp?.presentStatus)); };

/** The technical department: from the file handover over the size set to the PP meeting and the points it leaves open. */
@Controller('technical')
@UseGuards(JwtAuthGuard)
export class TechnicalController {
  constructor(private prisma: PrismaService) {}

  /** Finished jobs stay for 180 days, for the report. */
  @Get('jobs')
  async jobs() {
    const since = new Date(Date.now() - 180 * 864e5);
    const [styles, users] = await Promise.all([
      this.prisma.style.findMany({
        where: { AND: [{ merchSteps: { some: { step: 'FILE_HANDOVER', status: { in: ['READY', 'DONE'] } } } }, { NOT: { merchSteps: { some: { step: 'PP_MEETING', status: 'DONE', doneAt: { lt: since } } } } }] },
        include: { order: { include: { buyer: true } }, merchSteps: true, purchaseOrders: { select: { poNumber: true, ccd: true, shipmentDate: true } } }, take: 3000,
      }), this.prisma.user.findMany({ select: { id: true, name: true } }),
    ]);
    const tasks = await this.points(styles.map((s) => s.id)), names = new Map(users.map((u) => [u.id, u.name]));
    return { departments: Object.keys(DEPARTMENT), rows: styles.map((s) => {
      const steps = stepMapOf(s.merchSteps), of = (k: string) => s.merchSteps.find((m) => m.step === k), data = (k: any) => stepDataOf(s.merchSteps, k), plan = data('TNA').rows || {}, g = (s.sourceMetadata as any)?.ganttPlan || {}, size = sizeOf(s), checks = Object.entries(size.checks), meet = data('PP_MEETING'), done = steps.SIZE_SET === 'DONE', pre = data('PRE_PRODUCTION').done || {};
      return {
        styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, qty: s.quantity, merchandiser: s.order.merchandiserId ? names.get(s.order.merchandiserId) || null : null, pos: s.purchaseOrders.map((p) => p.poNumber), printEmb: s.printEmbType || 'None', shipDate: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, stage: size.route === 'BULK' && stage(steps) === 'Size set' ? CORRECTION : stage(steps), steps, route: size.route,
        fileOn: steps.FILE_HANDOVER === 'DONE' ? local(of('FILE_HANDOVER')?.doneAt) : null, fileDue: plan.file?.s || null, sizeDue: plan.size?.s || null, ppDue: plan.pp?.s || null, sizeOn: done ? local(of('SIZE_SET')?.doneAt) : null, preWait: steps.PRE_PRODUCTION === 'READY' ? ((data('FILE_HANDOVER').departments || []) as string[]).filter((d) => !pre[d]) : [],
        checks: checks.length, checksDone: done ? checks.length : checks.filter(([, c]) => c.result === 'OK').length, next: steps.SIZE_SET === 'READY' ? checks.find(([, c]) => !c.result)?.[0] || (checks.some(([, c]) => c.result === 'PROBLEM') ? null : 'Report') : null, problems: checks.filter(([, c]) => c.result === 'PROBLEM').map(([check, c]) => ({ check, note: c.note || '', on: c.on || null })), found: size.log, out: outCount(size.measure),
        call: steps.PP_MEETING === 'DONE' || !meet.planned ? null : { date: meet.planned.date as string, time: (meet.planned.time || '') as string }, heldOn: steps.PP_MEETING === 'DONE' ? (meet.date as string) || local(of('PP_MEETING')?.doneAt) : null, points: tasks.get(s.id) || [],
        line: g.lineCode || null, sewingStart: g.startDate ? String(g.startDate).slice(0, 10) : null, cutStart: plan.cut?.s || null,
      };
    }) };
  }
  /** The points of a PP meeting are tasks of the departments, so a point closed on the task page is closed here too. */
  private async points(ids: string[]) {
    const by = new Map<string, { id: string; text: string; owner: string; due: string | null; done: boolean; doneOn: string | null }[]>();
    for (const t of await this.prisma.task.findMany({ where: { entityType: 'STYLE', entityId: { in: ids }, title: { startsWith: `${POINT}, ` }, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'asc' } })) {
      const m = t.title.match(/^PP meeting, ([^:]+): (.*?) \[[^[\]]*\]$/s); if (!m) continue;
      by.set(t.entityId, [...(by.get(t.entityId) || []), { id: t.id, owner: m[1], text: m[2], due: ymd(t.dueAt), done: t.status === 'COMPLETED', doneOn: local(t.completedAt) }]);
    }
    return by;
  }

  /** Size set, meeting and points of one job, also for the print. */
  @Get('jobs/:styleId')
  async job(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req), s = await this.prisma.style.findUnique({ where: { id }, include: { order: { include: { buyer: true } }, merchSteps: true, breakdowns: { select: { size: true, color: true, qty: true } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }); if (!s) throw new NotFoundException('Job not found');
    const steps = stepMapOf(s.merchSteps), meet = stepDataOf(s.merchSteps, 'PP_MEETING'), size = sizeOf(s), who = async (k: string) => { const m = s.merchSteps.find((x) => x.step === k); return m?.doneById ? (await this.prisma.user.findUnique({ where: { id: m.doneById }, select: { name: true } }))?.name || null : null; };
    const cut = await this.prisma.productionEntry.count({ where: { styleId: id, process: 'CUT' } }), own = ownsJob(a, s.order), files = await this.prisma.jobFile.findMany({ where: { OR: [{ styleId: id }, { sampleStyle: { styleId: id } }] }, select: { id: true, kind: true, name: true, size: true }, orderBy: { createdAt: 'asc' } });
    return {
      styleId: id, updatedAt: lastOf(...s.merchSteps.filter((m) => m.step === 'SIZE_SET' || m.step === 'PP_MEETING').map((m) => m.updatedAt)), jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, qty: s.quantity, printEmb: s.printEmbType || 'None', shipDate: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, sizes: [...new Set(s.breakdowns.map((b) => b.size))], colours: [...new Set(s.breakdowns.map((b) => b.color))], departments: Object.keys(DEPARTMENT), files, imageUrl: s.imageUrl, backImageUrl: s.backImageUrl, ...(s.topBottom ? { bottomImageUrl: s.bottomImageUrl, bottomBackImageUrl: s.bottomBackImageUrl } : {}),
      steps: { SIZE_SET: steps.SIZE_SET, PP_MEETING: steps.PP_MEETING, FILE_HANDOVER: steps.FILE_HANDOVER, THREAD: steps.THREAD }, size, sheetMeasures: (s.sourceMetadata as any)?.sheet?.measures || [], sizeBy: steps.SIZE_SET === 'DONE' ? await who('SIZE_SET') : null, sizeOn: steps.SIZE_SET === 'DONE' ? local(s.merchSteps.find((m) => m.step === 'SIZE_SET')?.doneAt) : null,
      call: meet.planned || null, meeting: steps.PP_MEETING === 'DONE' ? { date: meet.date || null, time: meet.time || '', note: meet.note || '', people: meet.people || [], by: await who('PP_MEETING') } : null, points: (await this.points([id])).get(id) || [],
      can: { size: canAct(a.roles, SIZE), call: canAct(a.roles, CALLERS), meet: own && canAct(a.roles, MEET), points: canAct(a.roles, CALLERS), file: canAct(a.roles, ['TECHNICAL', 'SAMPLE', 'CAD', 'PLANNING', ...MERCH_ROLES]), roles: Object.keys(DEPARTMENT).filter((d) => canAct(a.roles, [DEPARTMENT[d].role])), backSize: canAct(a.roles, SIZE) && steps.SIZE_SET === 'DONE' && steps.PP_MEETING !== 'DONE', backMeet: own && canAct(a.roles, MEET) && steps.PP_MEETING === 'DONE' && !cut },
    };
  }

  @Put('jobs/:styleId/size-set')
  async sizeSet(@Param('styleId') id: string, @Body() dto: SizeSetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SIZE, 'Size set');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); if (stepMapOf(s.merchSteps).SIZE_SET !== 'READY') throw new BadRequestException('Size set opens after pre-production is finished');
      const was = sizeOf(s), change = !!dto.route && dto.route !== was.route; if (change && was.log.some((l) => !l.fixedOn)) throw new BadRequestException('Solve the open problem of the size set first');
      const { next, error } = saveSizeSet(change ? sizeOf(s, dto.route) : was, dto, dhaka()); if (error) throw new BadRequestException(error);
      const saved = stepDataOf(s.merchSteps, 'SIZE_SET'), data = { ...next, checks: { ...saved.checks, ...next.checks } }; // the checks of the other way stay
      if (dto.finish) { const open = sizeSetOpen(next); if (open) throw new BadRequestException(open); return { ...(await changeStep(tx, a, s, 'SIZE_SET', 'DONE', data)), complete: true }; }
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'SIZE_SET' } }, data: { data: toJson({ ...saved, ...data }) } });
      await audit(tx, a, 'MERCH_SIZE_SET_PROGRESS', 'STYLE', id, null, { route: next.route, ...Object.fromEntries(Object.entries(next.checks).map(([k, c]) => [k, c.result])) });
      return { ...next, complete: false };
    });
  }

  /** Calls the meeting for a day. It is held when the merchandiser saves it. */
  @Put('jobs/:styleId/meeting-call')
  async call(@Param('styleId') id: string, @Body() dto: CallDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, CALLERS, 'PP meeting'); if (!isDay(dto.date) || dto.date < dhaka()) throw new BadRequestException('Give a meeting day from today on');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id), steps = stepMapOf(s.merchSteps);
      if (steps.FILE_HANDOVER !== 'DONE') throw new BadRequestException('The file is not handed over yet'); if (steps.PP_MEETING === 'DONE') throw new BadRequestException('The PP meeting is already held');
      const before = stepDataOf(s.merchSteps, 'PP_MEETING'), planned = { date: dto.date, time: dto.time || '', note: dto.note || '', by: a.name };
      await tx.merchStep.upsert({ where: { styleId_step: { styleId: id, step: 'PP_MEETING' } }, update: { data: toJson({ ...before, planned }) }, create: { styleId: id, step: 'PP_MEETING', status: steps.PP_MEETING, data: toJson({ planned }) } });
      await audit(tx, a, 'MERCH_PP_MEETING_PLANNED', 'STYLE', id, before.planned, planned); return { planned };
    });
  }

  @Post('jobs/:styleId/meeting')
  async meeting(@Param('styleId') id: string, @Body() dto: MeetingDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MEET, 'PP meeting'); if (!isDay(dto.date) || dto.date > dhaka()) throw new BadRequestException('Give the day on which the meeting was held');
    const { points, error } = cleanPoints(dto.points, isDay); if (error) throw new BadRequestException(error);
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id); requireJobOwner(a, s.order); if (stepMapOf(s.merchSteps).PP_MEETING !== 'READY') throw new BadRequestException('PP meeting is due after the size set report and the thread consumption');
      const res = await changeStep(tx, a, s, 'PP_MEETING', 'DONE', { date: dto.date, time: dto.time || '', note: dto.note || '', people: (dto.people || []).filter((p) => DEPARTMENT[p]) }); await this.addPoints(tx, s, points); return res;
    });
  }
  private async addPoints(tx: Tx, s: { id: string; orderId: string; styleNo: string; order: { jobNo: string; merchandiserId?: string | null } }, points: Todo[]) {
    for (const p of points) { const d = DEPARTMENT[p.owner]; await tx.task.create({ data: { title: `${POINT}, ${p.owner}: ${p.text.replace(/[[\]]/g, '')} [${s.order.jobNo} / ${s.styleNo}]`, module: 'TECHNICAL', entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: d.role, ownerUserId: p.owner === 'Merchandising' ? s.order.merchandiserId || null : null, priority: 'HIGH', dueAt: p.due ? new Date(p.due) : null } }); }
  }
  @Post('jobs/:styleId/points')
  async add(@Param('styleId') id: string, @Body() dto: PointsDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, CALLERS, 'PP meeting points'); const { points, error } = cleanPoints(dto.points, isDay); if (error || !points.length) throw new BadRequestException(error || 'Write the point');
    return this.prisma.$transaction(async (tx) => { const s = await loadStyle(tx, id); if (stepMapOf(s.merchSteps).PP_MEETING !== 'DONE') throw new BadRequestException('Points are added when the meeting is held'); await this.addPoints(tx, s, points); await audit(tx, a, 'MERCH_PP_POINTS_ADDED', 'STYLE', id, null, points); return { added: points.length }; });
  }
  @Put('points/:taskId')
  async point(@Param('taskId') taskId: string, @Body() dto: PointDto, @Req() req: any) {
    const a = actorOf(req), t = await this.prisma.task.findUnique({ where: { id: taskId } }); if (!t || !t.title.startsWith(`${POINT}, `) || t.status === 'CANCELLED') throw new NotFoundException('Point not found');
    if (t.ownerUserId !== a.id) requireRole(a, [...CALLERS, ...(t.ownerRoleCode ? [t.ownerRoleCode] : [])], 'PP meeting points');
    return this.prisma.$transaction(async (tx) => { await tx.task.update({ where: { id: taskId }, data: dto.done ? { status: 'COMPLETED', completedAt: new Date() } : { status: 'PENDING', completedAt: null } }); await audit(tx, a, 'TASK_STATUS_CHANGED', 'STYLE', t.entityId, { taskId, status: t.status }, { taskId, status: dto.done ? 'COMPLETED' : 'PENDING' }); return { done: dto.done }; });
  }

  /** Opens a finished step again. The meeting can be taken back only while nothing is cut. */
  @Post('jobs/:styleId/back')
  async back(@Param('styleId') id: string, @Body() dto: BackDto, @Req() req: any) {
    const a = actorOf(req), meet = dto.step === 'PP_MEETING', reason = dto.reason.trim(); requireRole(a, meet ? MEET : SIZE, meet ? 'PP meeting' : 'Size set'); if (!reason) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id), steps = stepMapOf(s.merchSteps); if (meet) requireJobOwner(a, s.order);
      if (steps[dto.step] !== 'DONE') throw new BadRequestException('This step is not finished');
      if (!meet && steps.PP_MEETING === 'DONE') throw new BadRequestException('Take the PP meeting back first');
      if (meet && (await tx.productionEntry.count({ where: { styleId: id, process: 'CUT' } }))) throw new BadRequestException('Cutting has started, the meeting stays');
      await this.reopen(tx, a, s, dto.step, reason);
      if (!meet && steps.PP_MEETING === 'READY') { await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'PP_MEETING' } }, data: { status: 'WAIT' } }); await tx.task.updateMany({ where: { module: 'MERCH', entityId: id, title: { startsWith: `${STEP_TASK_TITLE.PP_MEETING}:` }, status: { in: OPEN } }, data: { status: 'CANCELLED' } }); }
      if (meet) await tx.task.updateMany({ where: { entityId: id, title: { startsWith: `${POINT}, ` }, status: { in: OPEN } }, data: { status: 'CANCELLED' } });
      return { ok: true };
    });
  }
  private async reopen(tx: Tx, a: Actor, s: any, step: 'SIZE_SET' | 'PP_MEETING', reason: string) {
    await tx.merchStep.update({ where: { styleId_step: { styleId: s.id, step } }, data: { status: 'READY', doneAt: null, doneById: null } });
    await tx.task.create({ data: { title: `${STEP_TASK_TITLE[step]}: ${s.order.jobNo} / ${s.styleNo}`, module: 'MERCH', entityType: 'STYLE', entityId: s.id, orderId: s.orderId, ownerRoleCode: STEP_TASK_ROLE[step]! } });
    await audit(tx, a, `MERCH_STEP_${step}_BACK`, 'STYLE', s.id, stepDataOf(s.merchSteps, step), { reason });
  }
}
