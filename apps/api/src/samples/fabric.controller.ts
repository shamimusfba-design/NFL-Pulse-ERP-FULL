import { BadRequestException, Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, audit, requireRole, toJson, Tx } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { addMonths } from '../quota/quota.data';
import { DYE_FIELDS, DYE_ROLES, FABRIC_DATES, FabricDate, fabricLines, fabricProblem, fabricState, KNIT_FIELDS, KNIT_ROLES, matchKey, sampleGroup, sheetLines } from './fabric.rules';
import { fabricView, openSheets, readFabric } from './fabric.data';
import { track } from '../history/undo';

const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), at = (d?: string | null) => (d ? new Date(`${d}T00:00:00.000Z`) : null), ROLES = [...new Set([...KNIT_ROLES, ...DYE_ROLES])];
/** Open work is looked for in the sheets of this many months. */
const KEEP = 6;
class ImportDto { @IsOptional() @IsString() @MaxLength(300) file?: string; @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/) month!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(10000) @IsObject({ each: true }) rows!: any[]; @IsOptional() @IsBoolean() dryRun?: boolean; }
class AddDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(50) @IsObject({ each: true }) lines!: any[]; }
class LineDto {
  @IsString() @MaxLength(120) id!: string; @IsOptional() @IsNumber() @Min(0) @Max(100_000) orderKg?: number; @IsOptional() @IsNumber() @Min(0) @Max(100_000) knitKg?: number; @IsOptional() @IsNumber() @Min(0) @Max(100_000) deliveredKg?: number;
  @IsOptional() @IsString() @MaxLength(10) knitStart?: string; @IsOptional() @IsString() @MaxLength(10) knitEnd?: string; @IsOptional() @IsString() @MaxLength(10) knitClosedOn?: string; @IsOptional() @IsString() @MaxLength(10) dyedOn?: string; @IsOptional() @IsString() @MaxLength(10) dyeStart?: string; @IsOptional() @IsString() @MaxLength(10) dyeEnd?: string; @IsOptional() @IsString() @MaxLength(10) deliveredOn?: string;
  @IsOptional() @IsString() @MaxLength(60) challan?: string; @IsOptional() @IsString() @MaxLength(60) batch?: string; @IsOptional() @IsString() @MaxLength(60) aopEnd?: string; @IsOptional() @IsString() @MaxLength(300) remarks?: string; /** the factory that dyes it, when it is not our own */ @IsOptional() @IsString() @MaxLength(60) dyeAt?: string;
}
class SaveDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LineDto) rows!: LineDto[]; }

/** Sample knitting and dyeing: the factory's "Sample Fabric Production & Delivery Schedule" (base /api/merch/sample-fabric). */
@Controller('merch/sample-fabric')
@UseGuards(JwtAuthGuard)
export class SampleFabricController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any, @Query('month') month?: string) {
    const { roles } = actorOf(req), day = today(), months = (await this.prisma.sampleFabricLine.groupBy({ by: ['month'] })).map((m) => m.month).sort().reverse(), one = month && /^\d{4}-\d{2}$/.test(month) ? month : '';
    const special = new Set((await this.prisma.samplePriority.findMany({ select: { key: true } })).map(({ key }) => { const [style, kind, round, colour] = key.split('#'); return matchKey(style.slice(style.indexOf('|') + 1), sampleGroup(kind), colour, Number(round.slice(1)) || 1); }));
    const all = await readFabric(this.prisma, one || addMonths(day.slice(0, 7), 1 - KEEP));
    return { today: day, month: one || 'open', months, can: { knit: canAct(roles, KNIT_ROLES), dye: canAct(roles, DYE_ROLES) }, rows: all.map((l) => ({ ...l, ...fabricState(l), special: special.has(l.matchKey) })).filter((l) => (one ? l.month === one : !l.delivered)) };
  }

  /** Loads a month's sheet. Importing it again updates the lines; a line changed in the ERP keeps the ERP's figures. */
  @Post('import')
  async load(@Req() req: any, @Body() b: ImportDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample fabric import');
    const { lines, errors } = fabricLines(b.rows), had = new Map((await this.prisma.sampleFabricLine.findMany({ where: { month: b.month }, select: { rowKey: true, editedAt: true } })).map((r) => [r.rowKey, r.editedAt]));
    const fresh = lines.filter((l) => !had.has(l.rowKey)), change = lines.filter((l) => had.has(l.rowKey) && !had.get(l.rowKey)), kept = lines.length - fresh.length - change.length, result = { lines: lines.length, added: fresh.length, updated: change.length, kept, errors: errors.slice(0, 100) };
    if (b.dryRun || errors.length) { if (errors.length && !b.dryRun) throw new BadRequestException(errors.slice(0, 5).join('. ')); return result; }
    const row = (l: (typeof lines)[number]) => ({ ...l, texts: l.texts ? toJson(l.texts) : Prisma.DbNull, updatedByName: a.name || null });
    await this.prisma.$transaction(async (tx) => {
      await track(tx, a, 'SAMPLE_FABRIC', b.file || 'Sample report', b.month);
      await tx.sampleFabricLine.createMany({ data: fresh.map((l) => ({ ...row(l), month: b.month })) });
      for (const l of change) await tx.sampleFabricLine.update({ where: { month_rowKey: { month: b.month, rowKey: l.rowKey } }, data: row(l) });
      await audit(tx, a, 'SAMPLE_FABRIC_IMPORT', 'SAMPLE_FABRIC', b.month, null, result);
    }, { timeout: 120_000 });
    return result;
  }

  /** A sample nobody ordered in the ERP and that is not in the sheet yet. */
  @Post()
  async add(@Req() req: any, @Body() b: AddDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample fabric entry');
    const { lines, errors } = fabricLines(b.lines), month = today().slice(0, 7); if (errors.length) throw new BadRequestException(errors.slice(0, 5).join('. '));
    for (const [i, l] of lines.entries()) { const p = fabricProblem({ ...(b.lines[i] as any), ...l, ...Object.fromEntries(FABRIC_DATES.map((k) => [k, b.lines[i][k] || null])) } as any, today()); if (p) throw new BadRequestException(`${l.styleNo}: ${p}`); }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`SampleFabric ${month}`}))`;
      const had = await tx.sampleFabricLine.findFirst({ where: { month, rowKey: { in: lines.map((l) => l.rowKey) } } }); if (had) throw new BadRequestException(`${had.styleNo} ${had.colour} is already in the list of this month`);
      await tx.sampleFabricLine.createMany({ data: lines.map((l) => ({ ...l, texts: Prisma.DbNull, month, editedAt: new Date(), updatedByName: a.name || null })) }); await audit(tx, a, 'SAMPLE_FABRIC_ADD', 'SAMPLE_FABRIC', month, null, toJson(lines));
      return { added: lines.length };
    });
  }

  /** What a section wrote on its lines. A line that cannot be right is named and left as it was, the others are saved. */
  @Patch()
  async save(@Req() req: any, @Body() b: SaveDto) {
    const a = actorOf(req); requireRole(a, ROLES, 'Sample fabric entry');
    const knit = canAct(a.roles, KNIT_ROLES), dye = canAct(a.roles, DYE_ROLES), may = new Set<string>([...(knit ? KNIT_FIELDS : []), ...(dye ? [...DYE_FIELDS, 'dyeAt'] : [])]), refused: { id: string; styleNo: string; why: string }[] = []; let done = 0;
    for (const { id, ...x } of b.rows) {
      const set = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Omit<LineDto, 'id'>; if (Object.keys(set).some((k) => !may.has(k))) throw new BadRequestException('This is entered by another section');
      try { await this.prisma.$transaction((tx) => this.one(tx, a, id, set)); done++; } catch (e: any) { if (!(e instanceof BadRequestException)) throw e; const [styleNo, why] = e.message.split('\n'); refused.push({ id, styleNo, why }); }
    }
    if (!done) throw new BadRequestException(`${refused[0].styleNo}: ${refused[0].why}`);
    return { done, refused };
  }
  private async one(tx: Tx, a: ReturnType<typeof actorOf>, id: string, set: Omit<LineDto, 'id'>) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    let line = id.startsWith('sheet|') ? await tx.sampleFabricLine.findFirst({ where: { rowKey: id } }) : await tx.sampleFabricLine.findUnique({ where: { id } });
    if (!line && id.startsWith('sheet|')) { // the first figure on a line of an order sheet
      const l = (await openSheets(tx, { id: id.split('|')[1] })).flatMap(sheetLines).find((s) => s.rowKey === id);
      if (l) line = await tx.sampleFabricLine.create({ data: { ...l, receivedOn: at(l.receivedOn), knitStart: at(l.knitStart), knitEnd: at(l.knitEnd), dyeStart: at(l.dyeStart), dyeEnd: at(l.dyeEnd) } });
    }
    if (!line) throw new BadRequestException('This line\nit is not in the list any more');
    const cur = fabricView(line), { dyeAt, ...own } = set, day = today(), isDay = (k: string): k is FabricDate => (FABRIC_DATES as readonly string[]).includes(k), next = { ...cur, ...Object.fromEntries(Object.entries(own).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : k === 'orderKg' ? v || null : v])) } as typeof cur;
    const texts = { ...cur.texts }; for (const k of Object.keys(own)) if (isDay(k)) delete texts[k]; if (dyeAt !== undefined) { if (dyeAt.trim()) texts.dyedOn = dyeAt.trim(); else delete texts.dyedOn; } next.texts = Object.keys(texts).length ? texts : null;
    // The day a section finished, when it wrote only the kg
    if (next.orderKg && own.knitKg !== undefined && next.knitKg >= next.orderKg && !next.knitClosedOn && !texts.knitClosedOn) next.knitClosedOn = day; if (next.orderKg && own.deliveredKg !== undefined && next.deliveredKg >= next.orderKg && !next.deliveredOn && !texts.deliveredOn) next.deliveredOn = day;
    const why = fabricProblem(next, day); if (why && why !== fabricProblem(cur, day)) throw new BadRequestException(`${line.styleNo}\n${why}`);
    const { dyeAt: _, ...keys } = { ...set, knitClosedOn: 1, deliveredOn: 1 } as Record<string, unknown>, data = { ...Object.fromEntries(Object.keys(keys).map((k) => { const v = (next as any)[k]; return [k, isDay(k) ? at(v) : v]; })), texts: next.texts ? toJson(next.texts) : Prisma.DbNull };
    await tx.sampleFabricLine.update({ where: { id: line.id }, data: { ...data, editedAt: new Date(), updatedByName: a.name || null } });
    await audit(tx, a, 'SAMPLE_FABRIC_LINE', 'SAMPLE_FABRIC', line.id, toJson(Object.fromEntries(Object.keys(keys).map((k) => [k, (cur as any)[k]]))), toJson(set));
  }
}
