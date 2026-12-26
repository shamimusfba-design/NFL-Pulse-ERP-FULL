import { BadRequestException, Body, ConflictException, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { Actor, actorOf, audit, requireRole, toJson, Tx } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { answerLists, lockStore, sendWaiting, storeRevision } from './trims.link';
import { checkGatePasses, checkJob, checkMovement, factoryToday, Kind, KINDS, MOVEMENT_TYPES, TRIMS_ROLES } from './trims.rules';

const DAY = /^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))?$/;
const UNITS = ['PCS', 'METER', 'YARDS', 'CM', 'CONES', 'GROSS', 'ROLL', 'KG'];
const QTY = { maxDecimalPlaces: 4 };

class OpeningLotDto {
  @IsOptional() @Matches(DAY) @MinLength(10) day?: string;
  @IsNumber(QTY) @Min(0.01) @Max(1e10) qty!: number;
  @IsOptional() @IsString() @MaxLength(120) ref?: string;
}
class ItemDto {
  @IsString() @MinLength(1) @MaxLength(80) id!: string;
  @IsString() @MinLength(1) @MaxLength(300) itemName!: string;
  @IsOptional() @IsString() @MaxLength(200) baseName?: string;
  @IsOptional() @IsString() @MaxLength(120) colour?: string;
  @IsOptional() @IsString() @MaxLength(120) size?: string;
  @IsString() @MaxLength(20) category!: string;
  @IsIn(UNITS) unit!: string;
  @IsNumber(QTY) @Min(0) @Max(1e9) consumption!: number;
  @IsString() @MaxLength(40) consumptionUnit!: string;
  @IsString() @MaxLength(20) consumptionSource!: string;
  @IsNumber(QTY) @Min(0) @Max(1e9) requiredQty!: number;
  @IsNumber(QTY) @Min(0) @Max(1000) wastagePct!: number;
  @IsNumber(QTY) @Min(0) @Max(1e10) totalOrderQty!: number;
  @IsOptional() @IsNumber(QTY) @Min(0.0001) @Max(1e6) perPiece?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1e9) pieces?: number;
  @IsOptional() @IsBoolean() imported?: boolean;
  @IsNumber(QTY) @Min(0) @Max(1e10) receivedQty!: number;
  @IsNumber(QTY) @Min(0) @Max(1e10) deliveredQty!: number;
  @IsString() @MaxLength(20) rackNo!: string;
  @IsString() @MaxLength(20) shelfNo!: string;
  @IsOptional() @IsBoolean() locationConfirmed?: boolean;
  @IsIn(['PASS', 'FAIL', 'PENDING']) qualityStatus!: string;
  @IsOptional() @IsString() @MaxLength(500) failRemarks?: string;
  @IsString() @MaxLength(200) supplierName!: string;
  @IsOptional() @IsString() @MaxLength(80) lotBatchNo?: string;
  @IsOptional() @Matches(DAY) lastUpdated?: string;
  @IsOptional() @IsIn(['RECEIVED', 'CORRECTED']) stockEntry?: string;
  @IsOptional() @IsNumber(QTY) @Min(0) @Max(1e10) leftoverQty?: number;
  @IsOptional() @IsString() @MaxLength(40) checklistLineId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => OpeningLotDto) openingLots?: OpeningLotDto[];
}
class JobDto {
  @IsString() @MinLength(1) @MaxLength(80) id!: string;
  @IsString() @MinLength(1) @MaxLength(60) jobNo!: string;
  @IsString() @MinLength(1) @MaxLength(80) buyer!: string;
  @IsString() @MaxLength(200) styleNo!: string;
  @IsString() @MaxLength(500) itemDescription!: string;
  @IsInt() @Min(0) @Max(100_000_000) orderQty!: number;
  @IsString() @MaxLength(120) merchandiser!: string;
  @IsOptional() @Matches(DAY) shipmentDate?: string;
  @IsOptional() @Matches(DAY) ccd?: string;
  @IsString() @MaxLength(40) tnaSlot!: string;
  @IsString() @MaxLength(80) sewingLine!: string;
  @IsOptional() @Matches(DAY) requestDate?: string;
  @IsIn(['PENDING_REVIEW', 'REVIEW_REQUESTED', 'ACCEPTED']) checklistStatus!: string;
  @IsOptional() @IsString() @MaxLength(500) storeReviewNote?: string;
  @IsOptional() @Matches(DAY) reviewRequestedAt?: string;
  @IsOptional() @Matches(DAY) acceptedAt?: string;
  @IsOptional() @IsString() @MaxLength(120) acceptedBy?: string;
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
}
class ShelfDto {
  @IsInt() @Min(1) @Max(99) shelfNo!: number;
  /** Sent by screens opened before shelves became plain numbers; not kept. */
  @IsOptional() assignedCategory?: unknown;
  @IsOptional() plannedItems?: unknown;
}
class RackDto {
  @IsString() @MinLength(1) @MaxLength(20) rackId!: string;
  @IsIn(['A', 'B']) side!: string;
  @IsString() @MaxLength(80) dedicatedBuyer!: string;
  @IsString() @MaxLength(80) zone!: string;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ShelfDto) shelves!: ShelfDto[];
}
class PassLineDto {
  @IsString() @MaxLength(80) itemId!: string;
  @IsString() @MaxLength(300) itemName!: string;
  @IsNumber(QTY) @Min(0) qty!: number;
  @IsString() @MaxLength(20) unit!: string;
  @IsString() @MaxLength(60) location!: string;
}
class GatePassDto {
  @IsString() @MinLength(1) @MaxLength(120) no!: string;
  @IsString() @MaxLength(60) jobNo!: string;
  @IsString() @MaxLength(80) buyer!: string;
  @IsString() @MaxLength(200) styleNo!: string;
  @IsString() @MaxLength(80) sewingLine!: string;
  @IsOptional() @IsString() @MaxLength(120) receivedBy?: string;
  @IsISO8601() issuedAt!: string;
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => PassLineDto) lines!: PassLineDto[];
  /** Only a restore brings these. A gate pass is cancelled with `cancelledPasses`. */
  @IsOptional() @IsISO8601() cancelledAt?: string;
  @IsOptional() @IsString() @MaxLength(120) cancelledBy?: string;
  @IsOptional() @IsString() @MaxLength(300) cancelReason?: string;
}
class CancelDto {
  @IsString() @MinLength(1) @MaxLength(120) no!: string;
  @IsString() @MinLength(1) @MaxLength(300) reason!: string;
}
class MovementDto {
  @IsString() @MinLength(1) @MaxLength(80) id!: string;
  @IsISO8601() at!: string;
  @Matches(DAY) @MinLength(10) day!: string;
  @IsIn(MOVEMENT_TYPES as unknown as string[]) type!: string;
  @IsOptional() @IsString() @MaxLength(80) jobId?: string;
  @IsOptional() @IsString() @MaxLength(80) itemId?: string;
  @IsString() @MaxLength(60) jobNo!: string;
  @IsString() @MaxLength(80) buyer!: string;
  @IsString() @MaxLength(300) itemName!: string;
  @IsNumber(QTY) qty!: number;
  @IsString() @MaxLength(20) unit!: string;
  @IsString() @MaxLength(120) ref!: string;
  @IsString() @MaxLength(200) party!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** The receipt the goods were taken from. */
  @IsOptional() @IsString() @MaxLength(80) lotId?: string;
  @IsOptional() @IsString() @MaxLength(120) by?: string;
}
class CommonItemDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsIn(UNITS) unit!: string;
}
class BuyerItemsDto {
  @IsString() @MinLength(1) @MaxLength(80) buyer!: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CommonItemDto) items!: CommonItemDto[];
}
class FixedPlaceDto {
  @IsString() @MinLength(1) @MaxLength(160) item!: string;
  @IsString() @MinLength(1) @MaxLength(20) rackNo!: string;
  @IsString() @MinLength(1) @MaxLength(20) shelfNo!: string;
}
/** An empty buyer name stands for all buyers. */
class BuyerPlacesDto {
  @IsString() @MaxLength(80) buyer!: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => FixedPlaceDto) places!: FixedPlaceDto[];
}
export class ChangeDto {
  /** Revision of the data the change was made on. */
  @IsInt() @Min(0) base!: number;
  @IsString() @MinLength(8) @MaxLength(80) clientRef!: string;
  @IsIn(KINDS as unknown as string[]) kind!: Kind;
  @IsArray() @ArrayMaxSize(20_000) @ValidateNested({ each: true }) @Type(() => JobDto) jobs!: JobDto[];
  @IsArray() @ArrayMaxSize(20_000) @IsString({ each: true }) deletedJobIds!: string[];
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RackDto) racks!: RackDto[];
  @IsArray() @ArrayMaxSize(50_000) @ValidateNested({ each: true }) @Type(() => GatePassDto) gatePasses!: GatePassDto[];
  @IsArray() @ArrayMaxSize(200_000) @ValidateNested({ each: true }) @Type(() => MovementDto) movements!: MovementDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CancelDto) cancelledPasses?: CancelDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ArrayUnique((b: BuyerItemsDto) => b?.buyer) @ValidateNested({ each: true }) @Type(() => BuyerItemsDto) buyerItems?: BuyerItemsDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ArrayUnique((b: BuyerPlacesDto) => b?.buyer) @ValidateNested({ each: true }) @Type(() => BuyerPlacesDto) places?: BuyerPlacesDto[];
}

const day = (s?: string | null) => (s ? new Date(`${s}T00:00:00.000Z`) : null);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
const ITEMS = { items: { orderBy: { sortNo: 'asc' as const } } };
type JobRow = Prisma.TrimsJobGetPayload<{ include: { items: true } }>;
/** A first load sends the newest history only; older lines stay in the database. */
const HISTORY = 20_000;

/** Same shape as the screens use. Balances and job status are worked out there from these figures. */
function jobOut({ createdRevision: _c, sortNo: _s, revision: _r, items, ...j }: JobRow) {
  return {
    ...j, shipmentDate: ymd(j.shipmentDate) ?? '', ccd: ymd(j.ccd), requestDate: ymd(j.requestDate) ?? '', reviewRequestedAt: ymd(j.reviewRequestedAt), acceptedAt: ymd(j.acceptedAt),
    items: items.map(({ jobId: _j, sortNo: _n, ...it }) => ({
      ...it, consumption: Number(it.consumption), requiredQty: Number(it.requiredQty), wastagePct: Number(it.wastagePct), totalOrderQty: Number(it.totalOrderQty), perPiece: it.perPiece === null ? undefined : Number(it.perPiece), pieces: it.pieces ?? undefined,
      receivedQty: Number(it.receivedQty), deliveredQty: Number(it.deliveredQty), leftoverQty: Number(it.leftoverQty), lastUpdated: ymd(it.lastUpdated),
    })),
  };
}
const stockOf = (j: JobRow) => ({ id: j.id, jobNo: j.jobNo, items: j.items.map((i) => ({ id: i.id, itemName: i.itemName, receivedQty: Number(i.receivedQty), deliveredQty: Number(i.deliveredQty), qualityStatus: i.qualityStatus, failRemarks: i.failRemarks })) });

/** Trims & Accessories Store: jobs, shelves, gate passes and the stock ledger, shared by every computer and the TV. */
@Controller('trims')
@UseGuards(JwtAuthGuard)
export class TrimsController {
  constructor(private prisma: PrismaService) {}

  /** Everything that changed after revision `since`; the whole store for 0. Screens ask every few seconds. */
  @Get('changes')
  async changes(@Query('since') since: string | undefined, @Req() req: any) {
    const from = Math.max(0, Math.trunc(Number(since)) || 0);
    return this.prisma.$transaction((tx) => this.delta(tx, from, actorOf(req)), { isolationLevel: 'RepeatableRead', timeout: 30_000 });
  }

  /** The lists of common items that the store changed, for the merchandiser's trims list. */
  @Get('buyer-items')
  buyerItems() {
    return this.prisma.trimsBuyerItems.findMany({ select: { buyer: true, items: true }, orderBy: { buyer: 'asc' } });
  }

  /** One save: all of it or nothing. 409 = someone else changed the same job or rack first; the screen applies its change again on the new data. */
  @Post('changes')
  async save(@Body() dto: ChangeDto, @Req() req: any) {
    const a = actorOf(req);
    requireRole(a, TRIMS_ROLES, 'Trims Store entry');
    return this.prisma.$transaction(async (tx) => {
      await lockStore(tx);
      if (await tx.trimsChange.findUnique({ where: { clientRef: dto.clientRef } })) return this.delta(tx, dto.base, a);
      const revision = await storeRevision(tx) + 1;
      if (dto.base >= revision) throw new ConflictException('The store data was replaced. Reload the page.');

      if (dto.kind === 'RESTORE') await this.clear(tx, a, revision);
      const ids = dto.jobs.map((j) => j.id);
      if (new Set([...ids, ...dto.deletedJobIds]).size !== ids.length + dto.deletedJobIds.length) throw new BadRequestException('A job is listed twice');
      const old = new Map((await tx.trimsJob.findMany({ where: { id: { in: [...ids, ...dto.deletedJobIds] } }, include: ITEMS })).map((j) => [j.id, j]));
      await this.checkFresh(tx, dto, old);
      const cancelled = await this.toCancel(tx, dto);
      this.check(dto, old, cancelled);
      await this.write(tx, dto, old, revision, a);
      for (const p of cancelled) {
        await tx.trimsGatePass.update({ where: { no: p.no }, data: { cancelledAt: new Date(), cancelledBy: a.name ?? null, cancelReason: p.reason, revision } });
        await audit(tx, a, 'TRIMS_GATE_PASS_CANCELLED', 'TRIMS_GATE_PASS', p.no, { lines: p.lines }, { reason: p.reason });
      }
      if (dto.kind === 'RESTORE') await sendWaiting(tx, revision);
      if (dto.kind === 'CHANGE') await answerLists(tx, dto.jobs.flatMap((j) => {
        const was = old.get(j.id), lineIds = (was?.items ?? []).flatMap((i) => i.checklistLineId ?? []);
        return lineIds.length && was!.checklistStatus !== j.checklistStatus && j.checklistStatus !== 'PENDING_REVIEW' ? [{ checklistStatus: j.checklistStatus, storeReviewNote: j.storeReviewNote, lineIds }] : [];
      }));
      await tx.trimsChange.create({ data: { revision, clientRef: dto.clientRef, kind: dto.kind, deletedJobIds: dto.deletedJobIds, createdById: a.id, createdByName: a.name } });
      return this.delta(tx, dto.base, a);
    }, { timeout: 60_000, maxWait: 15_000 });
  }

  private async delta(tx: Tx, since: number, a: Actor) {
    const revision = await storeRevision(tx);
    const canWrite = canAct(a.roles, TRIMS_ROLES);
    const none = { revision, canWrite, full: false, jobs: [], deletedJobIds: [] as string[], racks: [], gatePasses: [], movements: [], buyerItems: [], places: [] };
    if (since === revision && revision > 0) return none;
    const later = await tx.trimsChange.findMany({ where: { revision: { gt: since } }, select: { kind: true, deletedJobIds: true } });
    // After a restore, or when the browser is ahead of a database brought back from a backup, only the whole store is right.
    const full = since === 0 || since > revision || later.some((c) => c.kind === 'RESTORE');
    const where = full ? {} : { revision: { gt: since } };
    const [jobs, racks, gatePasses, movements, buyerItems, places] = [
      await tx.trimsJob.findMany({ where, include: ITEMS, orderBy: [{ createdRevision: 'desc' }, { sortNo: 'asc' }] }),
      await tx.trimsRack.findMany({ where, orderBy: { sortNo: 'asc' } }),
      await tx.trimsGatePass.findMany({ where, orderBy: [{ revision: 'desc' }, { sortNo: 'asc' }], take: HISTORY }),
      await tx.trimsMovement.findMany({ where, orderBy: [{ revision: 'desc' }, { sortNo: 'asc' }], take: HISTORY }),
      await tx.trimsBuyerItems.findMany({ where, select: { buyer: true, items: true }, orderBy: { buyer: 'asc' } }),
      await tx.trimsBuyerPlaces.findMany({ where, select: { buyer: true, places: true }, orderBy: { buyer: 'asc' } }),
    ];
    return {
      ...none, full, buyerItems, places, jobs: jobs.map(jobOut), deletedJobIds: full ? [] : [...new Set(later.flatMap((c) => c.deletedJobIds))],
      racks: racks.map(({ revision: _r, sortNo: _s, ...r }) => r),
      gatePasses: gatePasses.map(({ revision: _r, sortNo: _s, ...p }) => p),
      movements: movements.map(({ revision: _r, sortNo: _s, createdById: _b, createdByName, ...m }) => ({ ...m, day: ymd(m.day), qty: Number(m.qty), by: createdByName })),
    };
  }

  /** A restore replaces the whole store. The store may do it only to start; later it needs an admin. */
  private async clear(tx: Tx, a: Actor, revision: number) {
    if (revision > 1) requireRole(a, ['ADMIN'], 'Replacing all Trims Store data');
    const [jobs, movements] = [await tx.trimsJob.count(), await tx.trimsMovement.count()];
    await tx.trimsMovement.deleteMany(); await tx.trimsGatePass.deleteMany(); await tx.trimsJob.deleteMany(); await tx.trimsRack.deleteMany(); await tx.trimsBuyerItems.deleteMany(); await tx.trimsBuyerPlaces.deleteMany();
    await audit(tx, a, 'TRIMS_STORE_RESTORED', 'TRIMS_STORE', String(revision), { jobs, movements }, null);
  }

  private async checkFresh(tx: Tx, dto: ChangeDto, old: Map<string, JobRow>) {
    if (dto.kind === 'RESTORE') return;
    const stale = () => { throw new ConflictException('Someone else changed this at the same time. Try again.'); };
    if ([...old.values()].some((j) => j.revision > dto.base)) stale();
    if (await tx.trimsChange.count({ where: { revision: { gt: dto.base }, kind: 'RESTORE' } })) stale();
    if (dto.racks.length && await tx.trimsRack.count({ where: { rackId: { in: dto.racks.map((r) => r.rackId) }, revision: { gt: dto.base } } })) stale();
    if (dto.buyerItems?.length && await tx.trimsBuyerItems.count({ where: { buyer: { in: dto.buyerItems.map((b) => b.buyer) }, revision: { gt: dto.base } } })) stale();
    if (dto.places?.length && await tx.trimsBuyerPlaces.count({ where: { buyer: { in: dto.places.map((b) => b.buyer) }, revision: { gt: dto.base } } })) stale();
    if (dto.gatePasses.length && await tx.trimsGatePass.count({ where: { no: { in: dto.gatePasses.map((p) => p.no) } } })) stale();
    const missing = [...dto.jobs.map((j) => j.id), ...dto.deletedJobIds].filter((id) => !old.has(id));
    if (missing.length && await tx.trimsChange.count({ where: { revision: { gt: dto.base }, deletedJobIds: { hasSome: missing } } })) stale();
    const twin = await tx.trimsJob.findFirst({
      where: { id: { notIn: [...dto.jobs.map((j) => j.id), ...dto.deletedJobIds] }, OR: dto.jobs.filter((j) => { const o = old.get(j.id); return !o || o.jobNo !== j.jobNo || o.buyer !== j.buyer; }).map((j) => ({ jobNo: { equals: j.jobNo, mode: 'insensitive' as const }, buyer: { equals: j.buyer, mode: 'insensitive' as const } })) },
      select: { jobNo: true, revision: true },
    });
    if (twin && twin.revision > dto.base) stale();
    if (twin) throw new BadRequestException(`Job ${twin.jobNo} already exists`);
  }

  private async toCancel(tx: Tx, dto: ChangeDto) {
    const asked = new Map((dto.cancelledPasses ?? []).map((p) => [p.no, p.reason]));
    if (!asked.size) return [];
    if (dto.kind !== 'CHANGE') throw new BadRequestException('A gate pass is cancelled on its own');
    const found = await tx.trimsGatePass.findMany({ where: { no: { in: [...asked.keys()] } } });
    if (found.length !== asked.size) throw new BadRequestException('Gate pass not found');
    const done = found.find((p) => p.cancelledAt);
    if (done) throw new BadRequestException(`Gate pass ${done.no} is already cancelled`);
    return found.map((p) => ({ no: p.no, reason: asked.get(p.no)!, lines: p.lines as unknown as PassLineDto[] }));
  }

  private check(dto: ChangeDto, old: Map<string, JobRow>, cancelled: { no: string; lines: PassLineDto[] }[]) {
    const fail = (m: string | null | undefined) => { if (m) throw new BadRequestException(m); };
    const seen = new Set<string>();
    for (const j of dto.jobs) {
      const key = `${j.buyer}|${j.jobNo}`.toUpperCase();
      if (seen.has(key)) fail(`Job ${j.jobNo} is listed twice`);
      seen.add(key);
    }
    const moves = dto.kind === 'RESTORE' ? [] : dto.movements;
    if (dto.kind === 'IMPORT' && moves.length) fail('An import cannot carry stock movements');
    const today = factoryToday();
    for (const m of moves) { fail(checkMovement(m, today)); if (!seen.has(`${m.buyer}|${m.jobNo}`.toUpperCase())) fail(`${m.itemName}: job ${m.jobNo} is not in this save`); }
    for (const j of dto.jobs) { const row = old.get(j.id); fail(checkJob(dto.kind, row ? stockOf(row) : null, j, moves.filter((m) => m.jobId === j.id))); }
    const known = new Set(dto.jobs.map((j) => j.id));
    if (moves.some((m) => !known.has(m.jobId!))) fail('A stock movement has no job');
    if (dto.kind !== 'RESTORE') fail(checkGatePasses(dto.gatePasses, moves, cancelled));
    for (const id of dto.deletedJobIds) { const j = old.get(id); if (j && stockOf(j).items.some((i) => i.receivedQty > 0)) fail(`Job ${j.jobNo}: received goods, cannot be deleted`); if (j?.items.some((i) => i.checklistLineId)) fail(`Job ${j.jobNo} came from merchandising. Send the list back instead.`); }
  }

  private async write(tx: Tx, dto: ChangeDto, old: Map<string, JobRow>, revision: number, a: Actor) {
    const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 1000) }, (_, i) => list.slice(i * 1000, i * 1000 + 1000));
    if (dto.deletedJobIds.length) {
      await tx.trimsJob.deleteMany({ where: { id: { in: dto.deletedJobIds } } });
      for (const id of dto.deletedJobIds) if (old.has(id)) await audit(tx, a, 'TRIMS_JOB_DELETED', 'TRIMS_JOB', id, jobOut(old.get(id)!), null);
    }
    const header = ({ items: _i, id: _id, ...j }: JobDto) => {
      const acceptedNow = dto.kind === 'CHANGE' && j.checklistStatus === 'ACCEPTED' && old.get(_id)?.checklistStatus !== 'ACCEPTED';
      return {
        ...j, storeReviewNote: j.storeReviewNote ?? null, acceptedBy: acceptedNow ? a.name ?? j.acceptedBy ?? null : j.acceptedBy ?? null,
        shipmentDate: day(j.shipmentDate), ccd: day(j.ccd), requestDate: day(j.requestDate), reviewRequestedAt: day(j.reviewRequestedAt), acceptedAt: day(j.acceptedAt), revision,
      };
    };
    const fresh = dto.jobs.map((j, i) => ({ j, i })).filter(({ j }) => !old.has(j.id));
    for (const part of chunks(fresh)) await tx.trimsJob.createMany({ data: part.map(({ j, i }) => ({ id: j.id, ...header(j), createdRevision: revision, sortNo: i })) });
    for (const j of dto.jobs) if (old.has(j.id)) await tx.trimsJob.update({ where: { id: j.id }, data: header(j) });
    await tx.trimsItem.deleteMany({ where: { jobId: { in: dto.jobs.filter((j) => old.has(j.id)).map((j) => j.id) } } });
    // The link to the merchandiser's list is the server's own; a screen can bring it back only after a restore.
    const links = new Map([...old.values()].flatMap((j) => j.items.map((i) => [`${j.id}|${i.id}`, i.checklistLineId] as const)));
    const items = dto.jobs.flatMap((j) => j.items.map((it, sortNo) => ({ ...it, leftoverQty: it.leftoverQty ?? 0, openingLots: it.openingLots?.length ? toJson(it.openingLots) : undefined, checklistLineId: links.get(`${j.id}|${it.id}`) ?? it.checklistLineId ?? null, jobId: j.id, sortNo, lastUpdated: day(it.lastUpdated) })));
    for (const part of chunks(items)) await tx.trimsItem.createMany({ data: part });

    for (const [i, r] of dto.racks.entries()) {
      const data = { side: r.side, dedicatedBuyer: r.dedicatedBuyer, zone: r.zone, shelves: r.shelves.map((x) => ({ shelfNo: x.shelfNo })), revision };
      await tx.trimsRack.upsert({ where: { rackId: r.rackId }, create: { rackId: r.rackId, sortNo: i, ...data }, update: data });
    }
    for (const { buyer, items: list } of dto.buyerItems ?? []) {
      const data = { items: list.map((x) => ({ name: x.name, unit: x.unit })), revision };
      await tx.trimsBuyerItems.upsert({ where: { buyer }, create: { buyer, ...data }, update: data });
    }
    for (const { buyer, places: list } of dto.places ?? []) {
      const data = { places: list.map((x) => ({ item: x.item, rackNo: x.rackNo, shelfNo: x.shelfNo })), revision };
      await tx.trimsBuyerPlaces.upsert({ where: { buyer }, create: { buyer, ...data }, update: data });
    }
    const now = new Date(), restore = dto.kind === 'RESTORE', known = new Set(dto.jobs.map((j) => j.id));
    for (const part of chunks(dto.gatePasses.map(({ cancelledAt, cancelledBy, cancelReason, ...p }, sortNo) => ({ ...p, ...(restore && cancelledAt ? { cancelledAt: new Date(cancelledAt), cancelledBy, cancelReason } : {}), issuedAt: restore ? new Date(p.issuedAt) : now, lines: toJson(p.lines), revision, sortNo })))) await tx.trimsGatePass.createMany({ data: part });
    const moves = dto.movements.map(({ by, ...m }, sortNo) => ({
      ...m, jobId: m.jobId && known.has(m.jobId) ? m.jobId : null, at: restore ? new Date(m.at) : now, day: day(m.day)!, revision, sortNo,
      createdById: restore ? null : a.id, createdByName: restore ? by ?? null : a.name ?? null,
    }));
    for (const part of chunks(moves)) await tx.trimsMovement.createMany({ data: part });
  }
}
