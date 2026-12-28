import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { JwtAuthGuard } from '../auth';
import { buyerName } from '../buyer-name';
import { PICTURE } from '../order.rules';
import { PrismaService } from '../prisma.service';
import { addMonths, collections, loadQuota, peopleOf, Quota, sampleStyles, thisMonth } from '../quota/quota.data';
import { isDate, orderedLine, OrderedSheet, planYear, ROOM_STEPS, RoomStep, sampleKeys, notYet } from '../samples/schedule.rules';
import { Actor, actorOf, audit, requireRole, seesAllJobs, toJson } from './merch.common';
import { canAct, checklistInHouse, MERCH_ROLES } from './merch.rules';
import { Answers, autoTna, cleanSampleLead, DEFAULT_SAMPLE_LEAD, LEAD_GROUPS, SAMPLE_LEAD_KEY, Section, SECTIONS, sectionsFor, SampleLead, Tna, TnaState, tnaState } from './sample-lead.rules';
import { groupOf, Hit, HIT_GROUPS, hitOf, isDelayed, isEnded, labDipOf, Line, newestOnly, PLANNABLE, PRESENT, reached, Sample, samplesOf, Start, startOf, statusOfSheet, styleKeyOf, trimsOf } from './sample-list.rules';
import { SAMPLE_PLANNING, SAMPLE_ROOM } from './sample-merch.controller';
import { doneShare } from '../planning-records/actuals.rules';
import { cleanInfo, colourKey, daysProblem, enough, Ledger, needOfSheet, QTY_KINDS, QTY_ROLES, QTY_STEP, QtyKind, qtyProblem } from './sample-qty.rules';
import { stepLines, stepSheet } from './sample-step';
import { inReport } from './sample-style.controller';
import { answerSection, approveReport, approveSheet, readSampleLead } from './sample-tna';
import { DEV_INCLUDE, nextStep, where } from './sample.common';
import { KIND_LABEL, SampleKind } from './sample.rules';
import { SAMPLE_STAGES, SAMPLE_TASKS, SampleFacts, sampleCells, sampleHold } from './sample-tracking.rules';
import { sameName, Team } from './team.rules';
import { teamsSeen } from './tracking.controller';

const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
/** Finished samples and the months of the report stay in the list for this long. */
const KEEP_MONTHS = 6;
const DAY = /^\d{4}-\d{2}-\d{2}$/, MATERIAL = ['NOT_STARTED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE', 'SENT_TO_PURCHASE', 'NOT_NEEDED', ''];
class StyleDto {
  @IsString() @MaxLength(200) styleKey!: string;
  /** address of a picture that is already uploaded; empty takes it off */ @IsOptional() @IsString() @MaxLength(200) image?: string;
  @IsOptional() @IsIn(['OFFER', 'DEVELOPMENT', '']) start?: string; @IsOptional() @IsIn(['ORDER', 'DROP', '']) decision?: string; @IsOptional() @IsString() @MaxLength(300) decisionNote?: string;
}
class MaterialDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[]; @IsOptional() @IsIn(MATERIAL) labDip?: string; @IsOptional() @IsIn(MATERIAL) trims?: string; @IsOptional() @IsIn(MATERIAL) yarn?: string; }
class ApproveDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[]; /** only for one sample; without it every sample gets its automatic days */ @IsOptional() @IsObject() activities?: Record<string, { s: string; e: string }>; @IsOptional() @Matches(DAY) plannedDelivery?: string; @IsOptional() @IsString() @MaxLength(300) quotaReason?: string; }
class AnswerDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[]; @IsOptional() @IsIn(SECTIONS) section?: Section; @IsBoolean() ok!: boolean; @IsOptional() @IsString() @MaxLength(300) note?: string; }
class StepDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[]; @IsIn(ROOM_STEPS) step!: RoomStep; /** empty takes the step back */ @IsOptional() @Matches(DAY) day?: string; /** where it was sent, or the courier number */ @IsOptional() @IsString() @MaxLength(60) note?: string; }
class QtyDto { @IsString() @MaxLength(300) key!: string; @IsIn(QTY_KINDS) kind!: QtyKind; @IsNumber() @Min(0) qty!: number; }
class QuantitiesDto { @Matches(DAY) day!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => QtyDto) rows!: QtyDto[]; }
class NeedRow { @IsString() @MaxLength(300) key!: string; /** null takes the figure away */ @IsOptional() @IsNumber() @Min(0) finishKg?: number | null; @IsOptional() @IsNumber() @Min(0) knitKg?: number | null; @IsOptional() @IsBoolean() priority?: boolean; @IsOptional() @IsObject() info?: Record<string, unknown>; }
class NeedDto { @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => NeedRow) rows!: NeedRow[]; }
class LeadDto { @IsObject() table!: SampleLead; }

export type Row = {
  id: string; from: 'ERP' | 'REPORT'; sheetId: string | null; sheetNo: string | null; sampleStyleId: string | null; styleId: string | null; styleKey: string; jobNo: string | null; buyer: string; brand: string; styleNo: string; styleName: string | null; kind: string; group: string; round: number; coll: string | null; finish: string | null; month: string;
  /** lines of the monthly report behind it */ lines: string[]; track: Record<string, string>;
  colours: ({ color: string; qty: number; sewn?: number; sent?: number; status?: string } & Partial<Ledger> & { dyedOn?: string; info?: Record<string, string> })[]; qty: number; sewn: number; sent: number; merchandiser: string | null; mine: boolean; received: string | null; due: string | null; sentAt: string | null; sentRef: string | null; result: string | null; comments: string | null; returnReason: string | null; next: string; fabric: string[][] | null; instructions: string | null;
  status: string; ended: boolean; delayed: boolean; delayReason: string | null; note: string | null; place: string | null; labDip: string | null; trims: string | null; yarn: string | null; start: Start; hit: Hit | null;
  tna: Tna | null; /** days short of what the sections need */ missing: number; tnaState: TnaState; answers: Answers; cells: ReturnType<typeof sampleCells>; hold: number;
};
type StyleRow = { key: string; buyer: string; brand: string; styleNo: string; styleName: string | null; sampleStyleId: string | null; image: string | null; ownImage: boolean; artwork: number; files: number; start: Start; decision: string | null; hit: Hit | null; jobs: string[]; merchandiser: string | null; stage: string | null };

/** Whose samples are asked for: every one, those of the teams this person leads, or the own ones. */
type Scope = { view: 'all' | 'team' | 'own'; canTeam: boolean; /** sub-brands and merchandisers of the led teams */ lines: Set<string>; ids: Set<string>; names: string[] };
/** The Sample page of Merchandising: the samples ordered in the ERP and those of the sample section's monthly report. Rules: sample-list, sample-tracking and sample-lead.rules.ts. */
@Controller('merch/sample-tracking')
@UseGuards(JwtAuthGuard)
export class SampleTrackingController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any, @Query('scope') asked?: string, @Query('room') split?: string) {
    const a = actorOf(req), q = await loadQuota(this.prisma), scope = await this.scopeOf(a, asked), { rows, room, styles, lead } = await this.load(a, q, scope), team = scope.view === 'team';
    const sections = [...(a.roles.some((r) => MERCH_ROLES.includes(r)) ? ['Merchandising'] : []), ...(a.roles.includes('SAMPLE') ? ['Sample', 'Sample Planning'] : []), ...(a.roles.includes('PLANNING') ? ['Sample Planning'] : [])];
    return {
      // A leader reads the team's samples; the own ones are changed under "My samples".
      today: factoryToday(), view: scope.view, canTeam: scope.canTeam, sections, can: { plan: canAct(a.roles, SAMPLE_PLANNING), merch: !team && canAct(a.roles, MERCH_ROLES), picture: !team && canAct(a.roles, [...MERCH_ROLES, 'SAMPLE']), room: canAct(a.roles, SAMPLE_ROOM), kinds: QTY_KINDS.filter((k) => canAct(a.roles, QTY_ROLES[k])), answer: sectionsFor(a.roles) },
      status: PRESENT, stages: SAMPLE_STAGES, tasks: SAMPLE_TASKS.map(({ key, stage, name: n, owner, needs }) => ({ key, stage, name: n, owner, needs })), rows, ...(split && { room }), styles, quota: this.quota(q, a, scope), lead: { groups: LEAD_GROUPS, sections: SECTIONS, first: DEFAULT_SAMPLE_LEAD, ...lead },
    };
  }

  /** A leader starts with the team; ?scope=own gives the own samples. Asking for a team one does not lead changes nothing. */
  private async scopeOf(a: Actor, asked?: string): Promise<Scope> {
    const all = seesAllJobs(a), teams: Team[] = all ? [] : await teamsSeen(this.prisma, a), people = teams.flatMap((t) => t.people);
    return { view: all ? 'all' : teams.length && asked !== 'own' ? 'team' : 'own', canTeam: teams.length > 0, lines: new Set(teams.flatMap((t) => t.lines)), ids: new Set(people.map((p) => p.id)), names: people.map((p) => p.name) };
  }

  /** Every sample of the scope, and the styles behind them. */
  private async load(a: Actor, q: Quota, scope: Scope) {
    const team = scope.view === 'team', all = scope.view !== 'own', day = factoryToday(), since = `${addMonths(day.slice(0, 7), 1 - KEEP_MONTHS)}`, old = new Date(`${since}-01`);
    const own = { OR: [{ merchandiserId: a.id }, { merchandiserId: null, createdById: a.id }] };
    const [allDevs, allLoose, users, plan, follows, lead] = await Promise.all([
      this.prisma.sampleStyle.findMany({ where: all ? {} : { OR: [...own.OR, { style: { order: own } }] }, include: DEV_INCLUDE, orderBy: { createdAt: 'desc' }, take: 5000 }),
      // A sample order sheet made without a style of the sample list
      this.prisma.sampleOrderSheet.findMany({ where: { sampleStyleId: null, ...(all ? {} : own) }, include: { colors: true }, orderBy: { createdAt: 'desc' }, take: 5000 }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
      this.prisma.sampleScheduleLine.findMany({ where: { month: { gte: since } } }), this.prisma.sampleFollow.findMany(), readSampleLead(this.prisma),
    ]);
    const name = new Map(users.map((u) => [u.id, u.name])), told = new Map(follows.map((f) => [`${f.styleKey}#${f.kind}#${f.month}`, f])), styleTold = (key: string) => told.get(`${key}##`);
    const brand = new Map(q.samples.map((s) => [s.id, s.line?.name || ''])), jobsOf = new Map<string, { jobNo: string; styleId: string }[]>();
    for (const j of q.bulk) { const k = styleKeyOf(j.buyer, j.styleNo), l = jobsOf.get(k) || []; if (!l.some((x) => x.styleId === j.styleId)) l.push(j); jobsOf.set(k, l); }

    // The sub-brand says whose sample it is; without one the merchandiser does.
    const lineNames = new Set(q.active.map((l) => l.name)), inTeam = (line: string, by: boolean) => (line ? scope.lines.has(line) : by), ofSheet = (s: { id: string; merchandiserId: string | null; createdById: string }) => inTeam(brand.get(s.id) || '', scope.ids.has(s.merchandiserId || s.createdById));
    const devs = team ? allDevs.filter((d) => (d.sheets.length ? d.sheets.some(ofSheet) : inTeam(lineNames.has(d.subBrand || '') ? d.subBrand! : '', scope.ids.has(d.merchandiserId || d.style?.order.merchandiserId || d.createdById)))) : allDevs, loose = team ? allLoose.filter(ofSheet) : allLoose;

    // ---- the monthly report: a sample that is also ordered in the ERP counts once, the ERP's own is kept
    const sheets = [...allDevs.flatMap((d) => d.sheets), ...allLoose], inErp = new Set((all ? sheets : await this.prisma.sampleOrderSheet.findMany({ include: { colors: true } })).flatMap((s) => sampleKeys(orderedLine(s as OrderedSheet, null))));
    const lines = plan.filter((l) => !sampleKeys(l).some((k) => inErp.has(k))).map((raw): Line => { const l = planYear(raw); return { ...(l as any), track: (l.track as any) || null, ...Object.fromEntries((['receivedOn', 'dyeClose', 'sewStart', 'sewClose', 'dueOn', 'sewnOn', 'deliveredOn'] as const).map((k) => [k, ymd(l[k])])) }; });
    const ours = (s: Sample) => { const by = (name: string) => !!s.merchandiser && sameName(s.merchandiser, name); return team ? inTeam(brand.get(s.lines[0]) || '', scope.names.some(by)) : all || by(a.name || ''); }, samples = newestOnly(samplesOf(lines)).filter(ours), apart = newestOnly(samplesOf(lines, true)).filter(ours);

    // ---- the papers of the jobs, for the pre-production samples of the report
    const jobIds = [...new Set(samples.filter((s) => s.group === 'PP').flatMap((s) => (jobsOf.get(s.styleKey) || []).map((j) => j.styleId)))], keys = [...new Set([...samples.map((s) => s.styleKey), ...devs.map((d) => styleKeyOf(d.buyer.name, d.styleNo)), ...loose.map((s) => styleKeyOf(s.buyerName, s.styleNo))])], withJob = [...new Set(keys.flatMap((k) => (jobsOf.get(k) || []).map((j) => j.styleId)))];
    const [jobs, asked, files] = await Promise.all([
      this.prisma.style.findMany({ where: { id: { in: withJob } }, select: { id: true, imageUrl: true, itemDescription: true, labDips: { select: { status: true } }, trimsChecklist: { select: { lines: { select: { orderStatus: true, requiredQty: true, receivedQty: true } } } } } }),
      this.prisma.yarnRequisition.findMany({ where: { jobNo: { not: null } }, select: { jobNo: true, status: true } }),
      this.prisma.jobFile.findMany({ where: { OR: [{ styleKey: { not: null } }, { styleId: { in: withJob } }] }, select: { kind: true, styleKey: true, styleId: true } }),
    ]);
    const job = new Map(jobs.map((j) => [j.id, j])), yarnOf = new Set(asked.map((r) => r.jobNo)), paper = new Set(jobIds);

    const facts = (f: SampleFacts) => { const cells = sampleCells(f, day); return { cells, hold: sampleHold(cells) }; };
    const reportRow = (s: Sample): Row => {
      const later: string[] = notYet(s.status), track = Object.fromEntries(Object.entries(s.track).filter(([k]) => !later.includes(k)));
      const t = told.get(`${s.styleKey}#${s.kind}#${s.month}`), found = s.group === 'PP' ? jobsOf.get(s.styleKey) || [] : [], j = found.length ? job.get(found[0].styleId) : undefined, has = j && paper.has(j.id);
      const labDip = t?.labDipStatus || (has ? labDipOf(j.labDips) : null), trims = t?.trimsStatus || (has && j.trimsChecklist ? trimsOf(checklistInHouse(j.trimsChecklist.lines.map((l) => ({ orderStatus: l.orderStatus, requiredQty: Number(l.requiredQty), receivedQty: Number(l.receivedQty) })))) : null), yarn = t?.yarnReqStatus || (found.some((x) => yarnOf.has(x.jobNo)) ? 'SENT_TO_PURCHASE' : null);
      const plans = PLANNABLE.includes(s.status), due = ymd(t?.plannedDelivery) || s.due, approved = !!t?.approvedAt, print = !s.finish || /print|emb/i.test(s.finish);
      const auto = !approved && plans && due ? autoTna({ group: s.group, from: s.received && s.received > day ? s.received : day, ordered: s.received, due, print, aop: /\baop\b/i.test(`${s.finish} ${s.note}`), plan: s }, lead.table) : null, tna = approved ? (t!.tna as Tna) : auto?.tna || null;
      const said = { ...(s.dyeClose ? { Dyeing: { e: s.dyeClose } } : {}), ...(s.sewClose ? { Sewing: { s: s.sewStart || undefined, e: s.sewClose } } : {}), ...(print && s.sewStart && s.finish ? { Print: { e: s.sewStart } } : {}) }, state = approved || plans ? tnaState({ approved, tna, answers: (t?.sections as Answers) || null }) : '';
      const f = facts({ sheet: { kind: s.group === 'SMS' || s.group === 'PP' ? s.group : s.kind, status: state === 'TO_APPROVE' ? 'TNA_PENDING' : 'APPROVED', qty: s.qty, created: s.received, requiredDate: s.due, plannedDelivery: due, tna: approved ? (t!.tna as any) : said, track, yarnReq: yarn || 'UNKNOWN', trims: trims || 'UNKNOWN', sewnQty: later.includes('sewn') ? 0 : s.sewn, sewnOn: s.sewnOn, makeStage: s.status === 'Sewing ok' ? s.status : null, sentAt: s.sent >= s.qty ? s.sentOn : null, resultAt: null, result: null, finish: s.finish, reached: reached(s.status) } });
      return {
        id: `r:${s.key}`, from: 'REPORT', sheetId: null, sheetNo: null, sampleStyleId: null, styleId: found[0]?.styleId || null, styleKey: s.styleKey, jobNo: found.map((x) => x.jobNo).join(', ') || null, buyer: s.buyer, brand: brand.get(s.lines[0]) || s.text, styleNo: s.styleNo, styleName: null, kind: s.kind, group: s.group, round: 1, coll: s.coll, finish: s.finish, month: s.month, lines: s.lines, track,
        colours: s.colours, qty: s.qty, sewn: s.sewn, sent: s.sent, merchandiser: s.merchandiser, mine: !!s.merchandiser && sameName(s.merchandiser, a.name || ''), received: s.received, due, sentAt: s.sentOn, sentRef: s.track.dhl || null, result: null, comments: null, returnReason: null, next: '', fabric: null, instructions: null,
        status: s.status, ended: isEnded(s.status), delayed: isDelayed({ status: s.status, due }, day), delayReason: s.delayReason, note: s.note, place: s.place, labDip, trims, yarn, start: null, hit: null, tna, missing: auto?.missing || 0, tnaState: isEnded(s.status) ? '' : state, answers: (t?.sections as Answers) || {}, ...f,
      };
    };

    // ---- the samples ordered in the ERP
    type Sheet = (typeof loose)[number];
    const sheetRow = (s: Sheet, base: { sampleStyleId: string | null; styleId: string | null; jobNo: string | null; buyer: string; styleName: string | null; merchandiserId: string | null; next: string; dropped?: boolean }): Row => {
      const qty = s.colors.reduce((t, c) => t + c.qty, 0), mr = base.merchandiserId || s.merchandiserId || s.createdById, group = groupOf(s.sampleType.split('+').map((t) => t.trim())), approved = s.status === 'APPROVED', due = ymd(s.plannedDelivery || s.requiredDate), status = base.dropped && !s.result ? 'Dropped' : statusOfSheet(s), ended = isEnded(status);
      const auto = s.status === 'TNA_PENDING' && due ? autoTna({ group, from: day, due, print: true, aop: /\baop\b/i.test(JSON.stringify(s.fabric || '')) }, lead.table) : null;
      return {
        id: s.id, from: 'ERP', sheetId: s.id, sheetNo: s.sheetNo, sampleStyleId: base.sampleStyleId, styleId: base.styleId, styleKey: styleKeyOf(base.buyer, s.styleNo), jobNo: group === 'PP' ? base.jobNo : null, buyer: base.buyer, brand: brand.get(s.id) || s.subBrand || '', styleNo: s.styleNo, styleName: base.styleName || s.styleName, kind: s.sampleType, group, round: s.round, coll: s.coll, finish: null, month: (ymd(s.createdAt) || '').slice(0, 7), lines: [], track: (s.track as any) || {},
        colours: s.colors.map((c) => ({ color: c.color, qty: c.qty })), qty, sewn: s.sentAt ? qty : s.sewnQty, sent: s.sentAt ? s.sentQty ?? qty : 0, merchandiser: name.get(mr) || null, mine: mr === a.id, received: ymd(s.createdAt), due, sentAt: ymd(s.sentAt), sentRef: s.sentRef, result: s.result, comments: s.comments, returnReason: s.status === 'RETURNED' ? s.returnReason : null, next: base.next, fabric: (s.fabric as string[][]) || null, instructions: s.instructions,
        status, ended, delayed: isDelayed({ status, due }, day), delayReason: s.delayReason, note: s.makeNote, place: s.place, labDip: s.labDipStatus, trims: s.trimsStatus, yarn: s.yarnReqStatus, start: null, hit: null, tna: (s.tna as Tna) || auto?.tna || null, missing: auto?.missing || 0, tnaState: ended || s.status === 'RETURNED' || s.sentAt ? '' : tnaState({ approved, tna: s.tna as Tna, answers: (s.sections as Answers) || null }), answers: (s.sections as Answers) || {},
        ...facts({ sheet: { kind: s.sampleType, status: s.status, qty, created: ymd(s.createdAt), requiredDate: ymd(s.requiredDate), plannedDelivery: ymd(s.plannedDelivery), tna: (s.tna as any) || null, track: (s.track as any) || null, yarnReq: s.yarnReqStatus, trims: s.trimsStatus, sewnQty: s.sewnQty, sewnOn: ymd(s.sewnOn), makeStage: s.makeStage, sentAt: ymd(s.sentAt), resultAt: ymd(s.resultAt), result: s.result } }),
      };
    };
    const fresh = (s: Sheet) => !s.result || !s.resultAt || s.resultAt >= old;
    const erp = devs.flatMap((d): Row[] => {
      const c = where(d), mr = d.merchandiserId || d.style?.order.merchandiserId || null, dropped = d.decision === 'DROP', base = { sampleStyleId: d.id, styleId: d.styleId, jobNo: d.style?.order.jobNo || null, buyer: d.buyer.name, styleName: d.styleName, merchandiserId: mr, next: dropped ? '' : nextStep(d)?.title || '', dropped };
      // What comes next stands on the sample it is about: the one in work, else the newest one
      const now = c.sheet?.id || d.sheets.at(-1)?.id, made = d.sheets.filter(fresh).map((s) => sheetRow(s, { ...base, next: s.id === now ? base.next : '' }));
      // The sample that is due and not ordered yet. A sample the style does not need never shows.
      if (dropped || !c.kind || !['TO_ORDER', 'REVISE'].includes(c.state || '')) return made;
      const owner = mr || d.createdById, due = ymd(d.requiredDate), group = groupOf([c.kind]);
      return [...made, { id: `${d.id}-${c.kind}`, from: 'ERP', sheetId: null, sheetNo: null, sampleStyleId: d.id, styleId: d.styleId, styleKey: styleKeyOf(d.buyer.name, d.styleNo), jobNo: group === 'PP' ? base.jobNo : null, buyer: d.buyer.name, brand: d.subBrand || '', styleNo: d.styleNo, styleName: d.styleName, kind: c.kind, group, round: (c.sheet?.round || 0) + 1, coll: null, finish: null, month: day.slice(0, 7), lines: [], track: {}, colours: [], qty: 0, sewn: 0, sent: 0,
        merchandiser: name.get(owner) || null, mine: owner === a.id, received: null, due, sentAt: null, sentRef: null, result: null, comments: null, returnReason: null, next: `Order the ${KIND_LABEL[c.kind as SampleKind]} sample`, fabric: null, instructions: null, status: 'To order', ended: false, delayed: isDelayed({ status: 'To order', due }, day), delayReason: null, note: null, place: null, labDip: null, trims: null, yarn: null, start: null, hit: null, tna: null, missing: 0, tnaState: '', answers: {}, ...facts({ sheet: null }) }];
    });
    const alone = loose.filter(fresh).map((s) => sheetRow(s, { sampleStyleId: null, styleId: null, jobNo: null, buyer: s.buyerName, styleName: s.styleName, merchandiserId: s.merchandiserId, next: '' }));
    const rows = [...erp, ...alone, ...samples.map(reportRow)], room = [...erp, ...alone, ...apart.map(reportRow)];

    // ---- the kg and pieces of every colour
    const [needs, sums] = await Promise.all([this.prisma.sampleNeed.findMany(), this.prisma.sampleQty.groupBy({ by: ['key', 'kind'], _sum: { qty: true }, _max: { day: true } })]), need = new Map(needs.map((x) => [x.key, x])), sum = new Map(sums.map((x) => [`${x.key}|${x.kind}`, Number(x._sum.qty || 0)])), dyed = new Map(sums.filter((x) => x.kind === 'DYE').map((x) => [x.key, x._max.day!.toISOString().slice(0, 10)])), num = (v: unknown) => (v == null ? null : Number(v));
    for (const r of new Set([...rows, ...room])) r.colours = r.colours.map((c) => {
      const key = colourKey(r.styleKey, r.kind, r.round, c.color), n = need.get(key), own = needOfSheet(r.fabric, c.qty, r.qty), of = (k: QtyKind) => sum.get(`${key}|${k}`) || 0;
      return { ...c, key, finishKg: num(n?.finishKg) ?? own.finishKg, knitKg: num(n?.knitKg) ?? own.knitKg, priority: !!n?.priority, knit: of('KNIT'), grey: of('GREY'), dyedOn: dyed.get(key), info: (n?.info || {}) as Record<string, string>, dye: of('DYE'), deliver: of('DELIVER'), cut: of('CUT') };
    });

    // ---- the styles: picture, artwork, how it began, whether it became an order
    const by = new Map<string, Row[]>(); for (const r of rows) by.set(r.styleKey, [...(by.get(r.styleKey) || []), r]);
    const dev = new Map(devs.map((d) => [styleKeyOf(d.buyer.name, d.styleNo), d])), count = (key: string, d: (typeof devs)[number] | undefined, kind?: string) => { const ids = (jobsOf.get(key) || []).map((j) => j.styleId); return [...(d?.files || []), ...files.filter((f) => f.styleKey === key || (f.styleId && ids.includes(f.styleId)))].filter((f) => !kind || f.kind === kind).length; };
    const styles = [...new Set([...by.keys(), ...dev.keys()])].map((key): StyleRow => {
      const l = by.get(key) || [], d = dev.get(key), t = styleTold(key), found = jobsOf.get(key) || [], f = l[0], picture = found.map((j) => job.get(j.styleId)?.imageUrl).find(Boolean) || null, decision = t?.decision || d?.decision || null;
      return { key, buyer: buyerName(f?.buyer || d!.buyer.name), brand: f?.brand || d?.subBrand || '', styleNo: f?.styleNo || d!.styleNo, styleName: d?.styleName || f?.styleName || job.get(found[0]?.styleId || '')?.itemDescription || null, sampleStyleId: d?.id || null, image: t?.image || picture, ownImage: !!t?.image, artwork: count(key, d, 'ARTWORK'), files: count(key, d),
        start: startOf(t?.start, [...l.map((r) => r.kind), ...(d?.rounds.includes('Proto') ? ['Proto'] : [])]), decision, hit: l.some((r) => HIT_GROUPS.includes(r.group)) ? hitOf({ jobs: found.length || (d?.styleId ? 1 : 0), decision }) : null, jobs: [...new Set([...found.map((j) => j.jobNo), ...(d?.style ? [d.style.order.jobNo] : [])])], merchandiser: f?.merchandiser || (d ? name.get(d.merchandiserId || d.createdById) || null : null), stage: d ? where(d).stage : null };
    });
    const style = new Map(styles.map((s) => [s.key, s])); for (const r of new Set([...rows, ...room])) { const s = style.get(r.styleKey)!; r.buyer = s.buyer; r.start = s.start; r.hit = HIT_GROUPS.includes(r.group) ? s.hit : null; r.styleName ||= s.styleName; }
    return { rows, room, styles, lead };
  }

  /** Samples against the quota: every sub-brand and, inside it, every merchandiser. A merchandiser gets the sub-brands of the own samples and jobs, with the own part of the use; a leader those of the team. Same counting as the Quota page. */
  private quota(q: Quota, a: Actor, scope: Scope) {
    const now = thisMonth(), months = Array.from({ length: KEEP_MONTHS }, (_, i) => addMonths(now, -i)), from = addMonths(now, 1 - KEEP_MONTHS), own = scope.view === 'own', merchandisers = peopleOf(q, from);
    const lines = q.active.map((l) => {
      const have = q.samples.filter((s) => s.line?.id === l.id && s.month >= from), names = [...new Set(have.map((s) => s.merchandiser).filter(Boolean))], mine = names.filter((n) => sameName(n, a.name || '')), used: Record<string, { dev: number; sms: number; other: number }> = {}, people: Record<string, { name: string; dev: number; sms: number; other: number }[]> = {}, colls: Record<string, string> = {};
      if (own ? !mine.length && !merchandisers(l.id).some((n) => sameName(n, a.name || '')) : scope.view === 'team' && !scope.lines.has(l.name)) return null;
      for (const m of months) {
        const coll = collections(q, l, m)[0]?.coll || '', of = (n?: string) => { const only = n === undefined ? undefined : (s: { merchandiser: string }) => s.merchandiser === n; return { dev: sampleStyles(q, l, 'dev', m, '', only).size, sms: sampleStyles(q, l, 'sms', m, coll, only).size, other: sampleStyles(q, l, 'other', m, '', only).size }; };
        used[m] = of(); colls[m] = coll; people[m] = (own ? mine : names).map((n) => ({ name: n, ...of(n) })).filter((p) => p.dev || p.sms || p.other);
      }
      return { id: l.id, name: l.name, team: l.team, dev: l.devQuota, sms: l.smsQuota, other: l.otherQuota, used, people, colls };
    }).filter((x) => x !== null);
    return { months, lines };
  }

  /** The papers of a style: its own and those of the job it became. */
  @Get('files')
  async files(@Query('style') key: string, @Req() req: any, @Query('scope') scope?: string) {
    const a = actorOf(req), { rows, styles } = await this.load(a, await loadQuota(this.prisma), await this.scopeOf(a, scope)), s = styles.find((x) => x.key === key); if (!s) throw new NotFoundException('Style not found');
    const jobs = await this.prisma.order.findMany({ where: { jobNo: { in: s.jobs } }, select: { styles: { select: { id: true, styleNo: true } } } }), ids = jobs.flatMap((o) => o.styles).filter((x) => x.styleNo.trim().toUpperCase() === s.styleNo.trim().toUpperCase()).map((x) => x.id);
    return { files: await this.prisma.jobFile.findMany({ where: { OR: [{ styleKey: key }, ...(s.sampleStyleId ? [{ sampleStyleId: s.sampleStyleId }] : []), ...(ids.length ? [{ styleId: { in: ids } }] : [])] }, select: { id: true, kind: true, name: true, size: true }, orderBy: { createdAt: 'asc' } }), samples: rows.filter((r) => r.styleKey === key).length };
  }

  /** A merchandiser changes the own styles; the head, the admin and the sample section every one. */
  private async mayChange(a: Actor, key: string, roles: string[]) {
    requireRole(a, roles, 'Sample follow-up');
    const [lines, devs] = await Promise.all([inReport(this.prisma, key), this.prisma.sampleStyle.findMany({ where: { styleNo: { equals: key.slice(key.indexOf('|') + 1), mode: 'insensitive' } }, include: { buyer: true, style: { select: { order: { select: { merchandiserId: true } } } } } })]), own = devs.filter((d) => styleKeyOf(d.buyer.name, d.styleNo) === key);
    if (!lines.length && !own.length) throw new NotFoundException('Style not found');
    if (a.roles.some((r) => ['ADMIN', 'MERCH_HEAD', 'SAMPLE'].includes(r))) return;
    if (!lines.some((l) => l.merchandiser && sameName(l.merchandiser, a.name || '')) && !own.some((d) => [d.merchandiserId || d.createdById, d.style?.order.merchandiserId].includes(a.id))) throw new ForbiddenException('Only the merchandiser of this style, merchandising head or admin can change it');
  }

  /** Picture, how the style began, and the buyer's decision on it. */
  @Patch('style')
  async style(@Body() b: StyleDto, @Req() req: any) {
    const a = actorOf(req); await this.mayChange(a, b.styleKey, b.start === undefined && b.decision === undefined ? [...MERCH_ROLES, 'SAMPLE'] : MERCH_ROLES);
    if (b.image && !PICTURE.test(b.image)) throw new BadRequestException('Upload the picture first');
    if (b.decision === 'DROP' && !b.decisionNote?.trim()) throw new BadRequestException('Write why the style is dropped');
    const data = { ...(b.image !== undefined && { image: b.image || null }), ...(b.start !== undefined && { start: b.start || null }), ...(b.decision !== undefined && { decision: b.decision || null, decisionNote: b.decisionNote?.trim() || null }), updatedByName: a.name || null };
    if (Object.keys(data).length < 2) throw new BadRequestException('Nothing to update');
    await this.prisma.$transaction(async (tx) => {
      const at = { styleKey_kind_month: { styleKey: b.styleKey, kind: '', month: '' } }, had = await tx.sampleFollow.findUnique({ where: at }), row = await tx.sampleFollow.upsert({ where: at, update: data, create: { styleKey: b.styleKey, ...data } });
      await audit(tx, a, 'SAMPLE_STYLE_FOLLOW', 'SAMPLE_FOLLOW', row.id, had && { image: had.image, start: had.start, decision: had.decision, decisionNote: had.decisionNote }, data);
    });
    return { ok: true };
  }

  /** Lab dip, trims order and yarn requisition of a sample of the report. A sample ordered in the ERP has its own forms. */
  @Patch('materials')
  async materials(@Body() b: MaterialDto, @Req() req: any) {
    const a = actorOf(req), of = b.ids.map((id) => this.reportKey(id)); for (const key of new Set(of.map((r) => r.styleKey))) await this.mayChange(a, key, MERCH_ROLES);
    const data = { ...(b.labDip !== undefined && { labDipStatus: b.labDip || null }), ...(b.trims !== undefined && { trimsStatus: b.trims || null }), ...(b.yarn !== undefined && { yarnReqStatus: b.yarn || null }) };
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to update');
    await this.prisma.$transaction(async (tx) => { for (const r of of) {
      const at = { styleKey_kind_month: r }, had = await tx.sampleFollow.findUnique({ where: at }), row = await tx.sampleFollow.upsert({ where: at, update: { ...data, updatedByName: a.name || null }, create: { ...r, ...data, updatedByName: a.name || null } });
      await audit(tx, a, 'SAMPLE_FOLLOW_UP', 'SAMPLE_FOLLOW', row.id, Object.fromEntries(Object.keys(data).map((k) => [k, (had as any)?.[k] ?? null])), data);
    } }, { timeout: 60_000 });
    return { done: of.length };
  }
  private reportKey(id: string) { const [styleKey, kind, month] = id.startsWith('r:') ? id.slice(2).split('#') : []; if (!month || !styleKey) throw new BadRequestException('This sample is ordered in the ERP. Change it on its own form'); return { styleKey, kind, month }; }

  /** Planning approves the T&A: one sample with the days on the screen, or many with their automatic days. */
  @Post('tna')
  async approve(@Body() b: ApproveDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_PLANNING, 'Sample T&A');
    if (b.activities && b.ids.length > 1) throw new BadRequestException('Days can be typed for one sample at a time');
    const q = await loadQuota(this.prisma), { rows } = await this.load(a, q, await this.scopeOf(a)), at = new Map(rows.map((r) => [r.id, r])), refused: { id: string; styleNo: string; why: string }[] = []; let done = 0;
    for (const id of b.ids) {
      const r = at.get(id), activities = (b.activities as Tna) || r?.tna, plannedDelivery = b.plannedDelivery || r?.due;
      try {
        if (!r || !r.tnaState) throw new BadRequestException('This sample is not waiting for a T&A');
        if (!activities || !plannedDelivery) throw new BadRequestException('Give the delivery date');
        // Many at once are only first approvals: a T&A a section sent back is looked at by itself.
        if (!b.activities && r.tnaState !== 'TO_APPROVE') throw new BadRequestException('This T&A is already approved');
        if (r.sheetId) await approveSheet(this.prisma, a, r.sheetId, { activities, plannedDelivery, quotaReason: b.quotaReason }, q);
        else await this.prisma.$transaction((tx) => approveReport(tx, a, { key: r.id, ...this.reportKey(r.id), styleNo: r.styleNo }, { activities, plannedDelivery }));
        done++;
      } catch (e: any) { if (b.ids.length === 1) throw e; refused.push({ id, styleNo: r?.styleNo || '', why: e?.response?.message || e?.message || 'Not saved' }); }
    }
    return { done, refused };
  }

  /** The sample room saves a step for one or many samples, or takes it back. What cannot be saved is named, the rest is. */
  @Post('step')
  async step(@Body() b: StepDto, @Req() req: any) {
    const a = actorOf(req), courier = b.step === 'send' && !canAct(a.roles, SAMPLE_ROOM); requireRole(a, courier ? [...MERCH_ROLES] : SAMPLE_ROOM, 'Sample room work');
    if (b.day && !isDate(b.day)) throw new BadRequestException('The date is not valid'); if (b.day && b.day > factoryToday()) throw new BadRequestException('The date cannot be in the future');
    const { rows, room } = await this.load(a, await loadQuota(this.prisma), await this.scopeOf(a)), at = new Map([...rows, ...room].map((r) => [r.id, r])), s = { step: b.step, day: b.day || null, note: b.note }, refused: { styleNo: string; why: string }[] = []; let done = 0;
    for (const id of new Set(b.ids)) {
      const r = at.get(id);
      try {
        if (!r || (!r.sheetId && !r.lines.length)) throw new BadRequestException('it is not ordered yet');
        if (courier) { if (!r.track.handover) throw new BadRequestException('the sample room has not handed it over yet'); await this.mayChange(a, r.styleKey, MERCH_ROLES); } // the merchandiser sends what was handed over
        await this.prisma.$transaction((tx) => (r.sheetId ? stepSheet(tx, a, r.sheetId, s) : stepLines(tx, a, r.lines, s)));
        done++;
      } catch (e: any) { if (!(e instanceof BadRequestException)) throw e; refused.push({ styleNo: r?.styleNo || '', why: e.message }); }
    }
    if (!done) throw new BadRequestException(`${refused[0].styleNo}: ${refused[0].why}`);
    return { done, refused };
  }

  /** What was entered for one day, for the entry pages of sample knitting, sample dyeing and the cutting. */
  @Get('quantities')
  async quantities(@Query('day') day?: string) {
    if (!day || !isDate(day)) throw new BadRequestException('The date is not valid');
    return { day, rows: (await this.prisma.sampleQty.findMany({ where: { day: new Date(`${day}T00:00:00Z`) } })).map((r) => ({ key: r.key, kind: r.kind, qty: Number(r.qty), by: r.byName })) };
  }

  /** The kg or pieces of one day, by colour. A figure takes the place of the one saved for that day; 0 takes it away. Enough of it finishes the step. */
  @Post('quantities')
  async saveQuantities(@Body() b: QuantitiesDto, @Req() req: any) {
    const a = actorOf(req); for (const k of new Set(b.rows.map((r) => r.kind))) requireRole(a, QTY_ROLES[k], 'Sample quantities');
    if (!isDate(b.day)) throw new BadRequestException('The date is not valid'); if (b.day > factoryToday()) throw new BadRequestException('The date cannot be in the future');
    const colours = await this.colours(a), day = new Date(`${b.day}T00:00:00Z`), refused: { styleNo: string; why: string; key: string; kind: string }[] = []; let done = 0;
    for (const x of b.rows) {
      const at = colours.get(x.key); if (!at) { refused.push({ styleNo: x.key.split('#')[0].split('|')[1] || '', why: 'it is not in the list any more', key: x.key, kind: x.kind }); continue; }
      const why = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${x.key}))`;
        const had = await tx.sampleQty.findMany({ where: { key: x.key } }), of = (k: QtyKind, all = true) => had.filter((h) => h.kind === k && (all || +h.day !== +day)).reduce((t, h) => t + Number(h.qty), 0), l: Ledger = { ...at.ledger, knit: of('KNIT'), grey: of('GREY'), dye: of('DYE'), deliver: of('DELIVER'), cut: of('CUT') };
        const no = qtyProblem(x.kind, x.qty, of(x.kind, false), l); if (no) return no;
        const id = { key_kind_day: { key: x.key, kind: x.kind, day } }, was = had.find((h) => h.kind === x.kind && +h.day === +day);
        if (x.qty > 0) await tx.sampleQty.upsert({ where: id, update: { qty: x.qty, byName: a.name || null }, create: { key: x.key, kind: x.kind, day, qty: x.qty, byName: a.name || null } }); else if (was) await tx.sampleQty.delete({ where: id });
        await audit(tx, a, 'SAMPLE_QTY', 'SAMPLE_COLOUR', x.key, was ? { kind: x.kind, day: b.day, qty: Number(was.qty) } : null, { kind: x.kind, day: b.day, qty: x.qty });
        const total = of(x.kind, false) + x.qty; at.ledger = { ...l, ...({ KNIT: { knit: total }, GREY: { grey: total }, DYE: { dye: total }, DELIVER: { deliver: total }, CUT: { cut: total } })[x.kind] }; return '';
      });
      if (why) refused.push({ styleNo: at.row.styleNo, why, key: x.key, kind: x.kind }); else done++;
    }
    if (!done) throw new BadRequestException(`${refused[0].styleNo}: ${refused[0].why}`);
    // The step follows the quantity: for a sample ordered in the ERP once every colour has enough, for the report colour by colour.
    const asked = new Map(b.rows.filter((x) => colours.has(x.key)).map((x) => [`${colours.get(x.key)!.row.id}|${x.kind}|${colours.get(x.key)!.row.sheetId ? '' : x.key}`, x]));
    for (const x of asked.values()) {
      const step = QTY_STEP[x.kind]; if (!step) continue; const at = colours.get(x.key)!, s = { step, day: b.day }, ok = (key: string) => { const c = colours.get(key)!; return enough(c.ledger, x.kind, c.qty, doneShare()); };
      if (at.row.sheetId ? !at.row.colours.every((c) => ok(c.key!)) : !ok(x.key)) continue;
      try { await this.prisma.$transaction((tx) => (at.row.sheetId ? stepSheet(tx, a, at.row.sheetId, s) : stepLines(tx, a, at.lines, s))); } catch (e) { if (!(e instanceof BadRequestException)) throw e; } // the step was ticked before, or the T&A is not approved yet
    }
    return { done, refused };
  }
  /** Every colour that can be worked on, with all its lines in the report. */
  private async colours(a: Actor) {
    const every = { ...a, roles: ['ADMIN'] }, { rows } = await this.load(every, await loadQuota(this.prisma), await this.scopeOf(every)), out = new Map<string, { row: Row; qty: number; ledger: Ledger; lines: string[] }>(), live = rows.filter((r) => !r.ended && (r.sheetId || r.lines.length));
    const lines = new Map((await this.prisma.sampleScheduleLine.findMany({ where: { id: { in: live.flatMap((r) => r.lines) } }, select: { id: true, color: true } })).map((l) => [l.id, l.color]));
    for (const row of live) for (const c of row.colours) { const had = out.get(c.key!); out.set(c.key!, { row, qty: (had?.qty || 0) + c.qty, ledger: c as Ledger, lines: row.lines.filter((id) => colourKey(row.styleKey, row.kind, row.round, lines.get(id) || '') === c.key) }); }
    return out;
  }

  /** What a colour needs, and whether it goes before the others. */
  @Post('need')
  async need(@Body() b: NeedDto, @Req() req: any) {
    const a = actorOf(req), has = (k: 'finishKg' | 'knitKg' | 'priority' | 'info') => b.rows.some((r) => r[k] !== undefined); if (has('finishKg') || has('knitKg') || has('info')) requireRole(a, [...QTY_ROLES.KNIT, ...QTY_ROLES.DYE, 'PLANNING'], 'Sample fabric'); if (has('priority')) requireRole(a, SAMPLE_PLANNING, 'Sample priority');
    const colours = await this.colours(a), rows = b.rows.filter((r) => colours.has(r.key)); if (!rows.length) throw new BadRequestException('This sample is not in the list any more');
    await this.prisma.$transaction(async (tx) => { for (const { key, ...x } of rows) {
      const had = await tx.sampleNeed.findUnique({ where: { key } }), data = { ...(x.finishKg !== undefined && { finishKg: x.finishKg }), ...(x.knitKg !== undefined && { knitKg: x.knitKg }), ...(x.priority !== undefined && { priority: x.priority }), ...(x.info && { info: toJson(cleanInfo(had?.info, x.info)) }) }; if (!Object.keys(data).length) continue;
      const row = colours.get(key)!.row, plan = (row.tna || {}) as Record<string, { s?: string; e?: string } | undefined>, no = x.info && daysProblem({ knitStart: plan.Knitting?.s || '', knitEnd: plan.Knitting?.e || '', dyeStart: plan.Dyeing?.s || '', dyeEnd: plan.Dyeing?.e || '', ...(data.info as Record<string, string>) }); if (no) throw new BadRequestException(`${row.styleNo}: ${no}`);
      await tx.sampleNeed.upsert({ where: { key }, update: { ...data, updatedByName: a.name || null }, create: { key, ...data, updatedByName: a.name || null } }); await audit(tx, a, 'SAMPLE_NEED', 'SAMPLE_COLOUR', key, had && toJson(Object.fromEntries(Object.keys(data).map((k) => [k, (had as any)[k]]))), data);
    } }, { timeout: 60_000 });
    return { done: rows.length };
  }

  /** A section accepts its sample work orders, or sends one back to Planning. */
  @Post('answer')
  async answer(@Body() b: AnswerDto, @Req() req: any) {
    const a = actorOf(req), may = sectionsFor(a.roles); if (!may.length || (b.section && !may.includes(b.section))) throw new ForbiddenException('This is the work of another section');
    if (!b.ok && b.ids.length > 1) throw new BadRequestException('Return one sample at a time');
    const every = { ...a, roles: ['ADMIN'] }, { rows } = await this.load(every, await loadQuota(this.prisma), await this.scopeOf(every)), at = new Map(rows.map((r) => [r.id, r])); let done = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const id of b.ids) {
        const r = at.get(id); if (!r) throw new NotFoundException('Sample not found');
        const list = b.section ? [b.section] : may.filter((s) => r.tna?.[s] && r.answers[s]?.status !== 'ACCEPTED');
        for (const s of ['WITH_SECTIONS', 'RETURNED', 'ACCEPTED'].includes(r.tnaState) ? list : []) { await answerSection(tx, a, r.sheetId ? { sheetId: r.sheetId } : { follow: { key: id, ...this.reportKey(id), styleNo: r.styleNo } }, s, b.ok, b.note); done++; }
      }
    }, { timeout: 60_000 });
    if (!done) throw new BadRequestException('Nothing to answer here: Planning has not approved the T&A yet, or your section has accepted it');
    return { done };
  }

  @Put('lead')
  async saveLead(@Body() b: LeadDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, SAMPLE_PLANNING, 'Sample lead times');
    const value = toJson(cleanSampleLead(b.table));
    await this.prisma.$transaction(async (tx) => {
      const was = await tx.factorySetting.findUnique({ where: { key: SAMPLE_LEAD_KEY } });
      await tx.factorySetting.upsert({ where: { key: SAMPLE_LEAD_KEY }, update: { value, updatedByName: a.name || null }, create: { key: SAMPLE_LEAD_KEY, value, updatedByName: a.name || null } });
      await audit(tx, a, 'SAMPLE_LEAD_TIMES_CHANGED', 'PLANNING', 'SAMPLE', was?.value ?? null, value);
    });
    return readSampleLead(this.prisma);
  }
}
