import { BadRequestException, Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { ManagementController } from '../management/management.controller';
import { taRows } from '../management/job-history.rules';
import { shippedAll } from '../management/management.rules';
import { loadActuals } from '../planning-records/actuals';
import { PrismaService } from '../prisma.service';
import { Actor, actorOf, NOT_DROPPED, audit, loadStyle, ownJobs, requireJobOwner, requireRole, seesAllJobs, stepMapOf, stylePictures, toJson } from './merch.common';
import { checklistInHouse, hasLace, laceDue, labDipSummary, MERCH_EDIT_ROLES } from './merch.rules';
import { yarnAsked } from '../yarn-knit/yk.data';
import { addMonths, loadQuota, peopleOf, thisMonth } from '../quota/quota.data';
import { leaderNames, loginOf, teamsFor, teamsOf } from './team.rules';
import { actualsWithTrims, fabricOfAll } from '../management/job-ta';
import { holdOf, ownerOf, TICKED, TRACK_STAGES, TRACK_TASKS, trackOf, woDue } from './tracking.rules';

/** The teams of the quota lines that this person sees. */
export async function teamsSeen(prisma: PrismaService, a: Actor) {
  const all = seesAllJobs(a), lines = await prisma.quotaLine.findMany({ where: { active: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, team: true, leader: true, name: true } });
  const users = await prisma.user.findMany({ where: { active: true, roles: { some: { role: { code: { in: ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'] } } } } }, select: { id: true, name: true } });
  // Cheap first: is this person a leader at all? Only then the jobs are read to find the merchandisers of the lines.
  if (!all && !lines.some((l) => leaderNames(l.leader).some((n) => loginOf(n, users) === a.id))) return [];
  const q = await loadQuota(prisma);
  return teamsFor(teamsOf(lines, peopleOf(q, addMonths(thisMonth(), -2)), users), a.id, all);
}

class TickDto { @IsIn(TICKED as unknown as string[]) key!: string; @IsBoolean() done!: boolean; }
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
/** Switches of the T&A and the step each one turns off. */
const SWITCH: Record<string, string> = { yarnDyeing: 'yarnDyeing', knitting: 'knitting', dyeing: 'dyeing', aop: 'aop', printing: 'printing', embroidery: 'embroidery', wash: 'garmentWash' };

/** Order tracking: every open job with its tasks from the order papers to the shipment. Rules: tracking.rules.ts. */
@Controller('merch/tracking')
@UseGuards(JwtAuthGuard)
export class TrackingController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) { const a = actorOf(req); return { ...(await this.load(a)), team: seesAllJobs(a) || (await teamsSeen(this.prisma, a)).length > 0 }; }

  /** The team view: the jobs of the merchandisers of the teams this person leads, with the same tasks. The head, the management and the admin get every team. */
  @Get('team')
  async team(@Req() req: any) {
    const a = actorOf(req), teams = await teamsSeen(this.prisma, a);
    if (!teams.length) return { today: today(), all: seesAllJobs(a), teams: [], stages: TRACK_STAGES, tasks: [], rows: [] };
    const d = await this.load(a, [...new Set(teams.flatMap((t) => t.people.map((p) => p.id)))]);
    return { today: d.today, all: seesAllJobs(a), teams, stages: d.stages, tasks: d.tasks, rows: d.rows };
  }

  /** `people`: the jobs of these merchandisers, whoever asks. */
  private async load(a: Actor, people?: string[]) {
    const all = !people && seesAllJobs(a), day = today(), own = people ? { OR: [{ merchandiserId: { in: people } }, { merchandiserId: null, createdById: { in: people } }] } : ownJobs(a);
    const [styles, devs, status, facts, asked, users, quota, sheets, fabric, picture] = await Promise.all([
      this.prisma.style.findMany({ where: all ? {} : { order: own }, orderBy: { order: { createdAt: 'desc' } },
        select: { id: true, styleNo: true, quantity: true, itemDescription: true, planningItemDesc: true, imageUrl: true, printEmbType: true, sourceMetadata: true, order: { select: { jobNo: true, source: true, merchandiserId: true, createdById: true, buyer: { select: { name: true } } } }, merchSteps: { select: { step: true, status: true } }, labDips: { select: { status: true } },
          purchaseOrders: { select: { ccd: true, shipmentDate: true } }, trimsChecklist: { select: { status: true, lines: { select: { orderStatus: true } } } } } }),
      this.prisma.sampleStyle.findMany({ where: { styleId: null, AND: [NOT_DROPPED, all ? {} : own] }, orderBy: { createdAt: 'desc' }, take: 2000,
        select: { id: true, styleNo: true, styleName: true, merchandiserId: true, createdById: true, rounds: true, decisionQty: true, buyer: { select: { name: true } }, sheets: { select: { sampleType: true } } } }),
      new ManagementController(this.prisma).statusByStyle(), loadActuals(this.prisma),
      yarnAsked(this.prisma), this.prisma.user.findMany({ select: { id: true, name: true } }),
      loadQuota(this.prisma), this.prisma.workOrderSheet.findMany({ where: { status: { not: 'CANCELLED' } }, select: { kind: true, styleIds: true } }), fabricOfAll(this.prisma),
      stylePictures(this.prisma),
    ]);
    // Team = the team of the job's sub-brand in the quota lines; work orders = the sheets that name the job.
    const teamOf = new Map(quota.bulk.map((j) => [j.styleId, j.line?.team || null])), wo = new Map<string, Set<string>>(); for (const w of sheets) for (const id of w.styleIds) wo.set(id, (wo.get(id) || new Set()).add(w.kind));
    const name = new Map(users.map((u) => [u.id, u.name]));
    // The lace consumption stands with the CAD step; it is read only for the jobs that have lace.
    const laced = styles.filter((s) => hasLace(s.sourceMetadata)).map((s) => s.id), laceSteps = laced.length ? await this.prisma.merchStep.findMany({ where: { step: 'CAD', styleId: { in: laced } }, select: { styleId: true, data: true } }) : [], cadOf = new Map(laceSteps.map((c) => [c.styleId, c.data as any]));
    const row = (cells: ReturnType<typeof trackOf>) => ({ cells, hold: holdOf(cells) });
    const jobs = styles.flatMap((s) => {
      const made = status.get(s.id)?.made || {}; if (shippedAll(made.SHIP || 0, s.quantity)) return [];
      const m = (s.sourceMetadata || {}) as any, p = m.planning || {}, f = facts.get(s.id), mr = s.order.merchandiserId;
      // As the T&A of the job itself (job-ta.ts): knitting and dyeing from their own sheets, trims with the status of the reports.
      const ta = taRows(p, actualsWithTrims(f, m).actuals, day, f?.shares, fabric(s.order.jobNo), f?.pieces), begun = new Set(ta.filter((r) => r.actualStart || (r.pct ?? 0) > 0).map((r) => r.key));
      const ordered = !!s.trimsChecklist && checklistInHouse(s.trimsChecklist.lines.map((l) => ({ orderStatus: l.orderStatus, requiredQty: 0, receivedQty: 0 }))).ordered === 'ORDERED', lace = !hasLace(m) ? null : laceDue(m, cadOf.get(s.id)) ? 'DUE' as const : 'DONE' as const;
      const cells = trackOf({
        reported: s.order.source === 'IMPORT', steps: s.merchSteps.length ? stepMapOf(s.merchSteps) : null, labDip: s.labDips.length ? labDipSummary(s.labDips) : null,
        checklist: s.trimsChecklist && { status: s.trimsChecklist.status }, lace,
        yarnReq: asked.job(s.order.jobNo, s.styleNo), printEmb: s.printEmbType, ticks: m.merchFollow || {},
        ta, off: Object.entries(SWITCH).filter(([on]) => p.applicableProcesses?.[on] === false).map(([, key]) => key),
      }, day);
      return [{ id: s.id, styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.planningItemDesc || s.itemDescription, image: picture(s.imageUrl, s.order.buyer.name, s.styleNo), qty: s.quantity, merchandiser: (mr && name.get(mr)) || null, team: teamOf.get(s.id) || null, woDue: woDue(cells, wo.get(s.id) || new Set(), day, begun, ordered), merchandiserId: mr || s.order.createdById, mine: mr ? mr === a.id : s.order.createdById === a.id, shipDate: s.purchaseOrders.map((o) => ymd(o.ccd || o.shipmentDate)).filter(Boolean).sort()[0] || null, ...row(cells) }];
    });
    // Styles without an order yet: only the yarn requisition asks for them, all their other steps stand on the Sample page.
    const early = devs.map((d) => {
      const mr = d.merchandiserId || d.createdById;
      return { id: d.id, styleId: null, jobNo: '', buyer: d.buyer.name, styleNo: d.styleNo, item: d.styleName, image: picture(null, d.buyer.name, d.styleNo), qty: d.decisionQty || 0, merchandiser: name.get(mr) || null, merchandiserId: mr, mine: mr === a.id, shipDate: null, cells: [], hold: -1,
        // An order is expected from the salesman sample on; a buyer who takes none is expected to order as soon as the style is here. The requisition is an estimate then.
        yarnDue: !d.rounds.includes('SMS') || d.sheets.some((s) => s.sampleType === 'SMS'), yarnAsked: asked.style(d.buyer.name, d.styleNo) };
    });
    return { today: day, section: ownerOf(a.roles), all, canTick: a.roles.includes('ADMIN') || a.roles.some((r) => MERCH_EDIT_ROLES.includes(r)), ticked: TICKED, stages: TRACK_STAGES, tasks: TRACK_TASKS.map(({ key, stage, name: n, owner, hidden }) => ({ key, stage, name: n, owner, hidden })), rows: jobs, early };
  }

  /** A task no section keeps a record of (strike-off): the job's merchandiser marks it done, or takes the mark back. */
  @Put(':styleId/tick')
  async tick(@Param('styleId') styleId: string, @Body() dto: TickDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, MERCH_EDIT_ROLES, 'Order tracking');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, styleId); requireJobOwner(a, s.order);
      const meta = (s.sourceMetadata || {}) as any, before = meta.merchFollow || {}, after = { ...before };
      if (!/print|emb/i.test(s.printEmbType || '')) throw new BadRequestException('This job has no print or embroidery');
      if (dto.done) after[dto.key] = before[dto.key] || today(); else delete after[dto.key];
      await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson({ ...meta, merchFollow: after }) } });
      await audit(tx, a, dto.done ? 'TRACK_TICKED' : 'TRACK_TICK_REMOVED', 'STYLE', styleId, before, after);
      return { ticks: after };
    });
  }
}
