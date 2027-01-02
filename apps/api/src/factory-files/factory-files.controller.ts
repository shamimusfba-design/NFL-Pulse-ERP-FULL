import { BadRequestException, Body, Controller, Get, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsObject, IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, requireRole, toJson } from '../merch/merch.common';
import { PlanningController } from '../planning';
import { PrismaService } from '../prisma.service';
import { applyFiles, backup, restore } from './apply';
import { addDays } from './cells';
import { Kind, KINDS, Piece, readFactoryFile } from './readers';
import { track } from '../history/undo';

class ApplyDto { @IsOptional() @IsBoolean() clear?: boolean; @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/) shippedTo?: string; }
class RestoreDto { @IsOptional() made?: string; @IsObject() tables!: Record<string, unknown[]>; }
const WHO = ['PLANNING'], today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

/**
 * The factory's own Excel reports, all of them, into every section at once (base /api/factory-files).
 *  GET  /         the reports that are here and what the last import did
 *  POST /file     reads one workbook and keeps it; nothing in the ERP changes yet
 *  POST /apply    puts the newest reports together by job; { clear: true } removes the job data that is there first,
 *                { shippedTo: day } counts jobs with a ship date up to that day as shipped
 *  GET  /backup   all job data as one file, POST /restore puts it back
 */
@Controller('factory-files')
@UseGuards(JwtAuthGuard)
export class FactoryFilesController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) {
    requireRole(actorOf(req), [...WHO, 'MANAGEMENT'], 'Factory reports');
    const [files, result, orders] = await Promise.all([
      this.prisma.factoryFile.findMany({ where: { kind: { not: 'RESULT' } }, select: { kind: true, part: true, reportDate: true, fileName: true, rows: true, uploadedAt: true, uploadedByName: true }, orderBy: { reportDate: 'desc' } }),
      this.prisma.factoryFile.findUnique({ where: { kind_part: { kind: 'RESULT', part: '' } } }), this.prisma.order.count(),
    ]);
    return { orders, result: result?.data || null, kinds: Object.entries(KINDS).map(([kind, name]) => { const own = files.filter((f) => f.kind === kind), last = own.reduce<Date | null>((d, f) => (!d || f.uploadedAt > d ? f.uploadedAt : d), null); return { kind, name, date: own[0]?.reportDate || '', from: own[own.length - 1]?.reportDate || '', parts: own.length, rows: own.reduce((s, f) => s + f.rows, 0), file: own.find((f) => f.uploadedAt === last)?.fileName || '', uploadedAt: last, by: own[0]?.uploadedByName || '' }; }) };
  }

  @Post('file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 40 * 1024 * 1024 } }))
  async file(@UploadedFile() file: any, @Req() req: any) {
    const a = actorOf(req); requireRole(a, WHO, 'Factory reports'); if (!file?.buffer) throw new BadRequestException('Choose the Excel file');
    const name = String(file.originalname || 'report').slice(0, 200); let pieces: Piece[]; try { pieces = readFactoryFile(file.buffer, today()); } catch { throw new BadRequestException(`${name} cannot be opened as Excel`); }
    if (!pieces.length) return { file: name, known: false, reports: [] };
    const reports: { kind: string; name: string; from: string; to: string; rows: number; older?: string }[] = [], max = addDays(today(), 1);
    for (const kind of new Set<Kind>(pieces.map((p) => p.kind))) {
      const own = pieces.filter((p) => p.kind === kind).map((p) => ({ ...p, date: p.date && p.date <= max ? p.date : '', part: p.kind === 'CUTTING' ? p.date : p.kind === 'SAMPLES' ? p.extra.month : p.part })), days = own.map((p) => p.date).filter(Boolean).sort(), info = { kind, name: KINDS[kind], from: days[0] || '', to: days[days.length - 1] || '', rows: own.reduce((s, p) => s + p.rows.length, 0) };
      const last = (await this.prisma.factoryFile.findFirst({ where: { kind }, orderBy: { reportDate: 'desc' }, select: { reportDate: true } }))?.reportDate || '';
      if (last && info.to && info.to < last && !['MIS', 'EXPORT', 'END_LINE', 'LINE_AUDIT', 'OQL', 'NEEDLE', 'CUT_FEEDBACK'].includes(kind)) { reports.push({ ...info, older: last }); continue; } // last month's file must not take the place of today's
      await this.prisma.$transaction(async (tx) => {
        await track(tx, a, 'FACTORY', name, kind);
        // Of older cutting reports only the pieces of their own day are still needed; the totals come from the newest.
        if (kind === 'CUTTING') for (const o of await tx.factoryFile.findMany({ where: { kind, part: { lt: own[0].part } } })) { const rows = (o.data as any[]).filter((r) => r.cutToday || r.sentToday || r.backToday || r.inToday); if (rows.length < o.rows) await tx.factoryFile.update({ where: { id: o.id }, data: { data: toJson(rows), rows: rows.length } }); }
        if (kind === 'SAMPLES') await tx.factoryFile.deleteMany({ where: { kind, part: { lt: own[0].part } } });
        for (const p of own) { const data = { reportDate: p.date, fileName: name, rows: p.rows.length, data: toJson(p.rows), uploadedAt: new Date(), uploadedByName: a.name || null }; await tx.factoryFile.upsert({ where: { kind_part: { kind, part: p.part } }, update: data, create: { kind, part: p.part, ...data } }); }
      }, { timeout: 120_000 });
      reports.push(info);
    }
    return { file: name, known: true, reports };
  }

  @Post('apply')
  async apply(@Req() req: any, @Body() b: ApplyDto) {
    const a = actorOf(req); requireRole(a, b.clear ? [] : WHO, b.clear ? 'Clearing the job data' : 'Factory reports');
    try { const done = await applyFiles(this.prisma, a, today(), !!b.clear, b.shippedTo); await new PlanningController(this.prisma).fitSheetPlans(a.id); return done; } catch (e: any) { if (/first$/.test(e?.message || '')) throw new BadRequestException(e.message); throw e; }
  }

  @Get('backup')
  async save(@Req() req: any) { requireRole(actorOf(req), [], 'Backup of the job data'); return backup(this.prisma); }

  @Post('restore')
  async put(@Req() req: any, @Body() b: RestoreDto) { const a = actorOf(req); requireRole(a, [], 'Restoring the job data'); try { await restore(this.prisma, a, b); } catch (e: any) { if (/backup/.test(e?.message || '')) throw new BadRequestException(e.message); throw e; } return { restored: true }; }
}
