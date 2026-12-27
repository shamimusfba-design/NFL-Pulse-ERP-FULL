import { BadRequestException, Body, Controller, Get, OnModuleInit, Put, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { cleanWords, Words, wordsProblem } from './formats';
import { LISTS, mayChange } from './lists';
import { allLists } from './lists.controller';
import { cleanColours, Colours, NO_COLOURS } from './theme';
import { BUYER_ROLES } from '../masters-setup';
import { cleanParts, DashboardParts } from './dashboard-parts';
import { DEFAULTS, LIMIT, Limits, LIMITS, limitsProblem, LIMIT_KEYS, setLimits } from './limits';

const ROLES = ['MANAGEMENT'];
class PartsDto { @IsObject() hidden!: Record<string, string[]>; }
class LimitsDto { @IsObject() values!: Record<string, number>; }
class WordsDto { @IsObject() formats!: Record<string, string>; @IsObject() labels!: Record<string, string>; }
const HEX = /^(#[0-9a-f]{6})?$/;
class ColoursDto { @Matches(HEX) accent!: string; @Matches(HEX) menu!: string; }
class PreferenceDto {
  /** own colours; empty is the colour of the factory */
  @IsOptional() @Matches(HEX) accent?: string; @IsOptional() @Matches(HEX) menu?: string;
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
    const a = actorOf(req), [rows, mine, words, colours, lists, dashboard] = await Promise.all([this.refresh(), this.prisma.userPreference.findUnique({ where: { userId: a.id } }), this.words(), this.colours(), allLists(this.prisma), this.parts()]);
    const can = [...Object.keys(LISTS).filter((k) => mayChange(k, a.roles)), ...(a.roles.some((r) => BUYER_ROLES.includes(r)) ? ['BUYER'] : [])];
    return { limits: Object.fromEntries(rows.map((r) => [r.key, r.value])), mine: mine?.data ?? null, words, colours, dashboard, lists: { values: lists, can } };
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
  private async words(tx: Pick<PrismaService, 'factorySetting'> = this.prisma): Promise<Words> { return cleanWords((await tx.factorySetting.findUnique({ where: { key: 'words' } }))?.value); }
  /** Date and week format and the own names of the labels, for the whole factory. */
  @Put('words')
  async saveWords(@Req() req: any, @Body() b: WordsDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Formats and labels'); const problem = wordsProblem(b); if (problem) throw new BadRequestException(problem);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('words'))`;
      const was = await this.words(tx), next = cleanWords(b), value = toJson(next); if (JSON.stringify(was) === JSON.stringify(next)) return next;
      await tx.factorySetting.upsert({ where: { key: 'words' }, update: { value, updatedByName: a.name || null }, create: { key: 'words', value, updatedByName: a.name || null } });
      const flat = (v: Words, w: Words) => Object.fromEntries([['Date format', v.formats.date, w.formats.date], ['Week format', v.formats.week, w.formats.week], ...[...new Set([...Object.keys(v.labels), ...Object.keys(w.labels)])].map((k) => [k, v.labels[k] || k, w.labels[k] || k])].filter(([, x, y]) => x !== y).map(([k, x]) => [k, x]));
      await audit(tx, a, 'WORDS_CHANGED', 'SETTINGS', 'NFL', flat(was, next), flat(next, was)); return next;
    });
  }
  private async colours(tx: Pick<PrismaService, 'factorySetting'> = this.prisma): Promise<Colours> { return cleanColours((await tx.factorySetting.findUnique({ where: { key: 'colours' } }))?.value); }
  /** The colours of everyone who has not chosen own ones. */
  @Put('colours')
  async saveColours(@Req() req: any, @Body() b: ColoursDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Colours for everyone');
    return this.prisma.$transaction(async (tx) => {
      const was = await this.colours(tx), next = cleanColours(b); if (was.accent === next.accent && was.menu === next.menu) return next;
      const value = toJson(next); await tx.factorySetting.upsert({ where: { key: 'colours' }, update: { value, updatedByName: a.name || null }, create: { key: 'colours', value, updatedByName: a.name || null } });
      const text = (c: Colours) => ({ Buttons: c.accent || 'Standard', Menu: c.menu || 'Standard' }); await audit(tx, a, 'COLOURS_CHANGED', 'SETTINGS', 'NFL', text(was), text(next)); return next;
    });
  }
  private async parts(tx: Pick<PrismaService, 'factorySetting'> = this.prisma): Promise<DashboardParts> { return cleanParts((await tx.factorySetting.findUnique({ where: { key: 'dashboard' } }))?.value); }
  @Get('dashboard')
  async dashboard(@Req() req: any) { return { can: actorOf(req).roles.some((r) => r === 'ADMIN' || ROLES.includes(r)), ...(await this.parts()) }; }
  /** The cards and charts the dashboards leave out, for those who see all jobs and for those on their own jobs. */
  @Put('dashboard')
  async saveDashboard(@Req() req: any, @Body() b: PartsDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'The parts of the dashboards');
    await this.prisma.$transaction(async (tx) => {
      const was = await this.parts(tx), next = cleanParts(b); if (JSON.stringify(was) === JSON.stringify(next)) return;
      const value = toJson(next); await tx.factorySetting.upsert({ where: { key: 'dashboard' }, update: { value, updatedByName: a.name || null }, create: { key: 'dashboard', value, updatedByName: a.name || null } });
      await audit(tx, a, 'DASHBOARD_PARTS_CHANGED', 'SETTINGS', 'NFL', { 'Hidden for management': was.hidden.ALL.join(', '), 'Hidden for merchandisers': was.hidden.OWN.join(', ') }, { 'Hidden for management': next.hidden.ALL.join(', '), 'Hidden for merchandisers': next.hidden.OWN.join(', ') });
    });
    return this.dashboard(req);
  }
  @Put('me')
  async saveMine(@Req() req: any, @Body() b: PreferenceDto) {
    const userId = actorOf(req).id, data = toJson({ theme: b.theme, text: b.text, startPage: b.startPage || undefined, ...cleanColours({ ...NO_COLOURS, ...b }) });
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
