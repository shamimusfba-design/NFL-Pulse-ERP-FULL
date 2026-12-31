import { BadRequestException, Controller, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { recount } from '../nfl-live/live.sync';
import { PrismaService } from '../prisma.service';
import { lineKey } from '../production/places';
import { IE_SHEET_NAME, IeSheet, readIeWorkbook } from './excel.rules';
import { QCO_DEFAULTS } from './floor.rules';
import { track } from '../history/undo';

const FACTORY = 'NFL';
/** Reads the factory's IE workbooks. With ?dryRun=1 nothing is saved. All rows are saved together, or none. */
@Controller('ie-excel')
@UseGuards(JwtAuthGuard)
export class IeExcelController {
  constructor(private prisma: PrismaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 40 * 1024 * 1024 } }))
  async read(@UploadedFile() file: any, @Query('dryRun') dryRun: string | undefined, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ['IE'], 'IE Excel import');
    if (!file?.buffer) throw new BadRequestException('Choose the Excel file');
    const rules = await this.prisma.ieQcoRule.findMany({ where: { active: true } });
    let sheet: IeSheet;
    try { sheet = readIeWorkbook(file.buffer, rules.length ? rules : QCO_DEFAULTS); } catch (e: any) { throw new BadRequestException(/zip|unsupported|corrupt/i.test(e.message) ? 'The file cannot be opened as Excel' : e.message); }
    const lines = new Map((await this.prisma.line.findMany({ where: { floor: { section: { code: { not: 'SEW-TNA' }, factory: { code: FACTORY } } } }, select: { name: true, floor: { select: { code: true } } } })).map((l) => [l.name.toUpperCase().replace(/\s+/g, ''), l.floor.code]));
    const rows = sheet.rows.map((r) => ({ ...r, factoryCode: FACTORY, floorCode: r.floorCode || lines.get(r.lineCode) || null, sourceFileName: String(file.originalname).slice(0, 200) })) as any[];
    const unknown = [...new Set(rows.filter((r) => !lines.has(r.lineCode)).map((r) => r.lineCode))], days = [...new Set(rows.map((r) => r.date.toISOString().slice(0, 10)))].sort();
    const result = { kind: IE_SHEET_NAME[sheet.kind], rows: rows.length, skipped: sheet.skipped, from: days[0], to: days[days.length - 1], days: days.length, unknownLines: unknown };
    if (dryRun) return { ...result, saved: 0 };
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ie-excel'))`;
      await track(tx, a, 'IE_EXCEL', file.originalname, sheet.kind);
      // The same days sent again replace what an earlier file brought. Rows typed on the screens stay.
      const imported = { factoryCode: FACTORY, sourceFileName: { not: null }, date: { in: days.map((d) => new Date(d)) }, lineCode: { in: [...new Set(rows.map((r) => r.lineCode as string))] } };
      if (sheet.kind === 'NPT') { await tx.ieNptRecord.deleteMany({ where: imported }); await tx.ieNptRecord.createMany({ data: rows }); }
      if (sheet.kind === 'QCO') {
        const jobs = new Map((await tx.style.findMany({ where: { order: { jobNo: { in: rows.flatMap((r) => (r.jobNo ? [r.jobNo] : [])) } } }, select: { id: true, order: { select: { jobNo: true } } } })).map((s) => [s.order.jobNo, s.id]));
        await tx.ieQcoRecord.deleteMany({ where: imported }); await tx.ieQcoRecord.createMany({ data: rows.map((r) => ({ ...r, styleId: jobs.get(r.jobNo) || null })) });
      }
      if (sheet.kind === 'MIS') { await tx.misPerformanceRecord.deleteMany({ where: imported }); await tx.misPerformanceRecord.createMany({ data: [...new Map(rows.map((r) => [`${+r.date}|${r.lineCode}|${r.jobNo}`, r as Prisma.MisPerformanceRecordCreateManyInput])).values()] }); }
      if (sheet.kind === 'PEOPLE') {
        await tx.ieActualAssignment.deleteMany({ where: { ...imported, sourceFileName: null, updatedByName: 'NFL Live' } }); // the file counts; NFL Live fills what it does not have
        const typed = new Set((await tx.ieActualAssignment.findMany({ where: { factoryCode: FACTORY, date: imported.date, sourceFileName: null, jobNo: '' }, select: { date: true, lineCode: true } })).map((r) => `${+r.date}|${r.lineCode}`));
        await tx.ieActualAssignment.deleteMany({ where: imported });
        await tx.ieActualAssignment.createMany({ data: rows.filter((r) => !typed.has(`${+r.date}|${r.lineCode}`)).map((r) => ({ ...r, jobNo: '', updatedByName: a.name || null })) });
      }
      await audit(tx, a, 'IE_EXCEL_IMPORT', 'IE', sheet.kind, null, { ...result, file: file.originalname });
    }, { timeout: 60_000 });
    if (sheet.kind === 'NPT' || sheet.kind === 'PEOPLE') await recount(this.prisma, [...new Map(rows.map((r) => [`${+r.date}|${r.lineCode}`, { date: r.date as Date, kinds: [sheet.kind === 'NPT' ? 'STOP' as const : 'PLAN' as const], key: lineKey(FACTORY, r.lineCode) }])).values()]);
    return { ...result, saved: rows.length };
  }
}
