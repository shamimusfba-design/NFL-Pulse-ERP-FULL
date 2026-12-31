import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import * as XLSX from 'xlsx';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { BankRow, PART_PREFIX, readSmvBank } from './bulletin.sheet';
import { track } from '../history/undo';

const PARTS = ['SEWING', 'HAND', 'FINISHING'] as const;
class OperationDto {
  @IsOptional() @IsString() id?: string;
  @IsIn(PARTS) part!: (typeof PARTS)[number];
  /** the number of the data bank; hand work starts with H, finishing with F */
  @IsString() @MaxLength(20) @Matches(/^[A-Za-z]{0,3}\d{1,3}(\.\d{1,3})?$/, { message: 'The code looks like 1.10' }) code!: string;
  @IsOptional() @IsString() @MaxLength(80) groupName?: string;
  @IsString() @MaxLength(120) operation!: string;
  @IsOptional() @IsString() @MaxLength(60) machineType?: string;
  @IsOptional() @IsString() @MaxLength(120) fabric?: string;
  @IsOptional() @IsString() @MaxLength(80) item?: string;
  @IsOptional() @IsString() @MaxLength(40) stitchLength?: string;
  @Type(() => Number) @IsNumber() @Min(0.001) @Max(100) smv!: number;
  @IsOptional() @IsBoolean() estimated?: boolean;
  @IsOptional() @IsDateString() studiedOn?: string;
  @IsOptional() @IsString() @MaxLength(200) remarks?: string;
}
const FIELDS = ['part', 'groupName', 'operation', 'machineType', 'fabric', 'item', 'stitchLength', 'smv', 'estimated', 'studiedOn', 'remarks'] as const;
const plain = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? '');
const differs = (a: Record<string, any>, b: Record<string, any>) => FIELDS.some((k) => plain(a[k]) !== plain(b[k]));

/** Standard minutes of every operation that IE has timed. A bulletin takes its processes from here. */
@Controller('ie-smv-bank')
@UseGuards(JwtAuthGuard)
export class SmvBankController {
  constructor(private prisma: PrismaService) {}

  /** `used` counts the released bulletins with the code; `average` is the SMV they gave it. */
  @Get()
  async list() {
    const [rows, used] = await Promise.all([
      this.prisma.ieOperation.findMany({ where: { active: true } }),
      this.prisma.$queryRaw<{ code: string; used: number; average: number }[]>`
        SELECT o->>'code' AS code, count(DISTINCT s."id")::int AS used, round(avg((o->>'smv')::numeric), 3)::float AS average
        FROM "Style" s CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s."sourceMetadata"->'ieBulletin'->'operations') = 'array' THEN s."sourceMetadata"->'ieBulletin'->'operations' ELSE '[]'::jsonb END) o
        WHERE upper(s."sourceMetadata"->'ieBulletin'->>'status') IN ('RELEASED', 'COMPLETED') AND coalesce(o->>'code', '') <> '' GROUP BY 1`,
    ]);
    const by = new Map(used.map((u) => [u.code, u]));
    return rows.map((r) => ({ id: r.id, code: r.code, part: r.part, groupName: r.groupName, operation: r.operation, machineType: r.machineType, fabric: r.fabric, item: r.item, stitchLength: r.stitchLength, smv: r.smv, estimated: r.estimated, studiedOn: r.studiedOn?.toISOString().slice(0, 10) || null, remarks: r.remarks, updatedAt: r.updatedAt, by: r.updatedByName, used: by.get(r.code)?.used || 0, average: by.get(r.code)?.average ?? null }))
      .sort((a, b) => PARTS.indexOf(a.part as any) - PARTS.indexOf(b.part as any) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  }

  @Post()
  async save(@Body() dto: OperationDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'SMV data bank');
    const typed = dto.code.trim().toUpperCase(), code = /^\d/.test(typed) ? PART_PREFIX[dto.part] + typed : typed, operation = dto.operation.trim();
    if (!operation) throw new BadRequestException('Operation is empty');
    const data = { code, part: dto.part, groupName: dto.groupName?.trim() || '', operation, machineType: dto.machineType?.trim() || '', fabric: dto.fabric?.trim() || '', item: dto.item?.trim() || '', stitchLength: dto.stitchLength?.trim() || '', smv: dto.smv, estimated: !!dto.estimated, studiedOn: dto.studiedOn ? new Date(`${dto.studiedOn.slice(0, 10)}T00:00:00.000Z`) : null, remarks: dto.remarks?.trim() || '', active: true, updatedByName: a.name || null };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('smv-bank'))`;
      const same = await tx.ieOperation.findUnique({ where: { code } }), old = dto.id ? await tx.ieOperation.findUnique({ where: { id: dto.id } }) : null;
      if (dto.id && !old) throw new NotFoundException('Operation not found');
      if (same?.active && same.id !== dto.id) throw new BadRequestException(`Code ${code} is ${same.operation}`);
      if (same && !same.active && old) await tx.ieOperation.delete({ where: { id: same.id } });
      const id = old?.id || same?.id, row = id ? await tx.ieOperation.update({ where: { id }, data }) : await tx.ieOperation.create({ data });
      await audit(tx, a, 'IE_SMV_BANK_SAVED', 'IE_OPERATION', row.id, old || same, row);
      return row;
    });
  }

  /** The row stays in the table, so that the old bulletins keep their code. */
  @Post(':id/remove')
  async remove(@Param('id') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'SMV data bank');
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.ieOperation.findUnique({ where: { id } }); if (!old?.active) throw new NotFoundException('Operation not found');
      await tx.ieOperation.update({ where: { id }, data: { active: false, updatedByName: a.name || null } }); await audit(tx, a, 'IE_SMV_BANK_REMOVED', 'IE_OPERATION', id, old, null);
      return { ok: true };
    });
  }

  /** The factory's data bank workbook. With ?dryRun=1 nothing is saved. A code that is here already gets the values of the file; codes that are not in the file stay. */
  @Post('excel')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 40 * 1024 * 1024 } }))
  async excel(@UploadedFile() file: any, @Query('dryRun') dryRun: string | undefined, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'SMV data bank');
    if (!file?.buffer) throw new BadRequestException('Choose the Excel file');
    let book: XLSX.WorkBook; try { book = XLSX.read(file.buffer, { type: 'buffer', cellDates: true }); } catch { throw new BadRequestException('The file cannot be opened as Excel'); }
    const { rows, skipped, sheets } = readSmvBank(book); if (!rows.length) throw new BadRequestException('No SMV data bank found in this file');
    const data = (r: BankRow) => ({ ...r, studiedOn: r.studiedOn ? new Date(r.studiedOn) : null, active: true, updatedByName: a.name || null, sourceFileName: String(file.originalname).slice(0, 200) });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('smv-bank'))`;
      const have = new Map((await tx.ieOperation.findMany({ where: { code: { in: rows.map((r) => r.code) } } })).map((r) => [r.code, r]));
      const fresh = rows.filter((r) => !have.has(r.code)), changed = rows.filter((r) => { const h = have.get(r.code); return h && (!h.active || differs(h, data(r))); });
      const result = { rows: rows.length, added: fresh.length, changed: changed.length, skipped, sheets, changes: changed.slice(0, 200).map((r) => ({ code: r.code, operation: r.operation, from: have.get(r.code)!.smv, to: r.smv })) };
      if (dryRun) return { ...result, saved: 0 };
      await track(tx, a, 'SMV_BANK', file.originalname);
      if (fresh.length) await tx.ieOperation.createMany({ data: fresh.map(data) as Prisma.IeOperationCreateManyInput[] });
      for (const r of changed) await tx.ieOperation.update({ where: { code: r.code }, data: data(r) });
      await audit(tx, a, 'IE_SMV_BANK_EXCEL', 'IE_OPERATION', 'EXCEL', null, { file: file.originalname, added: fresh.length, changed: changed.length, changes: result.changes });
      return { ...result, saved: fresh.length + changed.length };
    }, { timeout: 60_000 });
  }
}
