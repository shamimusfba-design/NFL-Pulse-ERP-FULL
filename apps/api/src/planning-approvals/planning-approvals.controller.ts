import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { jobHeads } from '../production/job.heads';
import { PrismaService } from '../prisma.service';
import { Actor, actorOf, audit, changeStep, closeTasks, loadStyle, requireRole, stepDataOf, stepMapOf, STYLE_INCLUDE, toJson, Tx } from '../merch/merch.common';
import { canAct, CHECKLIST_TITLE, PLANNING_ROLES, RELEASE_TITLE } from '../merch/merch.rules';
import { SAMPLE_PLANNING } from '../merch/sample-merch.controller';
import { checkJob, checkSample, loadQuota } from '../quota/quota.data';
import { styleReuse } from '../reuse/reuse.controller';
import { openFinishLines } from '../stores/fabric.link';
import { orderList, sendToStore } from '../trims/trims.link';
import { ageDays, checkRelease, colourQty, DocKey, nextAction, releaseDraft, ReleaseLine } from './pa.rules';

const DOCS = ['FABRIC_SHEET', 'TNA'];
const DOC_NAME: Record<DocKey, string> = { FABRIC_SHEET: 'fabric order sheet', TNA: 'TNA' };

class SignedDto { @IsIn(DOCS) doc!: DocKey; @IsOptional() @IsString() @MaxLength(200) note?: string; }
class ReturnDto { @IsIn(DOCS) doc!: DocKey; @IsString() @MaxLength(300) reason!: string; }
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }
class LineDto {
  @IsString() @MaxLength(80) colour!: string; @IsOptional() @IsString() @MaxLength(40) colourCode?: string; @IsOptional() @IsString() @MaxLength(60) part?: string;
  @IsString() @MaxLength(120) fabric!: string; @IsOptional() @IsString() @MaxLength(20) gsm?: string; @IsOptional() @IsString() @MaxLength(120) composition?: string;
  @Type(() => Number) @IsNumber() @Min(0.1) finishKg!: number;
}
class HoldDto { @IsOptional() @IsString() @MaxLength(300) note?: string; }
class ReserveDto { @IsString() stockId!: string; @Type(() => Number) @IsNumber() @Min(0.1) kg!: number; }
class DecisionDto { @IsIn(['USE', 'NOT_SUITABLE']) decision!: 'USE' | 'NOT_SUITABLE'; @IsOptional() @IsString() @MaxLength(300) note?: string; @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ReserveDto) reserve?: ReserveDto[]; }
class ReleaseDto { @IsArray() @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[]; }

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };
const PLANNERS = [...PLANNING_ROLES, ...SAMPLE_PLANNING];

/**
 * Central Planning / Sample Planning approval desk.
 * One queue for: sample order sheets waiting for TNA (with quota), bulk fabric order sheets and TNAs waiting for approval,
 * approved jobs not yet released to knitting, and jobs missing the item / print-emb description.
 * Approve / generate / description endpoints stay in /merch/bulk and /merch/sample; this desk adds the signed-copy gate,
 * return-to-merchandiser and the release to knitting.
 */
@Controller('planning/approvals')
@UseGuards(JwtAuthGuard)
export class PlanningApprovalsController {
  constructor(private prisma: PrismaService) {}

  /** Only how much waits, for the menu. */
  @Get('count')
  async count(@Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNERS, 'Planning approvals');
    return { bulk: canAct(a.roles, PLANNING_ROLES) ? (await this.waiting()).length : 0, sample: canAct(a.roles, SAMPLE_PLANNING) ? await this.prisma.sampleOrderSheet.count({ where: { status: 'TNA_PENDING' } }) : 0, checklist: canAct(a.roles, PLANNING_ROLES) ? await this.prisma.trimsChecklist.count({ where: { status: 'SUBMITTED' } }) : 0 };
  }

  /** Bulk jobs that wait for Planning, with their next action. */
  private async waiting() {
    // What waits comes first: with a year of released orders the 500 would fill up and hide it.
    const open = await this.prisma.$queryRaw<{ styleId: string }[]>`select "styleId" from "MerchStep" where step in ('FABRIC_SHEET', 'TNA') and status in ('SENT', 'DONE') group by "styleId"
        order by bool_or(status = 'SENT') desc, bool_or(coalesce(jsonb_typeof(data->'release') = 'object', false)), max("updatedAt") desc limit 500`;
    const styles = await this.prisma.style.findMany({ where: { id: { in: open.map((x) => x.styleId) } }, include: STYLE_INCLUDE });
    return styles.flatMap((s) => {
      const st = stepMapOf(s.merchSteps), fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET'), td = stepDataOf(s.merchSteps, 'TNA');
      const flags = { fabric: st.FABRIC_SHEET, tna: st.TNA, fabricSigned: !!fd.signedCopy, tnaSigned: !!td.signedCopy, tnaGenerated: !!td.rows, descMissing: !s.planningItemDesc || (!!s.printEmbType && s.printEmbType !== 'None' && !s.printEmbDesc), released: !!fd.release };
      const action = nextAction(flags); return action ? [{ s, st, fd, td, flags, action }] : [];
    });
  }

  @Get('queue')
  async queue(@Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNERS, 'Planning approvals');
    const now = new Date(), q = await loadQuota(this.prisma), out: { bulk: any[]; sample: any[] } = { bulk: [], sample: [] };

    if (canAct(a.roles, PLANNING_ROLES)) {
      const waiting = await this.waiting(), heads = await jobHeads(this.prisma, waiting.map((w) => w.s.id));
      for (const { s, st, fd, td, flags, action } of waiting) {
        const row = (k: string) => s.merchSteps.find((x) => x.step === k);
        const waitingSince = st.FABRIC_SHEET === 'SENT' ? row('FABRIC_SHEET')?.updatedAt : st.TNA === 'SENT' ? row('TNA')?.updatedAt : (row('TNA')?.doneAt || row('FABRIC_SHEET')?.doneAt);
        out.bulk.push({
          styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, qty: s.quantity, imageUrl: s.imageUrl,
          merchandiserId: s.order.merchandiserId || s.order.createdById, merchandiser: heads.get(s.id)?.merchandiser || null, shipDate: heads.get(s.id)?.ccd || null,
          fabric: { status: st.FABRIC_SHEET, signedCopy: fd.signedCopy || null, finishKg: fd.finishKg ?? null, greyKg: fd.greyKg ?? null, lossPct: fd.lossPct ?? null, returned: fd.returned || null },
          tna: { status: st.TNA, generated: !!td.rows, signedCopy: td.signedCopy || null, returned: td.returned || null },
          descriptions: { item: s.planningItemDesc, printEmbType: s.printEmbType, printEmb: s.printEmbDesc, missing: flags.descMissing },
          quota: fd.quota || checkJob(q, s.id), release: fd.release || null, nextAction: action, ageDays: ageDays(waitingSince, now),
          reuse: fd.reuse ? { matchKg: fd.reuse.matchKg, matchedLines: fd.reuse.matchedLines, hold: fd.reuseHold || null } : null,
        });
      }
      out.bulk.sort((x, y) => y.ageDays - x.ageDays);
    }

    if (canAct(a.roles, SAMPLE_PLANNING)) {
      const sheets = await this.prisma.sampleOrderSheet.findMany({ where: { status: 'TNA_PENDING' }, include: { colors: true }, orderBy: { createdAt: 'asc' }, take: 500 });
      for (const sh of sheets) {
        const row = q.samples.find((x) => x.id === sh.id);
        out.sample.push({
          id: sh.id, sheetNo: sh.sheetNo, buyer: sh.buyerName, line: row?.line?.name || sh.subBrand || null, styleNo: sh.styleNo, styleName: sh.styleName, sampleType: sh.sampleType, coll: sh.coll,
          requiredDate: ymd(sh.requiredDate), qty: sh.colors.reduce((t, c) => t + c.qty, 0), colours: sh.colors.map((c) => ({ colour: c.color, qty: c.qty })),
          merchandiserId: sh.merchandiserId || sh.createdById, merchandiser: row?.merchandiser || null, quota: row && q.active.length ? checkSample(q, row.line, sh.buyerName, { ...row, styleNo: sh.styleNo }, false) : null, ageDays: ageDays(sh.createdAt, now),
          nextAction: 'Set sample TNA or return',
        });
      }
    }
    return { ...out, counts: { bulk: out.bulk.length, sample: out.sample.length, overQuota: [...out.bulk, ...out.sample].filter((x) => x.quota?.over).length, releaseDue: out.bulk.filter((x) => x.nextAction === 'Release to knitting').length, over3Days: [...out.bulk, ...out.sample].filter((x) => x.ageDays > 3).length } };
  }

  /** Records that the physically signed copy reached Planning. Required before the approval click (agreed rule). */
  @Put('jobs/:styleId/signed-copy')
  async signed(@Param('styleId') id: string, @Body() dto: SignedDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Signed copy');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps)[dto.doc] !== 'SENT') throw new BadRequestException(`No ${DOC_NAME[dto.doc]} is waiting with Planning`);
      const before = stepDataOf(s.merchSteps, dto.doc);
      const signedCopy = { receivedById: a.id, receivedBy: a.name || null, receivedAt: new Date().toISOString(), note: dto.note || null };
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: dto.doc } }, data: { data: toJson({ ...before, signedCopy }) } });
      await audit(tx, a, `PLANNING_SIGNED_COPY_${dto.doc}`, 'STYLE', id, before.signedCopy || null, signedCopy);
      return { doc: dto.doc, signedCopy };
    });
  }

  /** Sends a fabric order sheet or TNA back to the merchandiser with a reason; they correct it and send again. */
  @Post('jobs/:styleId/return')
  async returnDoc(@Param('styleId') id: string, @Body() dto: ReturnDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Return to merchandiser');
    const reason = String(dto.reason || '').trim(); if (!reason) throw new BadRequestException('Give the reason for returning');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps)[dto.doc] !== 'SENT') throw new BadRequestException(`No ${DOC_NAME[dto.doc]} is waiting with Planning`);
      const returned = { reason, byId: a.id, by: a.name || null, at: new Date().toISOString() };
      const res = await changeStep(tx, a, s, dto.doc, 'READY', { returned, signedCopy: null });
      await tx.task.create({ data: { title: `Returned by Planning (${DOC_NAME[dto.doc]}): ${s.order.jobNo} / ${s.styleNo} — ${reason}`.slice(0, 250), module: 'MERCH', entityType: 'STYLE', entityId: id, orderId: s.orderId, ownerUserId: s.order.merchandiserId || s.order.createdById } });
      return { ...res, returned };
    });
  }

  // ---------- the merchandiser's trims checklist: Planning approves it, then the store gets it ----------
  @Get('checklists')
  async checklists(@Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Trims checklists');
    const lists = await this.prisma.trimsChecklist.findMany({ where: { status: 'SUBMITTED' }, orderBy: { submittedAt: 'asc' }, take: 500, include: { lines: { orderBy: { sortNo: 'asc' } }, style: { include: { order: { include: { buyer: true } } } } } });
    const heads = await jobHeads(this.prisma, lists.map((c) => c.styleId)), now = new Date();
    return lists.map(({ style: s, ...c }) => ({
      styleId: s.id, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, item: s.itemDescription, qty: s.quantity, merchandiser: heads.get(s.id)?.merchandiser || null, shipDate: heads.get(s.id)?.ccd || null, submittedAt: c.submittedAt, ageDays: ageDays(c.submittedAt, now),
      lines: c.lines.map((l) => ({ id: l.id, name: l.name, colour: l.colour, size: l.size, spec: l.spec, supplier: l.supplier, imported: l.imported, unit: l.unit, perPc: Number(l.perPc), wastePct: Number(l.wastePct), requiredQty: Number(l.requiredQty) })),
    }));
  }

  /** The answer carries the list, for a store that is kept in the browser. */
  @Post('jobs/:styleId/checklist/approve')
  async approveChecklist(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Trims checklist approval');
    return this.prisma.$transaction(async (tx) => {
      const s = await this.answerChecklist(tx, a, id, { status: 'READY', approvedAt: new Date() }, 'APPROVED', null);
      return { status: 'READY', store: await sendToStore(tx, a, s.orderId), list: await orderList(tx, s.orderId) };
    });
  }

  @Post('jobs/:styleId/checklist/return')
  async returnChecklist(@Param('styleId') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Return to merchandiser');
    const reason = String(dto.reason || '').trim(); if (!reason) throw new BadRequestException('Give the reason for returning');
    return this.prisma.$transaction(async (tx) => {
      const s = await this.answerChecklist(tx, a, id, { status: 'DRAFT', returnNote: reason }, 'RETURNED', reason);
      await tx.task.create({ data: { title: `Returned by Planning (trims checklist): ${s.order.jobNo} / ${s.styleNo} — ${reason}`.slice(0, 250), module: 'MERCH', entityType: 'STYLE', entityId: id, orderId: s.orderId, ownerUserId: s.order.merchandiserId || s.order.createdById } });
      return { status: 'DRAFT', returnNote: reason };
    });
  }

  /** Two people cannot answer the same list: only the first finds it waiting. */
  private async answerChecklist(tx: Tx, a: Actor, id: string, data: { status: string; approvedAt?: Date; returnNote?: string }, word: string, reason: string | null) {
    const s = await loadStyle(tx, id);
    if (!(await tx.trimsChecklist.updateMany({ where: { styleId: id, status: 'SUBMITTED' }, data })).count) throw new BadRequestException('No trims checklist is waiting with Planning');
    await closeTasks(tx, id, [CHECKLIST_TITLE]);
    await audit(tx, a, `PLANNING_CHECKLIST_${word}`, 'STYLE', id, 'SUBMITTED', { status: data.status, reason });
    return s;
  }

  /** Suggested knitting release lines from CAD consumption × colour quantity. Planning may edit before releasing. */
  @Get('jobs/:styleId/release-draft')
  async draft(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Knitting release');
    const s = await loadStyle(this.prisma, id);
    const fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET'), cad = stepDataOf(s.merchSteps, 'CAD');
    const lines = releaseDraft(colourQty(s.breakdowns as any), cad.parts || [], fd.colorCodes || {});
    return { lines, approvedFinishKg: num(fd.finishKg), check: checkRelease(lines, num(fd.finishKg)), release: fd.release || null };
  }

  /** The fabric order sheet is approved → fabric requirement goes to the knitting planner as a pending job. */
  @Post('jobs/:styleId/release')
  async release(@Param('styleId') id: string, @Body() dto: ReleaseDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Knitting release');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      const st = stepMapOf(s.merchSteps), fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET'), td = stepDataOf(s.merchSteps, 'TNA');
      if (st.FABRIC_SHEET !== 'DONE') throw new BadRequestException('Approve the fabric order sheet before releasing');
      if (fd.release) throw new BadRequestException(`Already released to knitting on ${String(fd.release.at).slice(0, 10)}`);
      const lines = dto.lines.map((l) => ({ ...l, colour: l.colour.trim(), fabric: l.fabric.trim(), finishKg: Math.round(num(l.finishKg) * 10) / 10 })) as ReleaseLine[];
      const chk = checkRelease(lines, num(fd.finishKg));
      if (!chk.ok) throw new BadRequestException(chk.errors.join('; '));
      const knitEnd = td.rows?.knit?.e || null; // company TNA key for knitting (merch.rules generateTna)
      const job = await tx.knitJob.create({ data: {
        jobCode: s.order.jobNo, buyer: s.order.buyer.name, style: s.styleNo, merchandiser: s.order.merchandiserId || null,
        shipDate: s.purchaseOrders[0]?.ccd || null, taClose: knitEnd ? new Date(knitEnd) : null, approvedAt: new Date(), status: 'PENDING_PLANNING',
        lines: toJson(lines.map((l) => ({ colour: l.colour, part: l.part, fabric: l.fabric, gsm: l.gsm, composition: l.composition, colourCode: l.colourCode, finishing: fd.finishing || [], finishKg: l.finishKg }))), createdById: a.id,
      } });
      await openFinishLines(tx, { knitJobId: job.id, job: job.jobCode, buyer: job.buyer, style: job.style, merchandiser: s.order.merchandiserId ? (await tx.user.findUnique({ where: { id: s.order.merchandiserId }, select: { name: true } }))?.name : null, ship: job.shipDate, dye: td.rows?.dye || null, lines });
      await tx.task.create({ data: { title: `Plan knitting: ${job.jobCode} / ${s.styleNo}`, module: 'KNITTING', entityType: 'KNIT_JOB', entityId: job.id, orderId: s.orderId, ownerRoleCode: 'KNIT_PLANNER' } });
      const release = { at: new Date().toISOString(), byId: a.id, by: a.name || null, knitJobId: job.id, totalFinishKg: chk.total, lines: lines.length, warnings: chk.warnings };
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'FABRIC_SHEET' } }, data: { data: toJson({ ...fd, release }) } });
      await closeTasks(tx, id, [RELEASE_TITLE]);
      await audit(tx, a, 'PLANNING_RELEASED_TO_KNITTING', 'STYLE', id, null, { release, lines });
      return { release, knitJobId: job.id, warnings: chk.warnings };
    });
  }

  /** Reuse fabric that matches this job (fresh), the hold state and reservations. */
  @Get('jobs/:styleId/reuse')
  async reuse(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...PLANNING_ROLES, 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'], 'Reuse check');
    const s = await loadStyle(this.prisma, id);
    const fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET');
    const reservations = await this.prisma.reuseReservation.findMany({ where: { styleId: id }, include: { stock: true } });
    return { ...(await styleReuse(this.prisma, s)), hold: fd.reuseHold || null, reservations };
  }

  /** Planning holds the fabric order sheet approval until the matching reuse fabric is checked physically. */
  @Put('jobs/:styleId/reuse-hold')
  async reuseHold(@Param('styleId') id: string, @Body() dto: HoldDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Reuse hold');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      if (stepMapOf(s.merchSteps).FABRIC_SHEET !== 'SENT') throw new BadRequestException('No fabric order sheet is waiting with Planning');
      const fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET');
      const reuseHold = { open: true, note: dto.note || null, byId: a.id, by: a.name || null, at: new Date().toISOString() };
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'FABRIC_SHEET' } }, data: { data: toJson({ ...fd, reuseHold }) } });
      await tx.task.create({ data: { title: `Check reuse fabric physically: ${s.order.jobNo} / ${s.styleNo}${dto.note ? ' — ' + dto.note : ''}`.slice(0, 250), module: 'MERCH', entityType: 'STYLE', entityId: id, orderId: s.orderId, ownerUserId: s.order.merchandiserId || s.order.createdById } });
      await audit(tx, a, 'PLANNING_REUSE_HOLD', 'STYLE', id, fd.reuseHold || null, reuseHold);
      return { reuseHold };
    });
  }

  /** After the physical check: use the stock (reserve kg so it is not given to another job) or mark it not suitable. */
  @Post('jobs/:styleId/reuse-decision')
  async reuseDecision(@Param('styleId') id: string, @Body() dto: DecisionDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNING_ROLES, 'Reuse decision');
    if (dto.decision === 'NOT_SUITABLE' && !String(dto.note || '').trim()) throw new BadRequestException('Write why the reuse fabric is not suitable (shade, handfeel, GSM …)');
    if (dto.decision === 'USE' && !(dto.reserve || []).length) throw new BadRequestException('Choose the reuse stock and kg to use');
    return this.prisma.$transaction(async (tx) => {
      const s = await loadStyle(tx, id);
      const fd = stepDataOf(s.merchSteps, 'FABRIC_SHEET');
      let reservedKg = 0;
      for (const r of dto.reserve || []) {
        const st = await tx.reuseStock.findUnique({ where: { id: r.stockId } });
        if (!st || st.status !== 'AVAILABLE') throw new BadRequestException('Reuse stock is no longer available');
        const avail = num(st.kg) - num(st.reservedKg);
        if (r.kg > avail + 0.01) throw new BadRequestException(`Only ${Math.round(avail)} kg left on that reuse stock`);
        await tx.reuseStock.update({ where: { id: st.id }, data: { reservedKg: { increment: r.kg } } });
        await tx.reuseReservation.create({ data: { reuseStockId: st.id, styleId: id, jobNo: s.order.jobNo, kg: r.kg, createdById: a.id } });
        reservedKg += r.kg;
      }
      const reuseHold = { ...(fd.reuseHold || {}), open: false, decision: dto.decision, decisionNote: dto.note || null, reservedKg, decidedById: a.id, decidedBy: a.name || null, decidedAt: new Date().toISOString() };
      await tx.merchStep.update({ where: { styleId_step: { styleId: id, step: 'FABRIC_SHEET' } }, data: { data: toJson({ ...fd, reuseHold }) } });
      await audit(tx, a, 'PLANNING_REUSE_DECISION', 'STYLE', id, fd.reuseHold || null, reuseHold);
      return { reuseHold };
    });
  }

  /** Full approval history of one job (who sent, signed copy, returned, approved, released). */
  @Get('jobs/:styleId/history')
  async history(@Param('styleId') id: string, @Req() req: any) {
    const a = actorOf(req); requireRole(a, PLANNERS, 'Planning approvals');
    const s = await this.prisma.style.findUnique({ where: { id }, select: { id: true } }); if (!s) throw new NotFoundException('Job / style not found');
    return this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: id, OR: [{ action: { startsWith: 'PLANNING_' } }, { action: { startsWith: 'MERCH_STEP_FABRIC_SHEET' } }, { action: { startsWith: 'MERCH_STEP_TNA' } }, { action: { startsWith: 'MERCH_TNA' } }, { action: 'MERCH_DESCRIPTIONS' }] }, orderBy: { createdAt: 'asc' }, take: 200 });
  }
}
