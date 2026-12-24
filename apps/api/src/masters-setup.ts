import { buyerName } from './buyer-name';
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from './auth';
import { actorOf, audit, requireRole } from './merch/merch.common';
import { isDay } from './production/production.rules';
import { PrismaService } from './prisma.service';

/** The lists every department picks from. Rows are switched off, never deleted: old jobs still point at them. */
export class BuyerDto { @IsString() @MaxLength(30) code!: string; @IsString() @MaxLength(120) name!: string; @IsOptional() @IsBoolean() active?: boolean; }
export class MergeDto { @IsString() intoId!: string; }
export class FloorDto { @IsString() factoryId!: string; @IsString() @MaxLength(60) name!: string; }
export class LineDto {
  @IsString() floorId!: string;
  @IsString() @MaxLength(30) name!: string;
  @IsInt() @Min(0) @Max(500) machineCount!: number;
  @IsIn(['GENERAL', 'SHIFTING']) lineType!: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class ReferenceDto { @IsString() @MaxLength(60) category!: string; @IsString() @MaxLength(200) value!: string; @IsOptional() @IsBoolean() active?: boolean; }

const LINE_ROLES = ['ADMIN', 'PLANNING', 'IE'];
const BUYER_ROLES = ['ADMIN', 'MERCH_HEAD'];
const text = (v: string, what: string) => { const t = v.trim().replace(/\s+/g, ' '); if (!t) throw new BadRequestException(`Enter the ${what}`); return t; };
const same = (a: string, b: string) => a.replace(/\s+/g, '').toUpperCase() === b.replace(/\s+/g, '').toUpperCase();
const capabilityOf = (lineType: string) => ({ lineType, shiftMode: lineType === 'SHIFTING' ? 'A+B' : 'GENERAL', defaultHours: lineType === 'SHIFTING' ? 16 : 8, shiftAHours: 8, shiftBHours: lineType === 'SHIFTING' ? 8 : 0, otAllowed: lineType !== 'SHIFTING', plannerEditable: true });

@Controller('masters')
@UseGuards(JwtAuthGuard)
export class MastersSetupController {
  constructor(private prisma: PrismaService) {}

  /** Everything on the setup screen, switched-off rows included. */
  @Get('setup')
  async setup(@Req() req: any) {
    const a = actorOf(req);
    const [factories, buyers, lines, references] = await Promise.all([
      this.prisma.factory.findMany({ orderBy: { code: 'asc' }, include: { sections: { orderBy: { code: 'asc' }, include: { floors: { orderBy: { code: 'asc' } } } } } }),
      this.prisma.buyer.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { orders: true } } } }),
      this.prisma.line.findMany({ include: { machinePools: true, floor: { include: { section: { include: { factory: true } } } } } }),
      this.prisma.referenceValue.findMany({ orderBy: [{ category: 'asc' }, { value: 'asc' }], take: 5000 }),
    ]);
    return {
      can: { lines: a.roles.some((r) => LINE_ROLES.includes(r)), buyers: a.roles.some((r) => BUYER_ROLES.includes(r)), references: a.roles.includes('ADMIN') },
      factories: factories.map((f) => ({ id: f.id, code: f.code, name: f.name, active: f.active, floors: f.sections.flatMap((s) => s.floors.map((x) => ({ id: x.id, name: x.name, active: x.active }))) })),
      buyers: buyers.map((b) => ({ id: b.id, code: b.code, name: b.name, active: b.active, jobs: b._count.orders })),
      // SEW-TNA rows are copies made by the T&A import, not lines on the floor.
      lines: lines.filter((l) => l.floor.section.code !== 'SEW-TNA').map((l) => ({
        id: l.id, name: l.name, active: l.active, floorId: l.floorId, floor: l.floor.name, factory: l.floor.section.factory.code,
        machineCount: l.machinePools.filter((m) => m.active).reduce((s, m) => s + m.machineCount, 0),
        lineType: String((l.machinePools[0]?.capability as any)?.lineType || 'GENERAL'),
      })),
      references: references.map((r) => ({ id: r.id, category: r.category, value: r.value, active: r.active })),
    };
  }

  @Post('buyers')
  addBuyer(@Body() dto: BuyerDto, @Req() req: any) { return this.saveBuyer(null, dto, req); }
  @Put('buyers/:id')
  editBuyer(@Param('id') id: string, @Body() dto: BuyerDto, @Req() req: any) { return this.saveBuyer(id, dto, req); }

  /** One buyer entered under two names: its jobs and samples move to the name that stays, the other name is switched off. */
  @Post('buyers/:id/merge')
  async mergeBuyer(@Param('id') id: string, @Body() dto: MergeDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, BUYER_ROLES, 'Buyer setup');
    if (id === dto.intoId) throw new BadRequestException('Choose another buyer');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('masters'))`;
      const [from, into] = await Promise.all([tx.buyer.findUnique({ where: { id }, include: { orders: { select: { id: true } }, sampleStyles: { select: { id: true } } } }), tx.buyer.findUnique({ where: { id: dto.intoId } })]);
      if (!from || !into) throw new NotFoundException('Buyer not found');
      if (!into.active) throw new BadRequestException(`${into.name} is switched off`);
      await tx.$executeRaw`INSERT INTO "UserBuyer" ("userId", "buyerId") SELECT "userId", ${into.id} FROM "UserBuyer" WHERE "buyerId" = ${id} ON CONFLICT DO NOTHING`; // buyer logins follow their orders
      await tx.userBuyer.deleteMany({ where: { buyerId: id } });
      await tx.order.updateMany({ where: { buyerId: id }, data: { buyerId: into.id } });
      await tx.sampleStyle.updateMany({ where: { buyerId: id }, data: { buyerId: into.id } });
      await tx.buyer.update({ where: { id }, data: { active: false } });
      // The ids stay in the history, so a wrong merge can be put back.
      await audit(tx, a, 'BUYER_MERGED', 'BUYER', id, { name: from.name, orders: from.orders.map((o) => o.id), samples: from.sampleStyles.map((o) => o.id) }, { into: into.id, name: into.name });
      return { ok: true, jobs: from.orders.length };
    });
  }

  private async saveBuyer(id: string | null, dto: BuyerDto, req: any) {
    const a = actorOf(req);
    requireRole(a, BUYER_ROLES, 'Buyer setup');
    const code = text(dto.code, 'buyer code').toUpperCase(); const name = text(dto.name, 'buyer name');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('masters'))`;
      const all = await tx.buyer.findMany();
      const was = id ? all.find((b) => b.id === id) : null;
      if (id && !was) throw new NotFoundException('Buyer not found');
      // "ONLY PLAY" is ONLY: another spelling of a buyer in use is not a new buyer. Joined buyers stay in the list switched off and do not count.
      const twin = all.find((b) => b.id !== id && (same(b.code, code) || (b.active && same(buyerName(b.name), buyerName(name)))));
      if (twin) throw new ConflictException(`${twin.name} (${twin.code}) is already in the list`);
      const data = { code, name, active: dto.active ?? was?.active ?? true };
      const row = id ? await tx.buyer.update({ where: { id }, data }) : await tx.buyer.create({ data });
      await audit(tx, a, id ? 'BUYER_CHANGED' : 'BUYER_ADDED', 'BUYER', row.id, was, row);
      return row;
    });
  }

  @Post('floors')
  async addFloor(@Body() dto: FloorDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, LINE_ROLES, 'Floor setup');
    const name = text(dto.name, 'floor name');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('masters'))`;
      const factory = await tx.factory.findUnique({ where: { id: dto.factoryId }, include: { sections: { include: { floors: true } } } });
      if (!factory) throw new NotFoundException('Factory not found');
      if (factory.sections.some((s) => s.floors.some((f) => same(f.name, name)) || same(s.code, name))) throw new ConflictException(`${name} is already in ${factory.code}`);
      // Every sewing floor is a section of its own, as in the approved line master.
      const section = await tx.section.create({ data: { factoryId: factory.id, code: name.toUpperCase(), name, floors: { create: { code: name, name } } }, include: { floors: true } });
      await audit(tx, a, 'FLOOR_ADDED', 'FLOOR', section.floors[0].id, null, { factory: factory.code, name });
      return section.floors[0];
    });
  }

  @Post('lines')
  addLine(@Body() dto: LineDto, @Req() req: any) { return this.saveLine(null, dto, req); }
  @Put('lines/:id')
  editLine(@Param('id') id: string, @Body() dto: LineDto, @Req() req: any) { return this.saveLine(id, dto, req); }

  private async saveLine(id: string | null, dto: LineDto, req: any) {
    const a = actorOf(req);
    requireRole(a, LINE_ROLES, 'Line setup');
    const name = text(dto.name, 'line name').toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('masters'))`;
      const was = id ? await tx.line.findUnique({ where: { id }, include: { machinePools: true } }) : null;
      if (id && !was) throw new NotFoundException('Line not found');
      const floor = await tx.floor.findUnique({ where: { id: dto.floorId }, include: { lines: true } });
      if (!floor) throw new NotFoundException('Floor not found');
      if (floor.lines.some((l) => l.id !== id && (same(l.name, name) || same(l.code, name)))) throw new ConflictException(`Line ${name} is already on ${floor.name}`);
      const active = dto.active ?? was?.active ?? true;
      if (was?.active && !active) {
        const jobs = await this.jobsPlannedOn(was.id);
        if (jobs.length) throw new ConflictException(`Line ${was.name} still has planned jobs: ${jobs.slice(0, 5).join(', ')}${jobs.length > 5 ? ` and ${jobs.length - 5} more` : ''}. Move them in the Gantt first.`);
      }
      const data = { floorId: floor.id, code: name, name, active };
      const line = was ? await tx.line.update({ where: { id: was.id }, data }) : await tx.line.create({ data });
      const pool = was?.machinePools[0];
      const oldCap = (pool?.capability as any) || {};
      // Planner's own shift hours stay unless the type of line changes.
      const capability = oldCap.lineType === dto.lineType ? oldCap : { ...oldCap, ...capabilityOf(dto.lineType) };
      if (pool) await tx.machinePool.update({ where: { id: pool.id }, data: { machineCount: dto.machineCount, active: true, capability } });
      else await tx.machinePool.create({ data: { lineId: line.id, name: 'Main Machine Pool', machineCount: dto.machineCount, active: true, capability } });
      await audit(tx, a, was ? 'LINE_CHANGED' : 'LINE_ADDED', 'LINE', line.id, was, { ...data, machineCount: dto.machineCount, lineType: dto.lineType });
      return { id: line.id };
    });
  }

  private async jobsPlannedOn(lineId: string) {
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    const rows = await this.prisma.$queryRaw<Array<{ jobNo: string; finish: string | null }>>`
      SELECT DISTINCT o."jobNo", s."sourceMetadata"->'ganttPlan'->>'finishDate' AS finish FROM "Style" s JOIN "Order" o ON o.id = s."orderId"
      WHERE s."sourceMetadata"->'ganttPlan'->>'lineId' = ${lineId}
         OR s."sourceMetadata"->'ganttPlan'->'splitPlan' @> jsonb_build_array(jsonb_build_object('lineId', ${lineId}::text))
      ORDER BY 1`;
    return rows.filter((r) => { const d = String(r.finish || '').slice(0, 10); return isDay(d) && d >= today; }).map((r) => r.jobNo);
  }

  @Post('references')
  addReference(@Body() dto: ReferenceDto, @Req() req: any) { return this.saveReference(null, dto, req); }
  @Put('references/:id')
  editReference(@Param('id') id: string, @Body() dto: ReferenceDto, @Req() req: any) { return this.saveReference(id, dto, req); }

  private async saveReference(id: string | null, dto: ReferenceDto, req: any) {
    const a = actorOf(req);
    requireRole(a, ['ADMIN'], 'List setup');
    const category = text(dto.category, 'list').toUpperCase().replace(/[^A-Z0-9]+/g, '_'); const value = text(dto.value, 'value');
    const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || value; // the same key the imports use
    return this.prisma.$transaction(async (tx) => {
      const was = id ? await tx.referenceValue.findUnique({ where: { id } }) : null;
      if (id && !was) throw new NotFoundException('Value not found');
      const twin = await tx.referenceValue.findFirst({ where: { category, normalized, ...(id ? { id: { not: id } } : {}) } });
      if (twin) throw new ConflictException(`${value} is already in this list${twin.active ? '' : ', switched off'}`);
      const data = { category, value, normalized, active: dto.active ?? was?.active ?? true };
      const row = id ? await tx.referenceValue.update({ where: { id }, data }) : await tx.referenceValue.create({ data: { ...data, source: 'SETUP' } });
      await audit(tx, a, id ? 'LIST_VALUE_CHANGED' : 'LIST_VALUE_ADDED', 'REFERENCE_VALUE', row.id, was, row);
      return row;
    });
  }
}
