import { BadRequestException, Body, Controller, Get, OnModuleDestroy, OnModuleInit, Post, Put, Req, UseGuards } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { readFileSync } from 'node:fs';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, requireRole } from '../merch/merch.common';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { isDay } from '../production/production.rules';
import { dhakaDay, LIVE_KINDS, LIVE_NAME } from './live.rules';
import { FirestoreSource, ServiceKey } from './live.source';
import { LiveSync, SENT } from './live.sync';

class JobDto { @IsString() @MaxLength(200) jobText!: string; @IsString() @MaxLength(60) styleId!: string; }
const EVERY = 5 * 60_000, ID = 'NFL', MATCH = ['IE', 'QUALITY', 'PLANNING', 'MANAGEMENT'];

/** The server reads its key from the file named in NFL_LIVE_KEY_FILE. Without it the feed is off and only the ERP forms are used. */
function sourceFromEnv(): { source: FirestoreSource; from: string } | null {
  const file = process.env.NFL_LIVE_KEY_FILE; if (!file) return null;
  let key: ServiceKey; try { key = JSON.parse(String(readFileSync(file, 'utf8'))); } catch { throw new Error('The key file of NFL Live cannot be read'); }
  if (!key.project_id || !key.client_email || !key.private_key) throw new Error('The key file of NFL Live is not a service account key');
  const from = process.env.NFL_LIVE_FROM; return { source: new FirestoreSource(key), from: isDay(from) ? from : `${dhakaDay(Date.now()).slice(0, 8)}01` };
}

/** What the floor enters in NFL Live, brought into the ERP every five minutes. NFL Live is only read. */
@Controller('nfl-live')
@UseGuards(JwtAuthGuard)
export class NflLiveController implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout; private sync: LiveSync | null = null; private running: Promise<unknown> | null = null; private problem = '';
  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    try { const s = sourceFromEnv(); if (!s) return; this.sync = new LiveSync(this.prisma, s.source, s.from); } catch (e: any) { this.problem = e.message; console.error(e.message); return; }
    this.timer = setInterval(() => this.once(), EVERY); this.timer.unref?.(); setTimeout(() => this.once(), 5_000).unref?.();
  }
  onModuleDestroy() { clearInterval(this.timer); }
  /** One reading at a time; a failure is kept for the page and tried again at the next turn. */
  private once() { return (this.running ??= this.sync!.run().catch((e) => console.error('NFL Live:', e.message)).finally(() => { this.running = null; })); }

  @Get()
  async status() {
    const [f, states, waiting, kinds, both] = await Promise.all([
      this.prisma.liveFeed.findUnique({ where: { id: ID } }), this.prisma.liveEntry.groupBy({ by: ['state'], _count: { _all: true } }),
      this.prisma.liveEntry.groupBy({ by: ['jobText', 'kind'], where: { state: 'NO_JOB' }, _count: { _all: true }, _min: { workDate: true }, _max: { workDate: true, unit: true } }), this.prisma.liveEntry.groupBy({ by: ['kind'], _count: { _all: true }, _max: { workDate: true } }),
      this.prisma.liveEntry.groupBy({ by: ['kind'], where: { state: 'HAND' }, _count: { _all: true } }),
    ]);
    const lines = await this.prisma.liveEntry.groupBy({ by: ['unit'], where: { state: 'NO_LINE' }, _count: { _all: true } }), jobs = new Map<string, { jobText: string; jobNo: string; styleNo: string; entries: number; from: string; to: string; line: string }>(), d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : '');
    for (const w of waiting) { const t = w.jobText || '', [jobNo, styleNo = ''] = t.split('|'), j = jobs.get(t) || { jobText: t, jobNo, styleNo, entries: 0, from: '9', to: '', line: w._max.unit || '' }; j.entries += w._count._all; if (d(w._min.workDate) < j.from) j.from = d(w._min.workDate); if (d(w._max.workDate) > j.to) j.to = d(w._max.workDate); jobs.set(t, j); }
    const since = (f?.sections as Record<string, string>) || {}, chosen = (f?.jobs as Record<string, string>) || {}, heads = await jobHeads(this.prisma, [...new Set(Object.values(chosen))]);
    return {
      connected: !!this.sync || !!(f?.cursors as Record<string, number>)?.[SENT], problem: this.problem || f?.lastError || null, lastOkAt: f?.lastOkAt || null, reads: f?.readsOn === dhakaDay(Date.now()) ? f.reads : 0, states: Object.fromEntries(states.map((s) => [s.state, s._count._all])),
      sections: LIVE_KINDS.map((kind) => { const k = kinds.find((x) => x.kind === kind); return { kind, name: LIVE_NAME[kind], since: since[kind] || null, both: both.find((x) => x.kind === kind)?._count._all || 0, entries: k?._count._all || 0, last: d(k?._max.workDate || null) || null }; }),
      waiting: [...jobs.values()].sort((a, b) => b.entries - a.entries), lines: lines.map((l) => ({ line: l.unit, entries: l._count._all })),
      chosen: Object.entries(chosen).map(([jobText, styleId]) => ({ jobText, jobNo: heads.get(styleId)?.jobNo || '', buyer: heads.get(styleId)?.buyer || '' })),
    };
  }

  /** Reads at once instead of at the next turn. */
  @Post('read')
  async read(@Req() req: any) {
    requireRole(actorOf(req), MATCH, 'Reading NFL Live'); if (!this.sync) throw new BadRequestException(this.problem || 'NFL Live is not connected to this server');
    await this.once(); return this.status();
  }

  /** Which ERP job a job number of NFL Live means. All its entries move there. */
  @Put('jobs')
  async job(@Body() dto: JobDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MATCH, 'Choosing the job'); if (!dto.jobText.split('|')[0]) throw new BadRequestException('NFL Live has no job number here. Write it in the target of the line');
    if (!(await this.prisma.style.findUnique({ where: { id: dto.styleId }, select: { id: true } }))) throw new BadRequestException('Select the job');
    const f = await this.prisma.liveFeed.upsert({ where: { id: ID }, create: { id: ID }, update: {} }), jobs = { ...(f.jobs as Record<string, string>), [dto.jobText]: dto.styleId };
    await this.prisma.liveFeed.update({ where: { id: ID }, data: { jobs } }); await audit(this.prisma as any, a, 'NFL_LIVE_JOB', 'STYLE', dto.styleId, null, { jobText: dto.jobText }); await this.writer().retry(); return this.status();
  }
  /** Works on the kept records, so it needs no connection. */
  private writer() { return this.sync || new LiveSync(this.prisma, null as any, ''); }
}
