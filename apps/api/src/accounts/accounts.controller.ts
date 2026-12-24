import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsArray, IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { BuyerAllowed, JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { accountProblem, lockoutProblem, passwordProblem } from './accounts.rules';

export class AccountDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(200) email!: string;
  @IsArray() @IsString({ each: true }) roles!: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) buyerIds?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(200) password?: string;
}
export class PasswordDto { @IsString() @MaxLength(200) password!: string; }
export class OwnPasswordDto { @IsString() @MaxLength(200) current!: string; @IsString() @MaxLength(200) password!: string; }

const WITH_ROLES = { roles: { include: { role: true } }, buyers: { include: { buyer: { select: { id: true, name: true } } } } } satisfies Prisma.UserInclude;
type Row = Prisma.UserGetPayload<{ include: typeof WITH_ROLES }>;
/** Never sends the password hash. */
const view = (u: Row, lastSignIn: Date | null = null) => ({ id: u.id, name: u.name, email: u.email, active: u.active, roles: u.roles.map((r) => r.role.code).sort(), buyers: u.buyers.map((b) => b.buyer).sort((a, b) => a.name.localeCompare(b.name)), createdAt: u.createdAt, lastSignIn });
const refuse = (problem: string | null) => { if (problem) throw new BadRequestException(problem); };

@Controller('accounts')
@UseGuards(JwtAuthGuard)
export class AccountsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) {
    requireRole(actorOf(req), ['ADMIN'], 'User accounts');
    const [users, roles, signIns, buyers] = await Promise.all([
      this.prisma.user.findMany({ include: WITH_ROLES, orderBy: { name: 'asc' } }),
      this.prisma.role.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.refreshToken.groupBy({ by: ['userId'], _max: { createdAt: true } }),
      this.prisma.buyer.findMany({ select: { id: true, code: true, name: true, active: true }, orderBy: { name: 'asc' } }),
    ]);
    const last = new Map(signIns.map((s) => [s.userId, s._max.createdAt]));
    return { users: users.map((u) => view(u, last.get(u.id) || null)), roles: roles.map((r) => ({ code: r.code, name: r.name })), buyers };
  }

  @Post()
  async create(@Body() dto: AccountDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, ['ADMIN'], 'User accounts');
    const roles = await this.roles(dto);
    refuse(passwordProblem(dto.password || ''));
    const passwordHash = await bcrypt.hash(dto.password!, 12);
    return this.unique(() => this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name: dto.name.trim(), email: dto.email.trim().toLowerCase(), passwordHash, active: dto.active !== false, roles: { create: roles.map((roleId) => ({ roleId })) }, buyers: { create: this.buyers(dto) } }, include: WITH_ROLES });
      await audit(tx, a, 'USER_CREATED', 'USER', user.id, null, view(user));
      return view(user);
    }));
  }

  /** Everyone may change their own password. Other devices are signed out. */
  @Post('me/password')
  @BuyerAllowed()
  async ownPassword(@Body() dto: OwnPasswordDto, @Req() req: any) {
    const a = actorOf(req);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: a.id } });
    if (!(await bcrypt.compare(dto.current, user.passwordHash))) throw new BadRequestException('The current password is not correct');
    return this.setPassword(a, a.id, dto.password, 'USER_PASSWORD_CHANGED');
  }

  /** Who changed what. */
  @Get('audit')
  async history(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    requireRole(actorOf(req), ['ADMIN', 'MANAGEMENT'], 'Change history');
    const at = (v: string | undefined, end: boolean) => { const d = v ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}+06:00`) : null; if (d && Number.isNaN(d.getTime())) throw new BadRequestException('Invalid date'); return d; };
    const gte = at(from, false); const lte = at(to, true);
    const rows = await this.prisma.auditLog.findMany({ where: { createdAt: { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) } }, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 2000 });
    return rows.map((r) => ({ id: r.id, at: r.createdAt, user: r.user?.name || 'System', action: r.action, entityType: r.entityType, entityId: r.entityId, before: r.before, after: r.after }));
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: AccountDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, ['ADMIN'], 'User accounts');
    if (dto.password) throw new BadRequestException('Use reset password to change the password');
    const roles = await this.roles(dto);
    return this.unique(() => this.prisma.$transaction(async (tx) => {
      // One change of administrators at a time, or two could remove each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('accounts'))`;
      const was = await tx.user.findUnique({ where: { id }, include: WITH_ROLES });
      if (!was) throw new NotFoundException('User not found');
      const active = dto.active ?? was.active;
      const wasAdmin = was.active && was.roles.some((r) => r.role.code === 'ADMIN');
      const otherAdmins = await tx.user.count({ where: { id: { not: id }, active: true, roles: { some: { role: { code: 'ADMIN' } } } } });
      refuse(lockoutProblem({ self: id === a.id, wasAdmin, staysAdmin: active && dto.roles.includes('ADMIN'), otherAdmins }));
      if (id === a.id && !active) throw new BadRequestException('You cannot switch off your own account');
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userBuyer.deleteMany({ where: { userId: id } });
      const user = await tx.user.update({ where: { id }, data: { name: dto.name.trim(), email: dto.email.trim().toLowerCase(), active, roles: { create: roles.map((roleId) => ({ roleId })) }, buyers: { create: this.buyers(dto) } }, include: WITH_ROLES });
      if (!active) await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, a, 'USER_CHANGED', 'USER', id, view(was), view(user));
      return view(user);
    }));
  }

  @Post(':id/password')
  async reset(@Param('id') id: string, @Body() dto: PasswordDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, ['ADMIN'], 'User accounts');
    if (!(await this.prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('User not found');
    return this.setPassword(a, id, dto.password, 'USER_PASSWORD_RESET');
  }

  private async setPassword(a: ReturnType<typeof actorOf>, id: string, password: string, action: string) {
    refuse(passwordProblem(password));
    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { passwordHash } });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.task.updateMany({ where: { module: 'ACCOUNTS', entityId: id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await audit(tx, a, action, 'USER', id, null, null);
    });
    return { ok: true };
  }

  private buyers(dto: AccountDto) { return [...new Set(dto.buyerIds || [])].map((buyerId) => ({ buyerId })); }

  private async roles(dto: AccountDto) {
    const all = await this.prisma.role.findMany();
    refuse(accountProblem({ ...dto, email: dto.email.trim() }, all.map((r) => r.code)));
    return all.filter((r) => dto.roles.includes(r.code)).map((r) => r.id);
  }

  private async unique<T>(run: () => Promise<T>) {
    try { return await run(); } catch (e: any) { if (e?.code === 'P2002') throw new ConflictException('Another user has this email address'); if (e?.code === 'P2003') throw new BadRequestException('Buyer not found'); throw e; }
  }
}
