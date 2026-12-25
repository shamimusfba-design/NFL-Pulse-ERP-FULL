import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { Actor, actorOf, audit } from '../merch/merch.common';
import { loadActuals } from '../planning-records/actuals';
import { PrismaService } from '../prisma.service';
import { freshFlow, READY } from './flow';
import { closesItself, isOwn, Owned, SECTION_TITLES, sectionDone, workRoles } from './tasks.rules';

const OPEN = ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as ('PENDING' | 'IN_PROGRESS' | 'BLOCKED')[];
class TaskUpdateDto {
  @IsOptional() @IsIn(['PENDING', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED']) status?: 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED';
  @IsOptional() @IsString() @MaxLength(300) blockedReason?: string;
  /** why it is closed by hand */
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** true: I do it; false: back to the department */
  @IsOptional() @IsBoolean() take?: boolean;
}
class TaskCreateDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(40) role!: string;
  @IsOptional() @IsString() @MaxLength(60) jobNo?: string;
  @IsOptional() @IsString() @MaxLength(60) ownerUserId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dueOn?: string;
  @IsOptional() @IsIn(['NORMAL', 'HIGH', 'CRITICAL']) priority?: 'NORMAL' | 'HIGH' | 'CRITICAL';
}
const isMine = (a: Actor, t: Owned) => t.ownerUserId === a.id || (!!t.ownerRoleCode && workRoles(a.roles).includes(t.ownerRoleCode));
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Controller('tasks')
@UseGuards(JwtAuthGuard)
export class TasksController {
  constructor(private prisma: PrismaService) {}

  /** Open tasks this user has to do. The administrator sees every task, Management the urgent ones. */
  private own(a: Actor): any {
    const base: any = { status: { in: OPEN }, AND: [READY] };
    if (a.roles.includes('ADMIN')) return base;
    if (a.roles.includes('MANAGEMENT')) return { ...base, priority: { in: ['HIGH', 'CRITICAL'] } };
    return { ...base, OR: [{ ownerUserId: a.id }, { ownerRoleCode: { in: workRoles(a.roles) } }] };
  }
  @Get('my')
  my(@Req() req: any) {
    return this.prisma.task.findMany({
      where: this.own(actorOf(req)),
      include: { order: { include: { buyer: true, factory: true } } },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
  }
  /** The number in the page header: open work of this user and the own department. */
  @Get('count')
  async count(@Req() req: any) {
    const a = actorOf(req); await this.fresh();
    const rows = await this.prisma.task.findMany({ where: { status: { in: OPEN }, AND: [READY], OR: [{ ownerUserId: a.id }, { ownerRoleCode: { in: workRoles(a.roles) } }] }, select: { ownerUserId: true, ownerRoleCode: true } });
    return { open: rows.filter((t) => isOwn(a, t)).length };
  }
  private fresh() { return freshFlow(this.prisma, () => this.closeFinished()); }

  /** Closes the dated T&A tasks whose work the departments have already entered. */
  async closeFinished() {
    const tasks = await this.prisma.task.findMany({ where: { entityType: 'STYLE', flowKey: null, status: { in: OPEN }, OR: SECTION_TITLES.map((t) => ({ title: { startsWith: t } })) }, select: { id: true, title: true, module: true, entityType: true, entityId: true } });
    if (!tasks.length) return 0;
    const facts = await loadActuals(this.prisma, [...new Set(tasks.map((t) => t.entityId))]), done = tasks.filter((t) => { const f = facts.get(t.entityId); return f && sectionDone(t, f.actuals); });
    if (done.length) await this.prisma.task.updateMany({ where: { id: { in: done.map((t) => t.id) }, status: { in: OPEN } }, data: { status: 'COMPLETED', completedAt: new Date(), blockedReason: null } });
    return done.length;
  }

  /** Open tasks of all departments, and those closed in the last 30 days. */
  @Get('board')
  async board(@Req() req: any) {
    const a = actorOf(req), admin = a.roles.includes('ADMIN');
    await this.fresh();
    const since = new Date(Date.now() - 30 * 86400_000), scope: any = admin ? {} : { module: { not: 'ACCOUNTS' } };
    const include = { ownerUser: { select: { name: true } }, order: { select: { jobNo: true, buyer: { select: { name: true } }, merchandiserId: true, styles: { select: { id: true, styleNo: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } } } } };
    const [open, closed, roles, people] = await Promise.all([
      this.prisma.task.findMany({ where: { ...scope, status: { in: OPEN } }, include, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }], take: 5000 }),
      this.prisma.task.findMany({ where: { ...scope, status: 'COMPLETED', completedAt: { gte: since } }, include, orderBy: { completedAt: 'desc' }, take: 2000 }),
      this.prisma.role.findMany({ where: { code: { not: 'BUYER' } }, select: { code: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.user.findMany({ where: { active: true, roles: { some: { role: { code: { not: 'BUYER' } } } } }, select: { id: true, name: true, roles: { select: { role: { select: { code: true } } } } }, orderBy: { name: 'asc' } }),
    ]);
    const ids = [...new Set([...open, ...closed].map((t) => t.order?.merchandiserId).filter((x): x is string => !!x))], mr = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const other = await this.aboutOthers([...open, ...closed]), deptOf = new Map(people.map((p) => [p.id, p.roles[0]?.role.code]));
    const rows = [...open, ...closed].map((t) => {
      const x = other.get(t.entityId);
      const styles = t.order?.styles || [], own = styles.filter((s) => s.id === t.entityId), of = own.length ? own : styles, dates = of.flatMap((s) => s.purchaseOrders.map((p) => day(p.ccd || p.shipmentDate))).filter(Boolean) as string[];
      return {
        id: t.id, title: t.title, module: t.module, role: t.ownerRoleCode || deptOf.get(t.ownerUserId || '') || null, shared: !!t.ownerRoleCode, ownerId: t.ownerUserId, owner: t.ownerUser?.name || null, status: t.status, priority: t.priority, blockedReason: t.blockedReason,
        jobNo: t.order?.jobNo || '', buyer: t.order?.buyer.name || x?.buyer || '', styleNo: of.length === 1 ? of[0].styleNo : x?.style || '', merchandiser: mr.get(t.order?.merchandiserId || '') || null, ccd: dates.sort()[0] || null,
        dueOn: day(t.dueAt), createdAt: t.createdAt, completedAt: t.completedAt, by: t.createdByName, closedBy: t.closedByName, closeNote: t.closeNote,
        mine: admin || isMine(a, t), own: isOwn(a, t), auto: closesItself(t),
        flow: t.flowKey, qty: t.flowKey ? t.readyQty : null, unit: t.readyUnit, from: t.fromSection, readyAt: t.readyAt,
      };
    });
    return { me: a.id, rows, roles, people: people.map((p) => ({ id: p.id, name: p.name, roles: p.roles.map((r) => r.role.code) })) };
  }

  /** Buyer and style of tasks without an order: samples, knitting programs, yarn requisitions. */
  private async aboutOthers(tasks: { orderId: string | null; entityType: string; entityId: string }[]) {
    const ids = (type: string) => ({ where: { id: { in: [...new Set(tasks.filter((t) => !t.orderId && t.entityType === type).map((t) => t.entityId))] } } });
    const [sheets, samples, knit, yarn] = await Promise.all([
      this.prisma.sampleOrderSheet.findMany({ ...ids('SAMPLE_SHEET'), select: { id: true, buyerName: true, subBrand: true, styleNo: true } }), this.prisma.sampleStyle.findMany({ ...ids('SAMPLE_STYLE'), select: { id: true, styleNo: true, buyer: { select: { name: true } } } }),
      this.prisma.knitJob.findMany({ ...ids('KNIT_JOB'), select: { id: true, buyer: true, style: true } }), this.prisma.yarnRequisition.findMany({ ...ids('YARN_REQUISITION'), select: { id: true, buyerName: true, styleNo: true } }),
    ]);
    return new Map<string, { buyer: string; style: string }>([
      ...sheets.map((s) => [s.id, { buyer: s.buyerName, style: s.styleNo }] as const), ...samples.map((s) => [s.id, { buyer: s.buyer.name, style: s.styleNo }] as const),
      ...knit.map((k) => [k.id, { buyer: k.buyer, style: k.style || '' }] as const), ...yarn.map((y) => [y.id, { buyer: y.buyerName || '', style: y.styleNo || '' }] as const),
    ]);
  }

  /** Gives work to a department or one of its people. */
  @Post()
  async create(@Body() dto: TaskCreateDto, @Req() req: any) {
    const a = actorOf(req), title = dto.title.trim(); if (!title) throw new BadRequestException('Write the task');
    if (dto.role === 'BUYER' || !(await this.prisma.role.count({ where: { code: dto.role } }))) throw new BadRequestException('Choose the department');
    if (dto.dueOn && Number.isNaN(Date.parse(dto.dueOn))) throw new BadRequestException('The date is not right');
    if (dto.ownerUserId && !(await this.prisma.user.count({ where: { id: dto.ownerUserId, active: true, roles: { some: { role: { code: dto.role } } } } }))) throw new BadRequestException('This person is not in the department');
    const jobNo = dto.jobNo?.trim(), jobs = jobNo ? await this.prisma.order.findMany({ where: { jobNo: { equals: jobNo, mode: 'insensitive' } }, select: { id: true }, take: 2 }) : [];
    if (jobNo && !jobs.length) throw new BadRequestException(`Job ${jobNo} not found`);
    const orderId = jobs[0]?.id;
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.task.create({ data: { title, module: 'GENERAL', entityType: orderId ? 'ORDER' : 'TASK', entityId: orderId || dto.role, orderId, ownerRoleCode: dto.role, ownerUserId: dto.ownerUserId || null, dueAt: dto.dueOn ? new Date(dto.dueOn) : null, priority: dto.priority || 'NORMAL', createdById: a.id, createdByName: a.name || null } });
      await audit(tx, a, 'TASK_GIVEN', 'TASK', t.id, null, { title, department: dto.role, due: dto.dueOn || null, job: jobNo || null }); return t;
    });
  }

  /** Changes a task's status or who does it. Only its owner, a user with the owner role, who gave it, or an administrator may do it. */
  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: TaskUpdateDto, @Req() req: any) {
    const a = actorOf(req);
    const task = await this.prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundException('Task not found');
    if (!a.roles.includes('ADMIN') && !isMine(a, task) && task.createdById !== a.id) throw new ForbiddenException('This task belongs to another user or department');
    if (['COMPLETED', 'CANCELLED'].includes(task.status)) throw new BadRequestException('This task is already closed');
    if (dto.status === 'BLOCKED' && !dto.blockedReason?.trim()) throw new BadRequestException('Write the reason');
    const note = dto.note?.trim() || null, done = dto.status === 'COMPLETED';
    if (done && !note && closesItself(task)) throw new BadRequestException('This task closes when the work is saved. Write why it is closed by hand');
    if (dto.take === false && !task.ownerRoleCode) throw new BadRequestException('This task has no department to go back to');
    if (!dto.status && dto.take === undefined) throw new BadRequestException('Nothing to change');
    return this.prisma.$transaction(async (tx) => {
      const data: any = dto.take === undefined ? {} : { ownerUserId: dto.take ? a.id : null };
      if (dto.status) Object.assign(data, { status: dto.status, blockedReason: dto.status === 'BLOCKED' ? dto.blockedReason!.trim() : null, completedAt: done ? new Date() : null, ...(done && { closedByName: a.name || null, closeNote: note }) });
      if (!(await tx.task.updateMany({ where: { id, status: task.status }, data })).count) throw new BadRequestException('The task has just changed. Load the page again');
      const after = await tx.task.findUniqueOrThrow({ where: { id } });
      await audit(tx, a, 'TASK_STATUS_CHANGED', task.entityType, task.entityId, { taskId: id, status: task.status, owner: task.ownerUserId }, { taskId: id, status: after.status, owner: after.ownerUserId, note });
      return after;
    });
  }
}
