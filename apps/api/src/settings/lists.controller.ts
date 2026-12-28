import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { listKeyOf, LIST_ADMINS, LISTS, listRows, ListRow, listValues, mayChange, sizeSet } from './lists';

const LONGEST = 120, MOST = 1000;
export class AddDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(MOST) @IsString({ each: true }) @MaxLength(LONGEST, { each: true }) values!: string[]; }
export class ChangeDto { /** the value as it is in the list now */ @IsString() @MaxLength(200) was!: string; @IsString() @MaxLength(LONGEST) value!: string; @IsBoolean() active!: boolean; }
const clean = (v: string) => v.trim().replace(/\s+/g, ' ');
const sizesOk = (key: string, value: string) => { if (key === 'SIZE_SET' && !sizeSet(value)) throw new BadRequestException('Write a name, a colon and the sizes: OVS, age: 5-6, 6-7, 7-8'); if (key === 'SEASON' && !sizeSet(value)) throw new BadRequestException('Write the buyer, a colon and the seasons in the order of their numbers: OVS: Spring, Summer'); };
const nameOf = (key: string) => (Object.hasOwn(LISTS, key) ? `${LISTS[key].group}: ${LISTS[key].name}` : key);

/** What every page needs: the values of all lists that fill a drop-down. */
export async function allLists(prisma: Pick<PrismaService, 'referenceValue'>) {
  const rows = await prisma.referenceValue.findMany({ where: { category: { in: Object.keys(LISTS) } }, select: { category: true, value: true, active: true } }), by = new Map<string, ListRow[]>();
  for (const r of rows) by.set(r.category, [...(by.get(r.category) || []), r]);
  return Object.fromEntries(Object.keys(LISTS).map((k) => [k, listValues(k, by.get(k) || [])]));
}

/** The lists behind the drop-downs (base /api/masters/lists). A value is switched off, never deleted: old records keep the name they were saved with. */
@Controller('masters/lists')
@UseGuards(JwtAuthGuard)
export class ListsController {
  constructor(private prisma: PrismaService) {}

  /** Lists that came with an Excel import and fill no drop-down. */
  @Get()
  async imported() {
    const rows = await this.prisma.referenceValue.groupBy({ by: ['category'], where: { category: { notIn: Object.keys(LISTS) } }, _count: { category: true }, orderBy: { category: 'asc' } });
    return rows.map((r) => ({ key: r.category, count: r._count.category }));
  }

  @Get(':key')
  async one(@Param('key') key: string, @Req() req: any) {
    const [saved, used] = await Promise.all([this.saved(key), this.used(key)]), rows = listRows(key, saved), has = new Set(rows.map((r) => listKeyOf(r.value)));
    return { can: mayChange(key, actorOf(req).roles), rows: [...rows.map((r) => ({ ...r, used: used.get(listKeyOf(r.value))?.count || 0 })), ...[...used].filter(([k]) => !has.has(k)).map(([, u]) => ({ value: u.value, active: null, fixed: false, used: u.count })).sort((a, b) => b.used - a.used)] };
  }

  /** Adds one value from a drop-down, or many from the list page. A value that was switched off comes back. */
  @Post(':key')
  async add(@Param('key') key: string, @Body() dto: AddDto, @Req() req: any) {
    const a = this.allowed(key, req), values = [...new Map(dto.values.map(clean).filter(Boolean).map((v) => [listKeyOf(v), v])).values()];
    if (!values.length) throw new BadRequestException('Enter the name');
    values.forEach((v) => sizesOk(key, v));
    return this.locked(key, async (tx) => {
      const now = new Map(listRows(key, await this.saved(key, tx)).map((r) => [listKeyOf(r.value), r])), fresh = values.filter((v) => !now.get(listKeyOf(v))?.active);
      if (!fresh.length) throw new ConflictException(`${now.get(listKeyOf(values[0]))!.value} is already in the list`);
      for (const value of fresh) await this.put(tx, key, value, true);
      await audit(tx, a, 'LIST_VALUE_ADDED', 'REFERENCE_VALUE', key, null, { list: nameOf(key), added: fresh.slice(0, 50).join(', '), ...(fresh.length > 50 ? { count: fresh.length } : {}) });
      return { added: fresh.length, values: listValues(key, await this.saved(key, tx)) };
    });
  }

  @Put(':key')
  async change(@Param('key') key: string, @Body() dto: ChangeDto, @Req() req: any) {
    const a = this.allowed(key, req), value = clean(dto.value); if (!value) throw new BadRequestException('Enter the name'); sizesOk(key, value);
    return this.locked(key, async (tx) => {
      const rows = listRows(key, await this.saved(key, tx)), from = listKeyOf(dto.was), to = listKeyOf(value), was = rows.find((r) => listKeyOf(r.value) === from), twin = to !== from && rows.find((r) => listKeyOf(r.value) === to);
      if (!was) throw new NotFoundException('This value is no longer in the list');
      if (was.fixed) throw new BadRequestException(`${was.value} is used by the ERP itself and stays as it is`);
      if (twin) throw new ConflictException(`${twin.value} is already in the list${twin.active ? '' : ', switched off'}`);
      if (to !== from) {
        // A start value, and a name in saved records, would come back by itself, so it stays in the list switched off
        if (LISTS[key]?.start?.some((s) => listKeyOf(s) === from) || (await this.used(key)).has(from)) await this.put(tx, key, was.value, false); else await tx.referenceValue.deleteMany({ where: { category: key, normalized: from } });
      }
      await this.put(tx, key, value, dto.active);
      await audit(tx, a, 'LIST_VALUE_CHANGED', 'REFERENCE_VALUE', key, { list: nameOf(key), value: was.value, active: was.active }, { list: nameOf(key), value, active: dto.active });
      return { values: listValues(key, await this.saved(key, tx)) };
    });
  }

  private allowed(key: string, req: any) {
    const a = actorOf(req); requireRole(a, Object.hasOwn(LISTS, key) ? [...LIST_ADMINS, ...LISTS[key].roles] : LIST_ADMINS, 'This list');
    if (!/^[A-Z0-9_]{2,60}$/.test(key)) throw new NotFoundException('List not found');
    return a;
  }
  private saved(key: string, tx: Pick<PrismaService, 'referenceValue'> = this.prisma) { return tx.referenceValue.findMany({ where: { category: key }, select: { value: true, active: true } }); }
  private put(tx: Pick<PrismaService, 'referenceValue'>, category: string, value: string, active: boolean) { const normalized = listKeyOf(value); return tx.referenceValue.upsert({ where: { category_normalized: { category, normalized } }, update: { value, active }, create: { category, value, normalized, active, source: 'SETUP' } }); }
  private locked<T>(key: string, run: (tx: any) => Promise<T>) { return this.prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`list ${key}`}))`; return run(tx); }); }

  /** Names that were typed in the records, with how often, so that a list need not be written again. The most used spelling stands for all. */
  private async used(key: string) {
    const db = this.prisma, out = new Map<string, { value: string; count: number }>(), top = new Map<string, number>();
    const take = (rows: { v: string | null; n: number | bigint }[]) => { for (const r of rows) { const value = clean(String(r.v || '')), k = value && listKeyOf(value), n = Number(r.n); if (!k || value.length > LONGEST) continue; const u = out.get(k); if (!u) { out.set(k, { value, count: n }); top.set(k, n); } else { u.count += n; if (n > top.get(k)!) { u.value = value; top.set(k, n); } } } };
    type R = { v: string | null; n: bigint }[];
    const outside: Record<string, [entry: string, order: string]> = { SUPPLIER_PRINTING: ['PRINT_%', 'PRINTING'], SUPPLIER_EMBROIDERY: ['EMB_%', 'EMBROIDERY'], SUPPLIER_WASH: ['', 'WASH'], SUPPLIER_SEWING: ['', 'SEWING'], SUPPLIER_OTHER: ['', 'OTHER'], FORWARDER: ['SHIP', ''] };
    if (outside[key]) {
      const [entry, order] = outside[key];
      take(await db.$queryRaw<R>`SELECT party AS v, count(*) AS n FROM "ProductionEntry" WHERE process LIKE ${entry} AND party IS NOT NULL GROUP BY 1`);
      take(await db.$queryRaw<R>`SELECT data->>'vendorName' AS v, count(*) AS n FROM "PlanningRecord" WHERE kind = 'SUBCONTRACT' AND data->>'processType' = ${order} GROUP BY 1`);
    }
    if (key === 'SUPPLIER_YARN') take(await db.$queryRaw<R>`SELECT supplier AS v, count(*) AS n FROM "YarnPurchaseLine" GROUP BY 1`);
    if (key === 'SUPPLIER_KNITTING') take(await db.$queryRaw<R>`SELECT factory AS v, count(*) AS n FROM (SELECT factory FROM "KnitOutsideAllocation" UNION ALL SELECT factory FROM "KnitFactoryBooking") x GROUP BY 1`);
    if (key === 'SUPPLIER_TRIMS') take(await db.$queryRaw<R>`SELECT "supplierName" AS v, count(*) AS n FROM "TrimsItem" GROUP BY 1`);
    if (key === 'TRIMS_ITEM') take(await db.$queryRaw<R>`SELECT coalesce("baseName", "itemName") AS v, count(*) AS n FROM "TrimsItem" GROUP BY 1`);
    if (key === 'COLOUR') take(await db.$queryRaw<R>`SELECT color AS v, count(DISTINCT "styleId") AS n FROM "StyleBreakdown" GROUP BY 1`);
    if (key === 'MACHINE_PROBLEM') take(await db.$queryRaw<R>`SELECT problem AS v, count(*) AS n FROM "MachineBreakdown" GROUP BY 1`);
    return out;
  }
}
