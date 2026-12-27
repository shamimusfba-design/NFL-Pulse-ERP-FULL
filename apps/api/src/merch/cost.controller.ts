import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsObject, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, NOT_DROPPED, audit, ownJobs, requireRole, seesAllJobs, seesMoney, toJson } from './merch.common';
import { calcCost, CostInput, MERCH_EDIT_ROLES, MERCH_ROLES } from './merch.rules';

/** SAMPLE_STYLE: a style of the sample list that has no job yet. Its sheet is the start of the job's sheet once the order comes. */
const ENTITY = ['STYLE', 'SAMPLE_STYLE', 'SAMPLE_SHEET'] as const;
const WRONG = 'entityType must be STYLE, SAMPLE_STYLE or SAMPLE_SHEET';
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
class SaveDto { @IsObject() data!: CostInput; @IsOptional() @IsBoolean() submit?: boolean; }
class RatesDto { @IsObject() data!: Record<string, unknown>; }

/** Starting rates taken from cost sheet 13251813 NMFLANA LS DRESS. Admin replaces them with the company rate list. */
const DEFAULT_RATES = {
  params: { rate: 115, cw: 12, wp: 12, ex: 10, com: 3, profit: 2, buy: 5 },
  items: { yarn: [['34/S Cotton', 3.6], ['20/D Spandex', 9], ['40/D Spandex', 8]], knit: [['Flat rib 3x2', 60], ['Rib 2x2', 30]], yd: [['Yarn dyeing', 170]], dye: [['Dyeing & finishing', 90]], aop: [['AOP / oil dye', 2.5]], cm: [['CM', 8.5]], sp: [['Screen print', 0.5]], sms: [['SMS', 0.5]], cl: [['Care label', 0.5]], ht: [['Hang tag', 0.52]], pt: [['Price tag', 0.25]], bp: [['Blister poly', 0.2]], st: [['Sewing thread', 0.3]], ct: [['Carton', 0.3]], chem: [['Chemical test', 0.05]] },
};

@Controller('merch/cost')
@UseGuards(JwtAuthGuard)
export class CostController {
  constructor(private prisma: PrismaService) {}

  @Get('rates')
  async rates() {
    const r = await this.prisma.costRateSet.findUnique({ where: { id: 'default' } });
    return r ? r.data : DEFAULT_RATES;
  }

  @Put('rates')
  async saveRates(@Body() dto: RatesDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [], 'Cost rates'); // ADMIN only (canAct always allows ADMIN)
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.costRateSet.findUnique({ where: { id: 'default' } });
      const after = await tx.costRateSet.upsert({ where: { id: 'default' }, update: { data: toJson(dto.data), updatedById: a.id }, create: { id: 'default', data: toJson(dto.data), updatedById: a.id } });
      await audit(tx, a, 'COST_RATES_SAVED', 'COST_RATES', 'default', before?.data ?? null, dto.data);
      return after.data;
    });
  }

  /** The figures while a sheet is being typed. Nothing is saved. */
  @Post('calculate')
  calculate(@Body() dto: RatesDto) { return calcCost(dto.data as CostInput); }

  private async owner(entityType: string, entityId: string) {
    if (entityType === 'SAMPLE_STYLE') { const d = await this.prisma.sampleStyle.findUnique({ where: { id: entityId }, select: { merchandiserId: true, createdById: true } }); if (!d) throw new NotFoundException('Sample style not found'); return d; }
    const s = await this.prisma.style.findUnique({ where: { id: entityId }, select: { order: { select: { merchandiserId: true, createdById: true } } } }); if (!s) throw new NotFoundException('Job / style not found'); return s.order;
  }

  /** Every style that needs a cost sheet: the styles of the sample list that have no job yet, then the jobs. A merchandiser gets the own ones; the price only where it may be seen. */
  @Get('list')
  async list(@Req() req: any) {
    const a = actorOf(req), all = seesAllJobs(a);
    const [devs, styles, sheets, users] = await Promise.all([
      this.prisma.sampleStyle.findMany({ where: { styleId: null, AND: [NOT_DROPPED, all ? {} : ownJobs(a)] }, orderBy: { createdAt: 'desc' }, take: 2000, select: { id: true, styleNo: true, styleName: true, merchandiserId: true, createdById: true, requiredDate: true, buyer: { select: { name: true } }, sheets: { select: { sampleType: true, sentAt: true } } } }),
      this.prisma.style.findMany({ where: all ? {} : { order: ownJobs(a) }, orderBy: { order: { createdAt: 'desc' } }, take: 5000, select: { id: true, styleNo: true, itemDescription: true, quantity: true, order: { select: { jobNo: true, merchandiserId: true, createdById: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }),
      this.prisma.costSheet.findMany({ where: { entityType: { in: ['STYLE', 'SAMPLE_STYLE'] } }, select: { entityType: true, entityId: true, status: true, fob: true, updatedAt: true } }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.name])), made = new Map(sheets.map((c) => [`${c.entityType}|${c.entityId}`, c]));
    const row = (entityType: 'STYLE' | 'SAMPLE_STYLE', id: string, o: { merchandiserId: string | null; createdById: string }, rest: object) => {
      const c = made.get(`${entityType}|${id}`), mr = o.merchandiserId || o.createdById, money = seesMoney(a, o);
      return { id, entityType, ...rest, merchandiser: name.get(mr) || null, mine: mr === a.id, canSee: money, status: c?.status || 'NOT_STARTED', fob: money && c?.fob != null ? Number(c.fob) : null, updatedAt: ymd(c?.updatedAt) };
    };
    return {
      canEdit: a.roles.includes('ADMIN') || a.roles.some((r) => MERCH_ROLES.includes(r)),
      rows: [
        ...devs.map((d) => row('SAMPLE_STYLE', d.id, d, { jobNo: null, buyer: d.buyer.name, styleNo: d.styleNo, item: d.styleName, qty: null, date: ymd(d.requiredDate), smsSent: d.sheets.some((s) => s.sampleType === 'SMS' && s.sentAt) })),
        ...styles.map((s) => row('STYLE', s.id, s.order, { jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, qty: s.quantity, date: s.purchaseOrders.map((p) => ymd(p.ccd || p.shipmentDate)).filter(Boolean).sort()[0] || null, smsSent: false })),
      ],
    };
  }

  @Get('sheets/:entityType/:entityId')
  async get(@Param('entityType') entityType: string, @Param('entityId') entityId: string, @Req() req: any) {
    if (!ENTITY.includes(entityType as any)) throw new BadRequestException(WRONG);
    const a = actorOf(req);
    if (entityType !== 'SAMPLE_SHEET' && !seesMoney(a, await this.owner(entityType, entityId))) throw new ForbiddenException('Only the merchandiser of the style, management or admin can see its cost sheet');
    const cs = await this.prisma.costSheet.findUnique({ where: { entityType_entityId: { entityType, entityId } } });
    if (cs) return { ...cs, result: calcCost(cs.data as CostInput) };
    // A job starts from the sheet that was made for its style before the order came.
    const dev = entityType === 'STYLE' ? await this.prisma.sampleStyle.findUnique({ where: { styleId: entityId }, select: { id: true } }) : null;
    const early = dev && (await this.prisma.costSheet.findUnique({ where: { entityType_entityId: { entityType: 'SAMPLE_STYLE', entityId: dev.id } } }));
    return early ? { data: early.data, status: '', fob: null, fromSample: true, result: calcCost(early.data as CostInput) } : null;
  }

  @Put('sheets/:entityType/:entityId')
  async save(@Param('entityType') entityType: string, @Param('entityId') entityId: string, @Body() dto: SaveDto, @Req() req: any) {
    const a = actorOf(req);
    if (!ENTITY.includes(entityType as any)) throw new BadRequestException(WRONG);
    requireRole(a, entityType === 'STYLE' ? MERCH_EDIT_ROLES : entityType === 'SAMPLE_STYLE' ? MERCH_ROLES : ['MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'], 'Cost sheet');
    // ownership: only the merchandiser of the job / sheet, head or admin
    if (!a.roles.includes('ADMIN') && !a.roles.includes('MERCH_HEAD')) {
      if (entityType === 'STYLE') {
        const s = await this.prisma.style.findUnique({ where: { id: entityId }, include: { order: true } });
        if (!s) throw new NotFoundException('Job / style not found');
        if ((s.order.merchandiserId || s.order.createdById) !== a.id) throw new ForbiddenException('Only the job merchandiser can change its cost sheet');
      } else if (entityType === 'SAMPLE_STYLE') {
        const o = await this.owner(entityType, entityId);
        if ((o.merchandiserId || o.createdById) !== a.id) throw new ForbiddenException('Only the merchandiser of the style can change its cost sheet');
      } else {
        const s = await this.prisma.sampleOrderSheet.findUnique({ where: { id: entityId } });
        if (!s) throw new NotFoundException('Sample order sheet not found');
        if ((s.merchandiserId || s.createdById) !== a.id) throw new ForbiddenException('Only the sheet merchandiser can change its cost sheet');
      }
    }
    const result = calcCost(dto.data);
    if (dto.submit && !(result.fob > 0)) throw new BadRequestException('Fill the consumption and costs before submitting');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.costSheet.findUnique({ where: { entityType_entityId: { entityType, entityId } } });
      const fob = Math.round(result.fob * 10000) / 10000;
      const status = dto.submit ? 'DONE' : 'DRAFT';
      const cs = await tx.costSheet.upsert({ where: { entityType_entityId: { entityType, entityId } }, update: { data: toJson(dto.data), fob, status, updatedById: a.id }, create: { entityType, entityId, data: toJson(dto.data), fob, status, updatedById: a.id } });
      if (entityType === 'SAMPLE_SHEET') await tx.sampleOrderSheet.update({ where: { id: entityId }, data: { costingStatus: status, fob: dto.submit ? fob : undefined } });
      await audit(tx, a, dto.submit ? 'COST_SHEET_SUBMITTED' : 'COST_SHEET_DRAFT', entityType, entityId, before ? { fob: before.fob, status: before.status } : null, { fob, status });
      return { ...cs, result };
    });
  }
}
