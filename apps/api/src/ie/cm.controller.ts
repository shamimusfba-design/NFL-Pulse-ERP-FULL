import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import * as XLSX from 'xlsx';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct, MERCH_EDIT_ROLES, MERCH_ROLES } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { isReleased } from './bulletin.release';
import { CmChart, CmChoice, cmMonths, cmOf, readCmChart, readCutPack, smvPaid } from './cm.rules';
import { IeFloorController } from './floor.controller';
import { classify } from './library.rules';
import { track } from '../history/undo';

class ExtraDto { @IsString() @MaxLength(160) name!: string; @Type(() => Number) @IsNumber() @Min(0) @Max(100) cm!: number; }
class ChoiceDto {
  /** left out: the ERP chooses the garment by item and SMV */
  @IsOptional() @IsString() @MaxLength(160) garment?: string;
  @IsOptional() @IsIn(['CHILD', 'ADULT']) wear?: 'CHILD' | 'ADULT';
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => ExtraDto) extras?: ExtraDto[];
}
class RateDto { /** what one person costs the factory in one working minute, everything included */ @Type(() => Number) @IsNumber() @Min(0.01) @Max(1000) taka!: number; @Type(() => Number) @IsNumber() @Min(1) @Max(1000) dollar!: number; }
const RATE = 'COST_PER_MINUTE', CHART = 'CM_CHART', CHOICES = 'CM_CHOICES', MONEY = ['IE', ...MERCH_ROLES, 'MANAGEMENT'], DAY = 864e5, num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

/** SMV of the bulletin against the minutes that the lines really use and the SMV that the cost sheet pays for, with the CM chart. Prices are only for IE, merchandising and management. */
@Controller('ie-cm')
@UseGuards(JwtAuthGuard)
export class IeCmController {
  constructor(private prisma: PrismaService) {}
  private async chart(): Promise<(CmChart & { file?: string; savedAt?: string }) | null> { const r = await this.prisma.costRateSet.findUnique({ where: { id: CHART } }); return r ? { ...(r.data as any), savedAt: r.updatedAt.toISOString() } : null; }

  /** Cost of one working minute of one person, in Tk, and the Tk of a dollar. Nothing is assumed when it was never entered. */
  private async minute() { const r = await this.prisma.costRateSet.findUnique({ where: { id: RATE } }), d = r?.data as { taka: number; dollar: number } | undefined; return d && r ? { taka: d.taka, dollar: d.dollar, usd: d.taka / d.dollar, on: r.updatedAt.toISOString().slice(0, 10) } : null; }
  @Get('minute')
  async rate(@Req() req: any) { const a = actorOf(req); requireRole(a, MONEY, 'Cost per minute'); return { rate: await this.minute(), can: canAct(a.roles, ['IE', 'MANAGEMENT']) }; }
  @Post('minute')
  async setRate(@Req() req: any, @Body() dto: RateDto) {
    const a = actorOf(req); requireRole(a, ['IE', 'MANAGEMENT'], 'Cost per minute'); const data = toJson({ taka: dto.taka, dollar: dto.dollar });
    await this.prisma.$transaction(async (tx) => { await tx.costRateSet.upsert({ where: { id: RATE }, update: { data, updatedById: a.id }, create: { id: RATE, data, updatedById: a.id } }); await audit(tx, a, 'COST_PER_MINUTE_SAVED', 'COST_RATES', RATE, null, {}); });
    return this.minute();
  }

  /** The CM that a job was taken with: of its cost sheet, else by the CM chart; and the cost of a minute. Null for a login that may not see prices. */
  @Get('of/:styleId')
  async of(@Req() req: any, @Param('styleId') styleId: string) {
    if (!canAct(actorOf(req).roles, MONEY)) return { money: false };
    const s = await this.prisma.style.findUnique({ where: { id: styleId }, select: { styleNo: true, itemDescription: true, quantity: true, sourceMetadata: true, order: { select: { buyer: { select: { name: true } } } } } }); if (!s) throw new NotFoundException('Job not found');
    const [sheet, chart, chosen, rate] = await Promise.all([this.prisma.costSheet.findUnique({ where: { entityType_entityId: { entityType: 'STYLE', entityId: styleId } }, select: { data: true } }), this.chart(), this.prisma.costRateSet.findUnique({ where: { id: CHOICES } }), this.minute()]);
    const ie = (s.sourceMetadata as any)?.ieBulletin || {}, own = num((sheet?.data as any)?.cm), smv = num(ie.smv), by = !own && smv && chart ? cmOf(chart, { smv, qty: s.quantity, buyer: s.order.buyer.name, garment: String(ie.garment || s.itemDescription || '') }, ((chosen?.data || {}) as Record<string, CmChoice>)[styleId]) : null;
    return { money: true, cm: own || by?.cm || null, from: own ? 'COST_SHEET' : by ? 'CHART' : null, rate, can: canAct(actorOf(req).roles, ['IE', 'MANAGEMENT']) };
  }

  /** first and last day, up to today */
  private span(days: number): [string, string] { const to = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10); return [new Date(Date.parse(to) - (Math.min(400, Math.max(1, Math.round(days))) - 1) * DAY).toISOString().slice(0, 10), to]; }

  @Get('chart')
  async show(@Req() req: any) { requireRole(actorOf(req), MONEY, 'CM chart'); return (await this.chart()) || { date: null, bulkFrom: 0, rows: [], extras: [] }; }

  /** The factory's chart workbook. With ?dryRun=1 nothing is saved. The new chart takes the place of the old one, which is kept under its time. */
  @Post('chart/excel')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async excel(@UploadedFile() file: any, @Query('dryRun') dryRun: string | undefined, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', 'MERCH_HEAD'], 'CM chart');
    if (!file?.buffer) throw new BadRequestException('Choose the Excel file');
    let book: XLSX.WorkBook; try { book = XLSX.read(file.buffer, { type: 'buffer' }); } catch { throw new BadRequestException('The file cannot be opened as Excel'); }
    const read = readCmChart(book), minutes = readCutPack(book); if (!read && !minutes) throw new BadRequestException('No garment SMV and CM chart found in this file');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cm-chart'))`;
      const old = await tx.costRateSet.findUnique({ where: { id: CHART } }), was = old?.data as unknown as CmChart | undefined;
      if (!read && !was?.rows?.length) throw new BadRequestException('This file has minutes but no CM. Bring in the CM chart first');
      // Cutting and packing minutes come in a file of their own: they join the garments of the chart that is there, by number. A new chart keeps the ones it does not bring.
      const kept = new Map((was?.rows || []).map((r) => [r.garment, r.cutPack])), base = read || { ...was!, sheet: minutes!.sheet, skipped: 0 }, { sheet, skipped, ...plain } = base;
      const chart: CmChart = { ...plain, rows: base.rows.map((r) => { const cutPack = minutes?.rows.get(r.no) || r.cutPack || kept.get(r.garment); return cutPack ? { ...r, cutPack } : r; }) };
      const have = new Map<string, string>(((old?.data as any)?.rows || []).map((r: any): [string, string] => [r.garment, JSON.stringify(r)]));
      const result = { sheet, cutPack: chart.rows.filter((r) => r.cutPack).length, date: chart.date, bulkFrom: chart.bulkFrom, rows: chart.rows.length, extras: chart.extras.length, skipped, added: chart.rows.filter((r) => !have.has(r.garment)).length, changed: chart.rows.filter((r) => have.has(r.garment) && have.get(r.garment) !== JSON.stringify(r)).length, gone: [...have.keys()].filter((g) => !chart.rows.some((r) => r.garment === g)).length };
      if (dryRun) return { ...result, saved: 0 };
      await track(tx, a, 'CM_CHART', file.originalname);
      if (old) await tx.costRateSet.create({ data: { id: `${CHART} ${old.updatedAt.toISOString()}`, data: toJson(old.data), updatedById: old.updatedById } });
      const data = toJson({ ...chart, file: String(file.originalname).slice(0, 200) });
      await tx.costRateSet.upsert({ where: { id: CHART }, update: { data, updatedById: a.id }, create: { id: CHART, data, updatedById: a.id } });
      await audit(tx, a, 'CM_CHART_SAVED', 'COST_RATES', CHART, null, result); // no price in the log, everybody of the job can read it
      return { ...result, saved: chart.rows.length };
    });
  }

  /** Every job with a bulletin or a cost sheet; the minutes of the lines are those of the last `days` days. */
  @Get()
  async compare(@Req() req: any, @Query('days') d?: string) {
    const money = canAct(actorOf(req).roles, MONEY), [from, to] = this.span(Number(d) || 90);
    const [rows, sheets, chart, { out }, chosen] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; styleNo: string; item: string | null; qty: number; jobNo: string; buyer: string; ie: any }[]>`
        SELECT s."id", s."styleNo", s."itemDescription" AS item, s."quantity" AS qty, o."jobNo", b."name" AS buyer, (s."sourceMetadata"->'ieBulletin') - 'operations' - 'machineRequirements' AS ie
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId" ORDER BY o."createdAt" DESC, s."id"`,
      money ? this.prisma.$queryRaw<{ id: string; cm: string | null }[]>`SELECT "entityId" AS id, "data"->>'cm' AS cm FROM "CostSheet" WHERE "entityType" = 'STYLE'` : [],
      money ? this.chart() : null, new IeFloorController(this.prisma).days(from, to),
      money ? this.prisma.costRateSet.findUnique({ where: { id: CHOICES } }) : null,
    ]), choices = (chosen?.data || {}) as Record<string, CmChoice>;
    // The MIS workbook knows only the job number: its rows go to the first style of the job.
    const costed = new Map<string, number | null>(sheets.map((s) => [s.id, num(s.cm)] as const)), byJob = new Map(rows.map((r) => [r.jobNo, r.id])), sewn = new Map<string, { pcs: number; earned: number; used: number }>();
    for (const s of out) { const id = s.styleId || (s.jobNo && byJob.get(s.jobNo)); if (!id || s.available === null || s.earned === null || s.output <= 0) continue; const x = sewn.get(id) || { pcs: 0, earned: 0, used: 0 }; sewn.set(id, x); x.pcs += s.output; x.earned += s.earned; x.used += s.available; }
    const jobs = rows.flatMap((r) => {
      const ie = r.ie || {}, smv = num(ie.smv), line = sewn.get(r.id), cm = costed.get(r.id) || null; if (!smv && !line && !cm) return [];
      const garment = String(ie.garment || r.item || ''), kind = ie.itemGroup ? { itemGroup: String(ie.itemGroup), subItem: String(ie.subItem || '') } : classify(garment, garment ? '' : r.styleNo), planned = num(ie.achievableEfficiencyPct ?? ie.achievableEfficiency), sewSmv = line ? line.earned / line.pcs : null;
      const base = { styleId: r.id, jobNo: r.jobNo, buyer: r.buyer, styleNo: r.styleNo, item: r.item || garment, garment, itemGroup: kind.itemGroup, subItem: kind.subItem, qty: r.qty, smv, released: !!smv && isReleased(ie.status), planned, sewn: line?.pcs || 0, used: line ? line.used / line.pcs : null, efficiency: line ? (line.earned / line.used) * 100 : null, /** SMV that the minutes of the line stand for at the planned efficiency */ actualSmv: line && planned ? ((line.used / line.pcs) * planned) / 100 : null, sewSmv };
      const c = money && chart ? cmOf(chart, { smv: smv || sewSmv || 0, qty: r.qty, buyer: r.buyer, garment: garment || kind.itemGroup }, choices[r.id]) : null;
      return [{ ...base, costCm: cm, chart: c, choice: (money && choices[r.id]) || null, paidSmv: cm && c ? smvPaid(cm, c) : null }]; // without the right to see prices `cm` was never read
    });
    return { from, to, money, hasChart: !!chart, jobs };
  }

  /** Load by month in pieces, sewing hours and CM by the chart: by the month of shipment and by the month the line plan ends in. A job without a CM is estimated with the average CM of its buyer. */
  @Get('months')
  async months(@Req() req: any) {
    requireRole(actorOf(req), MONEY, 'CM by month');
    const [rows, chart, chosen] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; qty: number; buyer: string; factory: string; item: string | null; smv: string | null; garment: string | null; ship: string | null; sew: string | null; sewn: number; shipped: number }[]>`
        SELECT s."id", s."quantity" AS qty, b."name" AS buyer, coalesce(nullif(s."sourceMetadata"->'ganttPlan'->>'factoryCode', ''), f."code") AS factory, s."itemDescription" AS item, s."sourceMetadata"->'ieBulletin'->>'smv' AS smv, s."sourceMetadata"->'ieBulletin'->>'garment' AS garment,
          coalesce((SELECT to_char(min(p."shipmentDate"), 'YYYY-MM') FROM "PurchaseOrder" p WHERE p."styleId" = s."id"), left(s."sourceMetadata"->'planning'->>'exFactoryDate', 7)) AS ship, left(coalesce(s."sourceMetadata"->'ganttPlan'->>'finishDate', s."sourceMetadata"->'planning'->>'sewingEnd'), 7) AS sew,
          coalesce(e.sewn, 0)::int AS sewn, coalesce(e.shipped, 0)::int AS shipped
        FROM "Style" s JOIN "Order" o ON o."id" = s."orderId" JOIN "Buyer" b ON b."id" = o."buyerId" JOIN "Factory" f ON f."id" = o."factoryId"
        LEFT JOIN (SELECT "styleId", sum("qty") FILTER (WHERE "process" = 'SEW') AS sewn, sum("qty") FILTER (WHERE "process" = 'SHIP') AS shipped FROM "ProductionEntry" GROUP BY 1) e ON e."styleId" = s."id"`,
      this.chart(), this.prisma.costRateSet.findUnique({ where: { id: CHOICES } }),
    ]), choices = (chosen?.data || {}) as Record<string, CmChoice>;
    return { hasChart: !!chart, ...cmMonths(rows.map((r) => { const smv = num(r.smv), garment = r.garment || r.item || ''; return { ...r, smv, cm: (smv && chart && cmOf(chart, { smv, qty: r.qty, buyer: r.buyer, garment }, choices[r.id])?.cm) || null }; })) };
  }

  @Post('job/:styleId')
  async choose(@Param('styleId') styleId: string, @Body() dto: ChoiceDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE', ...MERCH_EDIT_ROLES], 'CM of a job');
    const chart = await this.chart(); if (dto.garment && !chart?.rows.some((r) => r.garment === dto.garment)) throw new BadRequestException('This garment is not in the CM chart');
    const choice: CmChoice = { ...(dto.garment && { garment: dto.garment }), ...(dto.wear && { wear: dto.wear }), ...(dto.extras?.length && { extras: dto.extras.map(({ name, cm }) => ({ name, cm })) }) };
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.style.count({ where: { id: styleId } }))) throw new NotFoundException('Job not found');
      // Beside the chart and not on the job: everybody who opens the job reads its own data, prices do not belong there.
      const own = JSON.stringify({ [styleId]: choice }); await tx.$executeRaw`INSERT INTO "CostRateSet" ("id", "data", "updatedById", "updatedAt") VALUES (${CHOICES}, ${own}::jsonb, ${a.id}, now()) ON CONFLICT ("id") DO UPDATE SET "data" = "CostRateSet"."data" || excluded."data", "updatedById" = excluded."updatedById", "updatedAt" = now()`;
      await audit(tx, a, 'CM_CHOICE', 'STYLE', styleId, null, { garment: choice.garment || null, wear: choice.wear || null, extras: (choice.extras || []).map((e) => e.name) });
      return { ok: true };
    });
  }
}
