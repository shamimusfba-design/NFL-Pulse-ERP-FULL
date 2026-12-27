import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { actorOf, audit, ownJobs, requireRole, seesAllJobs } from '../merch/merch.common';
import { canAct, PLANNING_ROLES } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { addMonths, bulkCell, checkJob, checkSample, collections, jobKeyOf, loadQuota, sampleStyles, thisMonth } from './quota.data';
import { summaryDate } from './quota.load';
import { askBuyer, buyersIn, groupAlias, jobAlias, textAlias } from './quota.rules';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Sample Planning looks after the same lines. */
const EDIT = [...PLANNING_ROLES, 'SAMPLE'];
class LineDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(40) team?: string;
  @IsOptional() @IsString() @MaxLength(80) leader?: string;
  /** Needed when the name does not say the buyer: "Girl Dep-222". */
  @IsOptional() @IsString() @MaxLength(80) buyer?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) monthQty?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) devQuota?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) smsQuota?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) otherQuota?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
/** One of job, style, sheet or group. lineId empty takes the pick back. */
class PickDto {
  @IsOptional() @IsString() @MaxLength(80) job?: string;
  @IsOptional() @IsString() @MaxLength(60) sheet?: string;
  /** the job of this style */
  @IsOptional() @IsString() @MaxLength(60) style?: string;
  @IsOptional() @IsString() @MaxLength(80) buyer?: string;
  @IsOptional() @IsString() @MaxLength(120) merchandiser?: string;
  @IsOptional() @IsString() @MaxLength(200) text?: string;
  @IsOptional() @IsString() lineId?: string | null;
}
class ProjectionDto { @IsString() lineId!: string; @Matches(MONTH) month!: string; @IsOptional() @Type(() => Number) @IsInt() @Min(0) qty?: number | null; }
class TargetDto { @Matches(MONTH) month!: string; @IsOptional() @Type(() => Number) @IsInt() @Min(0) target?: number | null; }

/** Quota of the sub-brands against what was ordered and what is projected, for bulk and samples. */
@Controller('quota')
@UseGuards(JwtAuthGuard)
export class QuotaController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async report(@Req() req: any) {
    const q = await loadQuota(this.prisma), now = thisMonth(), from = addMonths(now, -2), known = [...q.bulk.map((j) => j.month), ...q.summary.map((s) => s.month), ...q.target.keys()].filter((m) => m >= from).sort(), last = [[known[known.length - 1] || now, addMonths(now, 3)].sort().pop()!, addMonths(now, 8)].sort()[0];
    const months: string[] = []; for (let m = from; m <= last && months.length < 14; m = addMonths(m, 1)) months.push(m);
    const people = new Map<string, Map<string, number>>(); for (const x of [...q.bulk, ...q.samples]) if (x.line && x.merchandiser && x.month >= from) { const p = people.get(x.line.id) || new Map(); p.set(x.merchandiser, (p.get(x.merchandiser) || 0) + 1); people.set(x.line.id, p); }
    // A name on one odd job is not the merchandiser of the line.
    const team = (id: string) => { const p = [...(people.get(id) || [])].sort((x, y) => y[1] - x[1]), top = p[0]?.[1] || 0; return p.filter((x) => x[1] >= top * 0.15).map((x) => x[0]); };
    const rows = q.active.map((l) => ({ ...l, people: team(l.id), months: Object.fromEntries(months.map((m) => [m, bulkCell(q, l, m)])) }));
    const loose = q.bulk.filter((j) => !j.line && months.includes(j.month)), others = q.summary.filter((s) => !s.line && months.includes(s.month) && (s.projected || s.confirmed));
    return {
      month: now, months, can: canAct(actorOf(req).roles, EDIT), summaryDate: await summaryDate(this.prisma), rows, targets: Object.fromEntries(months.map((m) => [m, q.target.get(m) ?? null])), stopped: q.lines.filter((l) => !l.active).map((l) => ({ id: l.id, name: l.name })),
      loose: Object.fromEntries(months.map((m) => [m, { ordered: loose.filter((j) => j.month === m).reduce((a, j) => a + j.qty, 0), jobs: new Set(loose.filter((j) => j.month === m).map((j) => j.styleId)).size, projected: others.filter((s) => s.month === m).reduce((a, s) => a + s.projected, 0), confirmed: others.filter((s) => s.month === m).reduce((a, s) => a + s.confirmed, 0) }])),
      open: seesAllJobs(actorOf(req)) ? this.open(q, months) : [],
    };
  }

  /** Orders and samples nobody can place, together by merchandiser (or by the heading of the report): one pick places them all. */
  private open(q: Awaited<ReturnType<typeof loadQuota>>, months: string[]) {
    const by = new Map<string, { buyer: string; merchandiser: string; text: string; jobs: Set<string>; qty: number; samples: Set<string> }>();
    const group = (buyer: string, merchandiser: string, text: string) => { const k = merchandiser ? groupAlias(buyer, merchandiser) : textAlias(buyer, text), g = by.get(k) || { buyer, merchandiser, text: merchandiser ? '' : text, jobs: new Set<string>(), qty: 0, samples: new Set<string>() }; by.set(k, g); return g; };
    for (const j of q.bulk) if (!j.line && months.includes(j.month)) { const g = group(askBuyer(j.buyer), j.merchandiser, j.group); g.jobs.add(j.jobNo); g.qty += j.qty; }
    for (const s of q.samples) if (!s.line && months.includes(s.month)) group(askBuyer(s.buyer), s.merchandiser, s.text).samples.add(s.styleNo);
    return [...by].map(([key, g]) => ({ key, buyer: g.buyer, merchandiser: g.merchandiser, text: g.text, jobs: g.jobs.size, qty: g.qty, samples: g.samples.size, some: [...g.jobs].slice(0, 6), lines: q.active.filter((l) => l.buyers.includes(g.buyer)).map((l) => l.id) })).sort((x, y) => y.qty - x.qty || y.samples - x.samples);
  }

  /** A merchandiser sees the figures of every sub-brand, but only the orders and samples that are theirs. null: sees all. */
  private async mine(req: any) {
    const a = actorOf(req); if (seesAllJobs(a)) return null;
    const [styles, sheets] = await Promise.all([this.prisma.style.findMany({ where: { order: ownJobs(a) }, select: { id: true } }), this.prisma.sampleOrderSheet.findMany({ where: ownJobs(a), select: { id: true } })]);
    return { styles: new Set(styles.map((x) => x.id)), sheets: new Set(sheets.map((x) => x.id)) };
  }

  /** The orders behind the figures of a month. */
  @Get('jobs')
  async jobs(@Req() req: any, @Query('month') m?: string) {
    const q = await loadQuota(this.prisma), mine = await this.mine(req), month = m && MONTH.test(m) ? m : thisMonth();
    return { month, rows: q.bulk.filter((j) => j.month === month && (!mine || mine.styles.has(j.styleId))).map(({ line, note, ...j }) => ({ ...j, lineId: line?.id || null, reason: note?.reason || null, reasonBy: note?.by || null })).sort((x, y) => x.ccd.localeCompare(y.ccd)) };
  }

  /** Samples of a month per line and quota, with the styles behind them. */
  @Get('samples')
  async samples(@Req() req: any, @Query('month') m?: string) {
    const q = await loadQuota(this.prisma), mine = await this.mine(req), month = m && MONTH.test(m) ? m : thisMonth(), months = [...new Set([thisMonth(), ...q.samples.map((s) => s.month)])].filter((x) => MONTH.test(x)).sort().slice(-14);
    return {
      month, months, can: canAct(actorOf(req).roles, EDIT),
      rows: q.active.map((l) => ({ lineId: l.id, dev: sampleStyles(q, l, 'dev', month).size, other: sampleStyles(q, l, 'other', month).size, colls: collections(q, l, month), waiting: new Set(q.samples.filter((s) => s.month === month && s.line?.id === l.id && !s.accepted).map((s) => s.styleNo)).size })),
      items: q.samples.filter((s) => s.month === month && (!mine || mine.sheets.has(s.id))).map(({ line, note, ...s }) => ({ ...s, lineId: line?.id || null, reason: note?.reason || null, reasonBy: note?.by || null })).sort((x, y) => y.day.localeCompare(x.day)),
    };
  }

  /** Sub-brands to choose from when an order or a sample is entered, with the room left in the coming months. */
  @Get('lines')
  async lines() {
    const q = await loadQuota(this.prisma), now = thisMonth(), months = Array.from({ length: 10 }, (_, i) => addMonths(now, i));
    return { month: now, rows: q.active.map((l) => ({ id: l.id, name: l.name, team: l.team, buyers: l.buyers, devQuota: l.devQuota, smsQuota: l.smsQuota, otherQuota: l.otherQuota, dev: sampleStyles(q, l, 'dev', now).size, other: sampleStyles(q, l, 'other', now).size, colls: collections(q, l, now), months: Object.fromEntries(months.map((m) => { const c = bulkCell(q, l, m); return [m, { quota: c.quota, ordered: c.ordered, projected: c.projected }]; })) })) };
  }

  /** What an approval stands on: the job or the sample against the quota of its sub-brand. */
  @Get('check/job/:id')
  async checkJob(@Param('id') id: string) {
    const q = await loadQuota(this.prisma), job = q.bulk.find((j) => j.styleId === id); return { check: checkJob(q, id), done: job?.note || null, lines: job ? this.choices(q, job.buyer) : [] };
  }
  @Get('check/sheet/:id')
  async checkSheet(@Param('id') id: string) {
    const q = await loadQuota(this.prisma), s = q.samples.find((x) => x.sheet && x.id === id); return { check: s && q.active.length ? checkSample(q, s.line, s.buyer, s, false) : null, done: s?.note || null, lines: s ? this.choices(q, s.buyer) : [] };
  }
  private choices(q: Awaited<ReturnType<typeof loadQuota>>, buyer: string) { return q.active.filter((l) => l.buyers.includes(askBuyer(buyer))).map((l) => ({ id: l.id, name: l.name })); }

  private data(dto: LineDto, by?: string) {
    const name = dto.name.trim().replace(/\s+/g, ' '); if (!name) throw new BadRequestException('Give the sub-brand a name');
    const buyers = dto.buyer?.trim() ? dto.buyer.split(',').map((b) => askBuyer(b)).filter(Boolean) : buyersIn(name), n = (v?: number | null) => (v === undefined ? undefined : v);
    return { name, team: dto.team?.trim(), leader: dto.leader?.trim(), buyers: buyers.length ? buyers : [askBuyer(name)], monthQty: n(dto.monthQty), devQuota: n(dto.devQuota), smsQuota: n(dto.smsQuota), otherQuota: n(dto.otherQuota), active: dto.active, updatedByName: by || null };
  }
  @Post('lines')
  async add(@Body() dto: LineDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, EDIT, 'Quota setting'); const data = this.data(dto, a.name);
    if (await this.prisma.quotaLine.count({ where: { name: { equals: data.name, mode: 'insensitive' } } })) throw new BadRequestException(`${data.name} is already in the list`);
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.quotaLine.aggregate({ _max: { position: true } }), r = await tx.quotaLine.create({ data: { ...data, position: (last._max.position || 0) + 1 } });
      await audit(tx, a, 'QUOTA_LINE_ADDED', 'QUOTA_LINE', r.id, null, r); return r;
    });
  }
  @Put('lines/:id')
  async change(@Param('id') id: string, @Body() dto: LineDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, EDIT, 'Quota setting'); const data = this.data(dto, a.name);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.quotaLine.findUnique({ where: { id } }); if (!before) throw new NotFoundException('Sub-brand not found');
      if (await tx.quotaLine.count({ where: { id: { not: id }, name: { equals: data.name, mode: 'insensitive' } } })) throw new BadRequestException(`${data.name} is already in the list`);
      const r = await tx.quotaLine.update({ where: { id }, data });
      if (before.name !== r.name) { await tx.sampleOrderSheet.updateMany({ where: { subBrand: before.name }, data: { subBrand: r.name } }); await tx.sampleStyle.updateMany({ where: { subBrand: before.name }, data: { subBrand: r.name } }); }
      await audit(tx, a, 'QUOTA_LINE_CHANGED', 'QUOTA_LINE', id, before, r); return r;
    });
  }

  /** Says which sub-brand a job, a sample or all work of a merchandiser belongs to. */
  @Put('pick')
  async pick(@Body() dto: PickDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, EDIT, 'Choosing the sub-brand');
    const line = dto.lineId ? await this.prisma.quotaLine.findUnique({ where: { id: dto.lineId } }) : null; if (dto.lineId && !line) throw new NotFoundException('Sub-brand not found');
    return this.prisma.$transaction(async (tx) => {
      if (dto.sheet) {
        const s = await tx.sampleOrderSheet.findUnique({ where: { id: dto.sheet } }); if (!s) throw new NotFoundException('Sample order sheet not found');
        await tx.sampleOrderSheet.update({ where: { id: s.id }, data: { subBrand: line?.name || null } }); if (s.sampleStyleId) await tx.sampleStyle.update({ where: { id: s.sampleStyleId }, data: { subBrand: line?.name || null } });
        await audit(tx, a, 'QUOTA_PICKED', 'SAMPLE_SHEET', s.id, { line: s.subBrand }, { line: line?.name || null }); return { ok: true };
      }
      const job = dto.style ? (await tx.style.findUnique({ where: { id: dto.style }, select: { order: { select: { jobNo: true } } } }))?.order.jobNo : dto.job;
      const buyer = askBuyer(dto.buyer || ''), key = job ? jobAlias(jobKeyOf(job)) : buyer && dto.merchandiser ? groupAlias(buyer, dto.merchandiser) : buyer && dto.text ? textAlias(buyer, dto.text) : ''; if (!key) throw new BadRequestException('Say which job or merchandiser');
      const before = await tx.quotaAlias.findUnique({ where: { key } });
      if (line) await tx.quotaAlias.upsert({ where: { key }, update: { lineId: line.id, updatedByName: a.name || null }, create: { key, lineId: line.id, updatedByName: a.name || null } }); else await tx.quotaAlias.deleteMany({ where: { key } });
      await audit(tx, a, 'QUOTA_PICKED', 'QUOTA_ALIAS', key, before && { lineId: before.lineId }, { line: line?.name || null }); return { ok: true };
    });
  }

  /** A projection typed by Planning stands until the next Order Summary is given. Empty brings the summary's figure back. */
  @Put('projection')
  async projection(@Body() dto: ProjectionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, EDIT, 'Projection');
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.quotaLine.findUnique({ where: { id: dto.lineId } }); if (!line) throw new NotFoundException('Sub-brand not found');
      const name = `#${line.id}`, where = { month_name: { month: dto.month, name } }, before = await tx.quotaMonth.findUnique({ where }), empty = dto.qty === null || dto.qty === undefined;
      if (empty) await tx.quotaMonth.deleteMany({ where: { month: dto.month, name } }); else await tx.quotaMonth.upsert({ where, update: { projected: dto.qty, updatedByName: a.name || null }, create: { month: dto.month, name, lineId: line.id, projected: dto.qty, updatedByName: a.name || null } });
      await audit(tx, a, 'QUOTA_PROJECTION_SET', 'QUOTA_LINE', line.id, before && { month: dto.month, qty: before.projected }, { month: dto.month, qty: dto.qty ?? null }); return { ok: true };
    });
  }
  @Put('target')
  async setTarget(@Body() dto: TargetDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, EDIT, 'Sales target');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.quotaTarget.findUnique({ where: { month: dto.month } });
      if (dto.target) await tx.quotaTarget.upsert({ where: { month: dto.month }, update: { target: dto.target }, create: { month: dto.month, target: dto.target } }); else await tx.quotaTarget.deleteMany({ where: { month: dto.month } });
      await audit(tx, a, 'QUOTA_TARGET_SET', 'QUOTA_TARGET', dto.month, before, { target: dto.target || null }); return { ok: true };
    });
  }
}
