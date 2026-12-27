import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, NOT_DROPPED, seesAllJobs } from './merch.common';
import { MERCH_ROLES } from './merch.rules';
import { DEV_INCLUDE, nextStep, where } from './sample.common';
import { KIND_LABEL, SampleKind } from './sample.rules';
import { SAMPLE_STAGES, SAMPLE_TASKS, sampleCells, sampleHold } from './sample-tracking.rules';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
/** An answered sample stays in the list for this many days. */
const KEEP_DAYS = 30;

/** Sample tracking: every sample of every style with all its steps, from the order sheet to the buyer's comments. Rules: sample-tracking.rules.ts. */
@Controller('merch/sample-tracking')
@UseGuards(JwtAuthGuard)
export class SampleTrackingController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) {
    const a = actorOf(req), all = seesAllJobs(a), day = today(), since = new Date(Date.parse(day) - KEEP_DAYS * 864e5);
    const own = { OR: [{ merchandiserId: a.id }, { merchandiserId: null, createdById: a.id }] };
    const [devs, loose, users] = await Promise.all([
      this.prisma.sampleStyle.findMany({ where: { AND: [NOT_DROPPED, all ? {} : { OR: [...own.OR, { style: { order: own } }] }] }, include: DEV_INCLUDE, orderBy: { createdAt: 'desc' }, take: 5000 }),
      // A sample order sheet made without a style of the sample list
      this.prisma.sampleOrderSheet.findMany({ where: { sampleStyleId: null, ...(all ? {} : own) }, include: { colors: true }, orderBy: { createdAt: 'desc' }, take: 5000 }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.name]));
    type Sheet = (typeof loose)[number];
    const line = (s: Sheet, base: { sampleStyleId: string | null; styleId: string | null; jobNo: string | null; buyer: string; styleName: string | null; merchandiserId: string | null; next: string }) => {
      const qty = s.colors.reduce((t, c) => t + c.qty, 0), mr = base.merchandiserId || s.merchandiserId || s.createdById;
      const cells = sampleCells({ sheet: { kind: s.sampleType, status: s.status, qty, created: ymd(s.createdAt), requiredDate: ymd(s.requiredDate), plannedDelivery: ymd(s.plannedDelivery), tna: (s.tna as any) || null, track: (s.track as any) || null, yarnReq: s.yarnReqStatus, trims: s.trimsStatus, sewnQty: s.sewnQty, sewnOn: ymd(s.sewnOn), makeStage: s.makeStage, sentAt: ymd(s.sentAt), resultAt: ymd(s.resultAt), result: s.result } }, day);
      return {
        id: s.id, sheetId: s.id, sheetNo: s.sheetNo, sampleStyleId: base.sampleStyleId, styleId: base.styleId, jobNo: base.jobNo, buyer: base.buyer, styleNo: s.styleNo, styleName: base.styleName || s.styleName, kind: s.sampleType, round: s.round, qty,
        merchandiser: name.get(mr) || null, mine: mr === a.id, due: ymd(s.plannedDelivery || s.requiredDate), sentAt: ymd(s.sentAt), sentRef: s.sentRef, result: s.result, comments: s.comments, returnReason: s.status === 'RETURNED' ? s.returnReason : null, next: base.next, cells, hold: sampleHold(cells),
      };
    };
    const fresh = (s: Sheet) => !s.result || !s.resultAt || s.resultAt >= since;
    const rows = devs.flatMap((d) => {
      const c = where(d), mr = d.merchandiserId || d.style?.order.merchandiserId || null, base = { sampleStyleId: d.id, styleId: d.styleId, jobNo: d.style?.order.jobNo || null, buyer: d.buyer.name, styleName: d.styleName, merchandiserId: mr, next: nextStep(d)?.title || '' };
      // What comes next stands on the sample it is about: the one in work, else the newest one
      const now = c.sheet?.id || d.sheets.at(-1)?.id, made = d.sheets.filter(fresh).map((s) => line(s, { ...base, next: s.id === now ? base.next : '' }));
      // The sample that is due and not ordered yet. A sample the style does not need never shows.
      if (!c.kind || !['TO_ORDER', 'REVISE'].includes(c.state || '')) return made;
      const cells = sampleCells({ sheet: null }, day), owner = mr || d.createdById;
      return [...made, { id: `${d.id}-${c.kind}`, sheetId: null, sheetNo: null, ...base, styleNo: d.styleNo, kind: c.kind, round: (c.sheet?.round || 0) + 1, qty: 0, merchandiser: name.get(owner) || null, mine: owner === a.id, due: ymd(d.requiredDate), sentAt: null, sentRef: null, result: null, comments: null, returnReason: null, next: `Order the ${KIND_LABEL[c.kind as SampleKind]} sample`, cells, hold: sampleHold(cells) }];
    });
    const alone = loose.filter(fresh).map((s) => line(s, { sampleStyleId: null, styleId: null, jobNo: null, buyer: s.buyerName, styleName: s.styleName, merchandiserId: s.merchandiserId, next: '' }));
    const sections = [...(a.roles.some((r) => MERCH_ROLES.includes(r)) ? ['Merchandising'] : []), ...(a.roles.includes('SAMPLE') ? ['Sample', 'Sample Planning'] : [])];
    return { today: day, all, sections, stages: SAMPLE_STAGES, tasks: SAMPLE_TASKS.map(({ key, stage, name: n, owner }) => ({ key, stage, name: n, owner })), rows: [...rows, ...alone] };
  }
}
