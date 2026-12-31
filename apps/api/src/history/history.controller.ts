import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { applyFiles } from '../factory-files/apply';
import { actorOf, requireRole } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { recount } from '../nfl-live/live.sync';
import { PrismaService } from '../prisma.service';
import { lineKey } from '../production/places';
import { factoryToday } from '../trims/trims.rules';
import { KINDS } from './kinds';
import { SECTIONS, withoutMoney } from './sections';
import { takeBack } from './undo';
import { reasonIn, SLICE_NAME } from './describe';

class ReasonDto { @IsString() @MaxLength(300) reason!: string; }
const MOST = 1000, DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What was corrected in a section, by whom, from what to what and why; and its Excel imports, which can be taken back.
 *  GET  /history/:section?from&to       changes of the section and its imports
 *  POST /history/imports/:id/take-back  { reason }: rows that were worked on since stay and are named
 */
@Controller('history')
@UseGuards(JwtAuthGuard)
export class HistoryController {
  constructor(private prisma: PrismaService) {}

  @Get(':section')
  async show(@Param('section') section: string, @Req() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    const a = actorOf(req), s = Object.hasOwn(SECTIONS, section) ? SECTIONS[section] : undefined; if (!s) throw new NotFoundException('This section has no history'); if (s.roles) requireRole(a, s.roles, 'This history'); if ([from, to].some((d) => d && !DAY.test(d))) throw new BadRequestException('Invalid date');
    const createdAt = { ...(from && { gte: new Date(`${from}T00:00:00+06:00`) }), ...(to && { lte: new Date(`${to}T23:59:59.999+06:00`) }) }, last = { orderBy: { createdAt: 'desc' as const }, take: MOST }, full = canAct(a.roles, ['MANAGEMENT']);
    const or = [...(s.types ? [{ entityType: { in: s.types } }] : []), ...(s.actions || []).map((x) => ({ entityType: 'STYLE', action: { startsWith: x } })), ...(s.steps || []).map((x) => ({ action: 'PRODUCTION_ENTRY_REVERSED', before: { path: ['process'], equals: x } })), ...(s.imports ? [{ action: 'IMPORT_TAKEN_BACK' }] : [])];
    const [log, store, dye, runs] = await Promise.all([
      or.length ? this.prisma.auditLog.findMany({ where: { createdAt, OR: or }, include: { user: { select: { name: true } } }, ...last }) : [],
      s.stores ? this.prisma.storeChange.findMany({ where: { createdAt, desk: s.stores }, ...last }) : [],
      s.dyeing ? this.prisma.dyeingChange.findMany({ where: { createdAt, slice: { in: s.dyeing } }, ...last }) : [],
      s.imports ? this.prisma.importRun.findMany({ where: { kind: { in: s.imports } }, include: { _count: { select: { changes: true } } }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 200 }) : [],
    ]);
    // a record of a job, such as a line of the cutting plan, names its style itself
    const jobOf = (r: { entityId: string; before: unknown; after: unknown }): string => (r.before as any)?.styleId || (r.after as any)?.styleId || r.entityId;
    const ids = [...new Set(log.map(jobOf))], pick = { select: { jobNo: true, buyer: { select: { name: true } } } }, heads = new Map<string, { jobNo: string; buyer: string }>();
    if (ids.length) {
      for (const x of await this.prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, order: pick } })) heads.set(x.id, { jobNo: x.order.jobNo, buyer: x.order.buyer.name });
      for (const x of await this.prisma.order.findMany({ where: { id: { in: ids } }, select: { id: true, ...pick.select } })) heads.set(x.id, { jobNo: x.jobNo, buyer: x.buyer.name });
    }
    const seen = (v: unknown) => (full ? v : withoutMoney(v)), own = new Set(runs.map((r) => r.id)), newest = new Set<string>(), text = (r: { id: string; createdAt: Date; actorName: string | null; slice: string; summary: string }) => ({ id: r.id, at: r.createdAt, user: r.actorName || 'System', action: SLICE_NAME[r.slice] || r.slice, entityType: '', jobNo: '', buyer: '', before: null, after: { change: r.summary, reason: reasonIn(r.summary) } });
    return {
      changes: [...log.filter((r) => r.action !== 'IMPORT_TAKEN_BACK' || own.has(r.entityId)).map((r) => ({ id: r.id, at: r.createdAt, user: r.user?.name || 'System', action: r.action, entityType: r.entityType, jobNo: '', buyer: '', ...heads.get(jobOf(r)), before: seen(r.before), after: seen(r.after) })), ...store.map(text), ...dye.map(text)].sort((x, y) => +y.at - +x.at).slice(0, MOST),
      imports: runs.map(({ _count, ...r }) => {
        const key = `${r.kind}|${r.part}`, first = !r.takenBackAt && !newest.has(key); if (!r.takenBackAt) newest.add(key);
        return { id: r.id, at: r.at, name: KINDS[r.kind]?.name || r.kind, part: r.part, file: r.file, by: r.createdByName || '', takenBackAt: r.takenBackAt, takenBackBy: r.takenBackBy, reason: r.reason, back: r.back, kept: r.kept, can: first && _count.changes > 0 && canAct(a.roles, KINDS[r.kind]?.roles || []) };
      }),
    };
  }

  @Post('imports/:id/take-back')
  async back(@Param('id') id: string, @Body() b: ReasonDto, @Req() req: any) {
    const a = actorOf(req), reason = b.reason?.trim(), run = await this.prisma.importRun.findUnique({ where: { id } }); if (!run || !KINDS[run.kind]) throw new NotFoundException('Import not found');
    requireRole(a, KINDS[run.kind].roles, 'Taking an import back'); if (!reason) throw new BadRequestException('Write the reason');
    let r: Awaited<ReturnType<typeof takeBack>>;
    try {
      r = await this.prisma.$transaction(async (tx) => {
        if (run.kind === 'FACTORY') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('factory-files'))`;
          // The report was read into dyeing or the sample schedule too: what those pages took from it goes back first.
          const also = run.part === 'FABRIC' ? 'DYEING' : run.part === 'SAMPLES' ? 'SAMPLE_SCHEDULE' : '';
          if (also) for (const x of await tx.importRun.findMany({ where: { kind: also, at: { gte: run.at }, takenBackAt: null }, orderBy: [{ at: 'desc' }, { id: 'desc' }] })) { if (x.file !== run.file) throw new BadRequestException(`${KINDS[also].name}: ${x.file} came later. Take that one back first`); await takeBack(tx, a, x.id, reason, KINDS[also].rules); }
        }
        return takeBack(tx, a, id, reason, KINDS[run.kind].rules);
      }, { timeout: 300_000, maxWait: 20_000 });
    } catch (e: any) { if (/P2010|P2002|P2003/.test(String(e?.code))) throw new BadRequestException('Somebody has entered the same records since this import. Correct them one by one'); throw e; }
    const kept = [...r.kept], rows = (table: string) => r.items.filter((i) => i.table === table).map((i) => (i.after || i.before)!);
    // The sections are put together again from the reports that are left.
    if (run.kind === 'FACTORY' && await this.prisma.factoryFile.findUnique({ where: { kind_part: { kind: 'RESULT', part: '' } }, select: { id: true } })) {
      const done = await applyFiles(this.prisma, a, factoryToday(), false, undefined, run.at); kept.push(...(done.dropped?.kept || []));
      if (done.dropped?.kept.length) await this.prisma.importRun.update({ where: { id }, data: { kept } });
    }
    // What NFL Live has for the same hours counts again.
    if (run.kind === 'QUALITY') await recount(this.prisma, rows('QualityCheck').filter((x) => x.checkType !== 'AUDIT').map((x) => ({ date: new Date(`${x.checkDate}Z`), kinds: [x.checkType], lineId: x.lineId })));
    if (run.kind === 'IE_EXCEL' && ['NPT', 'PEOPLE'].includes(run.part)) await recount(this.prisma, [...rows('IeNptRecord'), ...rows('IeActualAssignment')].map((x) => ({ date: new Date(`${x.date}Z`), kinds: [run.part === 'NPT' ? 'STOP' as const : 'PLAN' as const], key: lineKey(x.factoryCode, x.lineCode) })));
    return { back: r.back, kept };
  }
}
