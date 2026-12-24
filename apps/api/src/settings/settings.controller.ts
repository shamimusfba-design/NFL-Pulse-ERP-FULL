import { BadRequestException, Body, Controller, Get, OnModuleInit, Put, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { DEFAULTS, LIMIT, Limits, LIMITS, limitsProblem, LIMIT_KEYS, setLimits } from './limits';

const ROLES = ['MANAGEMENT'];
class LimitsDto { @IsObject() values!: Record<string, number>; }
class PreferenceDto {
  @IsOptional() @IsIn(['light', 'dark']) theme?: string; @IsOptional() @IsIn(['small', 'medium', 'large']) text?: string;
  /** a page of this site only */
  @IsOptional() @IsString() @MaxLength(200) @Matches(/^(\/(?!\/)[\w\-/]*)?$/) startPage?: string;
}

/** Limits of the factory and the display of each user (base /api/settings). */
@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController implements OnModuleInit {
  constructor(private prisma: PrismaService) {}
  /** The checks of the server read the limits from memory. A database that is not ready must not stop the start; the first request loads them. */
  async onModuleInit() { await this.refresh().catch(() => undefined); }
  private async refresh() { const rows = await this.prisma.factoryLimit.findMany(); setLimits(Object.fromEntries(rows.map((r) => [r.key, r.value]))); return rows; }

  /** What every page needs when it opens. */
  @Get()
  async all(@Req() req: any) {
    const a = actorOf(req), [rows, mine] = await Promise.all([this.refresh(), this.prisma.userPreference.findUnique({ where: { userId: a.id } })]);
    return { limits: Object.fromEntries(rows.map((r) => [r.key, r.value])), mine: mine?.data ?? null };
  }
  @Get('limits')
  async limits(@Req() req: any) {
    const rows = await this.refresh();
    return { can: actorOf(req).roles.some((r) => r === 'ADMIN' || ROLES.includes(r)), values: { ...LIMIT }, changed: Object.fromEntries(rows.map((r) => [r.key, { by: r.updatedByName, at: r.updatedAt }])) };
  }
  /** Saves only what differs from the default, so a better default reaches the factory later. */
  @Put('limits')
  async saveLimits(@Req() req: any, @Body() b: LimitsDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Rules and limits');
    if (Object.keys(b.values).some((k) => !(k in LIMITS))) throw new BadRequestException('Unknown limit');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('limits'))`;
      const was: Limits = { ...DEFAULTS, ...Object.fromEntries((await tx.factoryLimit.findMany()).filter((r) => r.key in LIMITS).map((r) => [r.key, r.value])) }, next: Limits = { ...was, ...b.values }, problem = limitsProblem(next); if (problem) throw new BadRequestException(problem);
      const keys = LIMIT_KEYS.filter((k) => next[k] !== was[k]); if (!keys.length) return;
      for (const key of keys) { if (next[key] === DEFAULTS[key]) await tx.factoryLimit.deleteMany({ where: { key } }); else await tx.factoryLimit.upsert({ where: { key }, update: { value: next[key], updatedByName: a.name || null }, create: { key, value: next[key], updatedByName: a.name || null } }); }
      const name = (v: Limits) => Object.fromEntries(keys.map((k) => [LIMITS[k][1], v[k]])); await audit(tx, a, 'LIMITS_CHANGED', 'SETTINGS', 'NFL', name(was), name(next));
    });
    return this.limits(req);
  }
  @Put('me')
  async saveMine(@Req() req: any, @Body() b: PreferenceDto) {
    const userId = actorOf(req).id, data = toJson({ theme: b.theme, text: b.text, startPage: b.startPage || undefined });
    await this.prisma.userPreference.upsert({ where: { userId }, update: { data }, create: { userId, data } }); return { ok: true };
  }
  /** Changes of the limits, the quality and IE settings, the lists and the user accounts, newest first. */
  @Get('history')
  async history(@Req() req: any) {
    requireRole(actorOf(req), ROLES, 'Change history');
    const rows = await this.prisma.auditLog.findMany({ where: { OR: [{ entityType: { in: ['SETTINGS', 'BUYER', 'FLOOR', 'REFERENCE_VALUE', 'USER'] } }, { action: { in: ['QUALITY_SETTING', 'IE_SETTING', 'LINE_ADDED', 'LINE_CHANGED'] } }] }, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 500 });
    return rows.map((r) => ({ id: r.id, at: r.createdAt, user: r.user?.name || 'System', action: r.action, entityType: r.entityType, before: r.before, after: r.after }));
  }
}
