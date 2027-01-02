import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { buyerName } from '../buyer-name';
import { cuttingTables } from '../cutting/tables';
import { isReleased } from '../ie/bulletin.release';
import { isMachine } from '../ie/bulletin.sheet';
import { QCO_DEFAULTS, qcoStandard } from '../ie/floor.rules';
import { classify } from '../ie/library.rules';
import { baseJob, kindOf } from '../ie/plan.rules';
import { actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { hoursOf, machinesOfPlan, NFL_SHIFTING_LINES, PlanningController } from '../planning';
import { LEARNING_DAYS, sewingDays } from '../planning.curve';
import { addWorkingDays, dateOnly, firstCcd, followDates, floorTable, floorText, floorUsed, holidaysOn, lineSpan, offDays, openDay, overlappingPlans, pushLaterPlans, styleFacts, workingDays, type HolidayEntry } from '../planning.rules';
import { PrismaService } from '../prisma.service';
import { jobHeads } from '../production/job.heads';
import { group, lineKey, sewingPlaces } from '../production/places';
import { needsOf } from '../production/production.rules';
import { FIELDS, loadsOf } from './actuals.rules';
import { Busy, firstPlace, floorFit, layout, machineMoves, Op, placeJobs, rateLine, SectionJob } from './line.rules';
import { betterLines, forecast, reasonsOf, type Watch } from './line-watch.rules';
import { cancelledStyles } from './ship-plan';
import { openWork } from './open-work';
import { garmentOf, readParts } from './parts.rules';

const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const DAY = /^\d{4}-\d{2}-\d{2}$/, plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const SECTIONS = ['cutting', 'printing', 'embroidery'] as const; type Section = (typeof SECTIONS)[number];
class SectionPlanDto { @IsIn(SECTIONS) section!: Section; @IsOptional() @IsString() @MaxLength(40) row?: string; @IsOptional() @Matches(DAY) start?: string; @IsOptional() @IsBoolean() auto?: boolean; }
class RevisionDto { @IsString() @MaxLength(60) floor!: string; @IsOptional() @IsString() @MaxLength(300) note?: string; }
type PlanRow = { id: string; jobNo: string; qty: number; item: string | null; line: string | null; factory: string | null; start: string; finish: string; split: any; dates?: any };

/** The line plan: which line suits a job, the tables and machines before sewing, and the revisions of a floor. */
@Controller('planning')
@UseGuards(JwtAuthGuard)
export class LinePlanController {
  constructor(private prisma: PrismaService) {}

  private async holidays() { return new PlanningController(this.prisma).holidays(); }
  private view(req: any) { if (!canAct(actorOf(req).roles, ['PLANNING', 'MANAGEMENT'])) throw new ForbiddenException('Planning / management view access is required'); }
  private plans = () => this.prisma.$queryRaw<PlanRow[]>`
    SELECT s.id, o."jobNo", s.quantity AS qty, COALESCE(s."planningItemDesc", s."itemDescription") AS item, g->>'lineCode' AS line, COALESCE(g->>'factoryCode', 'NFL') AS factory, left(g->>'startDate', 10) AS start, left(COALESCE(g->>'finishDate', g->>'startDate'), 10) AS finish, g->'splitPlan' AS split, g->'lineDates' AS dates
    FROM (SELECT *, "sourceMetadata"->'ganttPlan' AS g FROM "Style") s JOIN "Order" o ON o.id = s."orderId"
    WHERE g->>'lineCode' IS NOT NULL AND g->>'startDate' IS NOT NULL AND upper(COALESCE(g->>'planningStatus', '')) NOT IN ('COMPLETED', 'CANCELLED')`;

  /** Every sewing line with its first free place for this job and a rating, the best first. */
  @Get('lines/rate')
  async rate(@Req() req: any, @Query('styleId') styleId: string, @Query('start') from?: string, /** only for `fix`: the job keeps this many working days on every line */ keepDays = 0) {
    this.view(req);
    const style = await this.prisma.style.findUnique({ where: { id: String(styleId || '') }, include: { order: { include: { buyer: true } }, purchaseOrders: true } }); if (!style) throw new BadRequestException('Job not found');
    const sm = (style.sourceMetadata || {}) as any, today = factoryToday(), wanted = DAY.test(from || '') ? from! : dateOnly(sm.ganttPlan?.startDate || sm.planning?.sewingStartDate) || today;
    const [rows, places, days, off, skills, made, rules, pools] = await Promise.all([
      this.plans(), sewingPlaces(this.prisma), this.holidays(), cancelledStyles(this.prisma), this.prisma.ieSkillMatrix.findMany({ where: { active: true, lineCode: { not: null } }, select: { employeeId: true, employeeName: true, factoryCode: true, lineCode: true, operation: true, machineType: true, skillLevel: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'lineName', 'entryDate'], where: { process: 'SEW', qty: { gt: 0 }, lineName: { not: null } }, _sum: { qty: true } }), this.prisma.ieQcoRule.findMany({ where: { active: true } }), this.prisma.machinePool.findMany({ where: { active: true } }),
    ]);
    const planning = new PlanningController(this.prisma), limits = await planning.floorLimits(), used = floorTable((await planning.floorPlans()).filter((j) => j.id !== style.id), today), installed = new Map<string, number>();
    for (const l of places.by.values()) { const k = `${l.factory}|${l.floor}`; installed.set(k, (installed.get(k) || 0) + pools.reduce((a, p) => a + (l.ids.includes(String(p.lineId)) ? p.machineCount : 0), 0)); }
    const on = new Map<string, (PlanRow & Busy)[]>(), byId = new Map(rows.map((r) => [r.id, r] as const)), put = (factory: string | null, line: string | null, r: PlanRow) => {
      // "K" in their sheet means K1 and K2: such a plan keeps both busy.
      const f = places.find(factory || 'NFL', line || ''), keys = f?.key ? [f.key] : f ? [...places.by.keys()].filter((k) => k.startsWith(lineKey(factory, f.line))) : [];
      for (const key of keys) on.set(key, [...(on.get(key) || []), { ...r, ...(lineSpan({ startDate: r.start, finishDate: r.finish, lineDates: r.dates }, String(factory || 'NFL'), line) as { start: string; finish: string }), styleId: r.id }]);
    };
    for (const r of rows) if (r.id !== style.id && !off.has(r.id)) { put(r.factory, r.line, r); for (const x of Array.isArray(r.split) ? r.split : []) put(x.factoryCode || r.factory, x.lineCode, r); }
    const kinds = new Map<string, ReturnType<typeof classify>>(), kind = (text?: string | null) => { const t = text || '', k = kinds.get(t) || classify(t); kinds.set(t, k); return k; };
    const ie = sm.ieBulletin || {}, own = ie.itemGroup ? { itemGroup: String(ie.itemGroup), subItem: String(ie.subItem || '') } : kind([style.planningItemDesc, style.itemDescription].filter(Boolean).join(' ')), known = !!own.itemGroup && own.itemGroup !== 'Other';
    const smv = num(ie.smv) || num(sm.ganttPlan?.smv), people = num(ie.manpower) || num(sm.ganttPlan?.manpower), eff = num(ie.achievableEfficiencyPct) || num(sm.ganttPlan?.efficiencyPct) || 65, ccd = dateOnly(firstCcd(style)), change = smv ? qcoStandard(smv, (rules.length ? rules : QCO_DEFAULTS) as any) || 0 : 0;
    const machinesNeeded = num(ie.machineQty) || num(sm.ganttPlan?.machineQty), earliest = wanted > today ? wanted : plus(today, 1);
    const spots = [...places.by.values()].map((l) => {
      const floor = `${l.factory}|${l.floor}`;
      const busy = (on.get(l.key) || []).filter((b) => b.finish >= today), before = (on.get(l.key) || []).filter((b) => b.finish < today).sort((a, b) => b.finish.localeCompare(a.finish))[0], shift = l.factory === 'NFL' && NFL_SHIFTING_LINES.has(l.line.toUpperCase());
      const hours = shift ? 16 : num(sm.ganttPlan?.workingHours) || 8, holidays = holidaysOn(days, floor, hours + (shift ? 0 : num(sm.ganttPlan?.overtimeHours))), next = (d: string) => dateOnly(openDay(new Date(d), holidays))!, target = smv && people ? (people * hours * 60 * eff) / 100 / smv : num(ie.dailyTarget) || num(sm.ganttPlan?.dailyTarget) || 1400;
      const finishOf = (s: string, p: Busy | null) => { if (keepDays) return dateOnly(addWorkingDays(new Date(s), keepDays, holidays))!; const q = p && byId.get(p.styleId), same = !!q && known && kind(q.item).itemGroup === own.itemGroup; return dateOnly(addWorkingDays(new Date(s), sewingDays({ qty: style.quantity, fullTarget: target, startPct: same ? eff : Math.max(35, eff - 10), fullPct: eff, learningDays: same ? 1 : LEARNING_DAYS, changeoverDays: change / (hours * 60) }).length, holidays))!; };
      // The first place where the floor has the machines too. Without a figure from Planning the machines of its lines only give a warning.
      const max = limits[floor] || installed.get(floor) || 0, full = (x: { start: string; finish: string }) => { if (max && machinesNeeded) for (let d = x.start; d <= x.finish; d = plus(d, 1)) { const n = floorUsed(used, floor, d, l.key, machinesNeeded); if (n > max && n > floorUsed(used, floor, d)) return { day: d, text: floorText(floor, n, d, max) }; } return null; };
      let p = firstPlace(busy, earliest, next, finishOf), over = full(p); for (let n = 0; limits[floor] && over && n < 120; n++) { p = firstPlace(busy, plus(over.day, 1), next, finishOf); over = full(p); }
      return { l, over: over?.text || '', barred: !!over && limits[floor] > 0, target: Math.round(target), ...p, prev: p.prev || (before as Busy | undefined) || null };
    });
    // Layouts: the job's own bulletin, a repeat lot's, else the library bulletin of the same item.
    const beside = [...new Set(spots.flatMap((s) => (s.prev ? [s.prev.styleId] : [])))], ops = (l: any[]): Op[] => (l || []).filter((o) => isMachine(o.machineType || '') && num(o.manpower)).map((o) => ({ key: kindOf(o.machineType).key, people: num(o.manpower) }));
    const layouts = new Map((beside.length || 1 ? await this.prisma.$queryRaw<{ id: string; ops: any[] }[]>`SELECT id, "sourceMetadata"->'ieBulletin'->'operations' AS ops FROM "Style" WHERE id = ANY(${[style.id, ...beside]}) AND jsonb_typeof("sourceMetadata"->'ieBulletin'->'operations') = 'array'` : []).map((x) => [x.id, ops(x.ops)] as const));
    if (!layouts.get(style.id)?.length) for (const l of await this.prisma.$queryRaw<{ jobNo: string; ie: any }[]>`SELECT o."jobNo", s."sourceMetadata"->'ieBulletin' AS ie FROM "Style" s JOIN "Order" o ON o.id = s."orderId" WHERE substring(o."jobNo" from '^[0-9]{4,8}') = ${baseJob(style.order.jobNo)} AND jsonb_typeof(s."sourceMetadata"->'ieBulletin'->'operations') = 'array'`) if (isReleased(l.ie.status)) layouts.set(style.id, ops(l.ie.operations));
    const library = new Map<string, Op[]>();
    for (const d of await this.prisma.ieBulletinDoc.findMany({ where: { itemGroup: { in: [...new Set([own.itemGroup, ...beside.map((id) => kind(byId.get(id)?.item).itemGroup)])].filter(Boolean) } }, select: { itemGroup: true, subItem: true, data: true }, orderBy: { standard: 'desc' }, take: 400 })) { const l = ops((d.data as any)?.operations); if (l.length) { library.set(`${d.itemGroup}|${d.subItem}`, l); library.set(d.itemGroup, l); } }
    const machines = (id: string, k: { itemGroup: string; subItem: string }) => { const l = layouts.get(id); return l?.length ? l : library.get(`${k.itemGroup}|${k.subItem}`) || library.get(k.itemGroup) || null; };
    const mine = machines(style.id, own), seq = mine && layout(mine), need = mine ? new Map([...group(mine, (o) => o.key)].map(([k, l]) => [k, l.reduce((a, o) => a + o.people, 0)] as const)) : null;
    const bySkill = group(skills, (s) => lineKey(s.factoryCode, s.lineCode)), sewn = new Map<string, { qty: number; days: Set<string> }>();
    for (const m of made) { const r = byId.get(m.styleId), at = places.find(r?.factory || undefined, m.lineName!)?.key || places.find('NCL', m.lineName!)?.key; if (!r || !at || !known || kind(r.item).itemGroup !== own.itemGroup) continue; const x = sewn.get(at) || { qty: 0, days: new Set<string>() }; x.qty += m._sum.qty || 0; x.days.add(m.entryDate.toISOString().slice(0, 10)); sewn.set(at, x); }
    const lines = spots.map(({ l, over, barred, target, start, finish, prev, next: after }) => {
      const last = prev && byId.get(prev.styleId), lk = last ? kind(last.item) : null, nk = after ? kind(byId.get(after.styleId)?.item) : null, hist = sewn.get(l.key), same = (k: typeof lk) => !!k && k.itemGroup === own.itemGroup, exact = (k: typeof lk) => same(k) && k!.subItem === own.subItem;
      const item = !known ? null : exact(lk) || exact(nk) ? 1 : same(lk) || same(nk) ? 0.7 : hist ? 0.4 : 0, prior = last && machines(last.id, lk!), moves = seq && prior ? { moved: machineMoves(layout(prior), seq), all: seq.length } : null;
      const crew = bySkill.get(l.key) || bySkill.get(lineKey(l.factory, l.line.replace(/[AB12]$/, ''))), skill = crew?.length && need ? { need: [...need.values()].reduce((a, b) => a + b, 0), have: [...need].reduce((a, [k, n]) => a + Math.min(n, new Set(crew.filter((s) => s.skillLevel >= 3 && kindOf(s.machineType || '').key === k).map((s) => s.employeeId || s.employeeName)).size), 0) } : null;
      const r = rateLine({ item, itemText: item === 1 ? `Same item, ${own.subItem || own.itemGroup}` : item === 0.7 ? `Same item, ${own.itemGroup}` : item ? `${own.itemGroup} sewn here before` : `${own.itemGroup} is new here`, moves, skill, past: hist && hist.days.size >= 3 && target ? hist.qty / hist.days.size / target : null, spare: ccd ? diff(finish, ccd) : null, floor: floorFit(buyerName(style.order.buyer?.name), l.factory, l.floor) });
      return { key: l.key, over, barred, lineId: l.ids[0], line: l.line, floor: l.floor, factory: l.factory, start, finish, spare: ccd ? diff(finish, ccd) : null, target, after: last?.jobNo || null, changeover: moves && change ? Math.round((change * (0.15 + (0.85 * moves.moved) / moves.all)) / 5) * 5 : null, ...r };
    }).sort((a, b) => Number(!!a.over) - Number(!!b.over) || Number((b.spare ?? 0) >= 0) - Number((a.spare ?? 0) >= 0) || b.score - a.score || a.finish.localeCompare(b.finish));
    return { styleId: style.id, jobNo: style.order.jobNo, item: known ? [own.itemGroup, own.subItem].filter(Boolean).join(' · ') : null, wanted, ccd, bulletin: layouts.get(style.id)?.length ? 'OWN' : mine ? 'LIBRARY' : 'NONE', lines };
  }

  /** Jobs that need another plan, with the reason, and jobs for which a line with the same item has free days. Worked out from the plans of this moment. */
  @Get('lines/watch')
  async watch(@Req() req: any) {
    this.view(req);
    const planning = new PlanningController(this.prisma), today = factoryToday();
    const [rows, places, days, cancelled, made, limits, plans] = await Promise.all([planning.gantt(req, plus(today, -30)), sewingPlaces(this.prisma), this.holidays(), cancelledStyles(this.prisma), this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate'], where: { process: 'SEW', qty: { gt: 0 }, entryDate: { gte: new Date(plus(today, -14)), lt: new Date(today) } }, _sum: { qty: true }, orderBy: { entryDate: 'desc' } }), planning.floorLimits(), planning.floorPlans()]);
    const perDay = group(made, (m) => m.styleId), own = new Map<string, HolidayEntry[]>(), holidaysOf = (floor?: string) => { const k = floor || ''; if (!own.has(k)) own.set(k, holidaysOn(days, floor)); return own.get(k)!; };
    const jobs = new Map<string, { row: any; w: Watch; floor?: string }>();
    for (const r of rows) {
      const g = r.ganttPlan; if (!g?.lineCode || !g.startDate || !g.finishDate || cancelled.has(r.styleId) || ['COMPLETED', 'CANCELLED'].includes(String(g.planningStatus || '').toUpperCase())) continue;
      const factory = String(g.factoryCode || 'NFL').toUpperCase(), at = places.find(factory, g.lineCode), last = (perDay.get(r.styleId) || []).slice(0, 3), s = r.ready, back = (v: number) => Math.round((v / Math.max(1, r.orderQty)) * 100);
      const lines = [{ factoryCode: factory, lineCode: g.lineCode }, ...(g.splitPlan || [])].flatMap((x: any) => { const f = String(x.factoryCode || factory).toUpperCase(), p = places.find(f, x.lineCode); return (p?.key ? [p.key] : p ? [...places.by.keys()].filter((k) => k.startsWith(lineKey(f, p.line))) : []).map((key) => ({ key, ...(lineSpan(g, f, x.lineCode) as { start: string; finish: string }) })); });
      jobs.set(r.styleId, { row: r, floor: at ? `${factory}|${at.floor}` : undefined, w: {
        id: r.styleId, jobNo: r.jobNo, item: r.itemGroup === 'Other' ? '' : r.itemGroup, sub: r.subItem, qty: r.orderQty, sewn: s.sewn, pace: last.length ? last.reduce((a, m) => a + (m._sum.qty || 0), 0) / last.length : 0, ccd: dateOnly(r.ccd), start: dateOnly(g.startDate)!, finish: dateOnly(g.finishDate)!, lines, locked: !!g.locked, begun: s.sewn > 0, sundays: g.skipSunday === false,
        // Without an entry of the store nobody can say that the fabric is late. Print and embroidery: the same share that lets a line begin.
        before: [...(s.fabricPct === null ? [] : [{ key: 'FABRIC' as const, due: r.due.fabric, ready: s.fabricPct >= 97, text: `${s.fabricPct}%` }]), ...(s.print === null ? [] : [{ key: 'PRINT' as const, due: r.due.printing, ready: back(s.print) >= 70, text: `${back(s.print)}%` }]), ...(s.emb === null ? [] : [{ key: 'EMB' as const, due: r.due.embroidery, ready: back(s.emb) >= 70, text: `${back(s.emb)}%` }])],
      } });
    }
    const list = [...jobs.values()], used = floorTable(plans, today), known = (w: Watch) => w.before.some((b) => b.key === 'FABRIC') && w.before.every((b) => b.ready);
    const replan = list.flatMap(({ row, w, floor }) => {
      const reasons = reasonsOf(w, today, holidaysOf(floor)); if (!reasons.length) return [];
      // Material is late: the next job of the line whose material is here can go first.
      const next = reasons.some((x) => ['FABRIC', 'PRINT', 'EMB'].includes(x.key)) && !w.locked && w.lines.length === 1 ? list.filter((x) => x.w.lines.length === 1 && x.w.lines[0].key === w.lines[0].key && x.w.start > w.start && !x.w.begun && !x.w.locked && known(x.w)).sort((a, b) => a.w.start.localeCompare(b.w.start))[0]?.row : null;
      return [{ row, floor, reasons, forecast: forecast(w, today, holidaysOf(floor)), next: next || null }];
    }).sort((a, b) => String(a.row.ganttPlan.startDate).localeCompare(String(b.row.ganttPlan.startDate)));
    const lines = [...places.by.values()].map((l) => ({ key: l.key, factory: l.factory, floor: `${l.factory}|${l.floor}` })), at = new Map(lines.map((l) => [l.key, l]));
    const fits = (j: Watch, key: string, start: string, finish: string) => { const floor = at.get(key)!.floor, max = limits[floor], need = machinesOfPlan(jobs.get(j.id)!.row); if (max && need) for (let d = start; d <= finish; d = plus(d, 1)) { const n = floorUsed(used, floor, d, key, need); if (n > max && n > floorUsed(used, floor, d)) return false; } return true; };
    const better = betterLines(list.map((x) => x.w), lines, today, (key) => holidaysOf(at.get(key)?.floor), fits).map((b) => { const l = places.by.get(b.line)!, side = jobs.get(b.beside)!.w; return { row: jobs.get(b.id)!.row, lineId: l.ids[0], line: l.line, floor: `${l.factory}|${l.floor}`, start: b.start, finish: b.finish, beside: side.jobNo, item: side.item }; }).sort((a, b) => a.start.localeCompare(b.start));
    return { replan, better };
  }

  /** Two or three ways to bring a job back before its ship date. Nothing is saved: Planning picks one and sees what it changes first. */
  @Get('lines/fix')
  async fix(@Req() req: any, @Query('styleId') styleId: string) {
    this.view(req);
    const style = await this.prisma.style.findUnique({ where: { id: String(styleId || '') }, include: { purchaseOrders: true } }), g = (style?.sourceMetadata as any)?.ganttPlan;
    if (!style || !g?.lineCode || !g.startDate || !g.finishDate) throw new BadRequestException('This job has no line yet');
    const planning = new PlanningController(this.prisma), today = factoryToday(), tomorrow = plus(today, 1), ccd = dateOnly(firstCcd(style)), start = dateOnly(g.startDate)!; let finish = dateOnly(g.finishDate)!;
    if (!ccd || g.locked) return { shipDate: ccd, locked: !!g.locked, options: [] };
    const [days, places, sewnRows] = await Promise.all([this.holidays(), sewingPlaces(this.prisma), this.prisma.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SEW', qty: { gt: 0 } } })]);
    const sewn = new Set(sewnRows.map((r) => r.styleId)), factory = String(g.factoryCode || 'NFL').toUpperCase(), at = places.find(factory, g.lineCode), floor = at ? `${factory}|${at.floor}` : undefined, holidays = holidaysOn(days, floor, hoursOf(g)), skip = g.skipSunday ?? true;
    // A job that is being sewn ends when its pace says, not when the plan says.
    if (sewn.has(style.id)) { const past = await this.prisma.productionEntry.groupBy({ by: ['entryDate'], where: { styleId: style.id, process: 'SEW', qty: { gt: 0 } }, _sum: { qty: true }, orderBy: { entryDate: 'desc' } }), total = past.reduce((a, p) => a + (p._sum.qty || 0), 0), last = past.filter((p) => dateOnly(p.entryDate)! < today).slice(0, 3); const by = last.length ? dateOnly(addWorkingDays(new Date(today), Math.ceil(Math.max(0, style.quantity - total) / (last.reduce((a, p) => a + (p._sum.qty || 0), 0) / last.length)), holidays, skip))! : ''; if (total < style.quantity && by > finish) finish = by; }
    const begun = sewn.has(style.id), length = Math.max(1, workingDays(new Date(start), new Date(finish), holidays, skip)), end = (s: string, n: number, h = holidays) => dateOnly(addWorkingDays(new Date(s), n, h, skip))!;
    type Option = { kind: 'EARLIER' | 'BEFORE' | 'OTHER' | 'OT' | 'SUNDAY'; line: string; lineKey?: string; lineId?: string; floor?: string; start: string; finish: string; late: number; /** hours a day more */ overtime?: number; sundays?: string[]; moves?: string[]; over?: string };
    const found: Option[] = [], add = (o: Omit<Option, 'late'>) => { if (o.finish < finish) found.push({ ...o, late: Math.max(0, diff(ccd, o.finish)) }); };
    const all = await planning.plansOnLine(factory, g.lineCode, style.id);
    const full = async (s: string, f: string, moved: { styleId: string; newStart: Date; newFinish: Date }[] = []) => {
      const others = await this.prisma.style.findMany({ where: { id: { in: moved.map((m) => m.styleId) } }, select: { id: true, sourceMetadata: true } });
      return planning.floorRefusal([{ styleId: style.id, plan: { ...g, startDate: s, finishDate: f }, machines: machinesOfPlan(style.sourceMetadata) }, ...others.map((o) => { const m = moved.find((x) => x.styleId === o.id)!, sm = o.sourceMetadata as any; return { styleId: o.id, plan: { ...sm.ganttPlan, startDate: m.newStart.toISOString(), finishDate: m.newFinish.toISOString() }, machines: machinesOfPlan(sm) }; })]);
    };
    if (!begun && !(g.splitPlan || []).length) {
      // Two days in hand before the ship date; if that place is too late, from tomorrow on.
      const wanted = plus(start < tomorrow ? tomorrow : start, -Math.max(0, diff(ccd, finish)) - 2), tries = [...new Set([wanted > tomorrow ? wanted : tomorrow, tomorrow])];
      for (const from of tries) {
        const lines = (await this.rate(req, style.id, from, length)).lines, own = lines.find((l) => l.key === at?.key), others = lines.filter((l) => l.key !== at?.key && !l.barred), other = others.find((l) => l.finish <= ccd) || [...others].sort((a, b) => a.finish.localeCompare(b.finish))[0];
        if (own && own.start < start) add({ kind: 'EARLIER', line: own.line, lineKey: own.key, lineId: own.lineId, start: own.start, finish: own.finish });
        if (other) add({ kind: 'OTHER', line: other.line, lineKey: other.key, lineId: other.lineId, floor: `${other.factory}|${other.floor}`, start: other.start, finish: other.finish, over: other.over });
        if (['EARLIER', 'OTHER'].every((k) => found.some((o) => o.kind === k && !o.late))) break;
      }
      // In the place of a later job of the same line that has not started; that one and those behind it move, and still ship in time.
      const line = all.filter((p) => !sewn.has(p.styleId)), ships = new Map((await this.prisma.style.findMany({ where: { id: { in: line.map((p) => p.styleId) } }, include: { purchaseOrders: true } })).map((s) => [s.id, dateOnly(firstCcd(s))] as const));
      for (const q of line.filter((p) => p.startDate.slice(0, 10) >= tomorrow && p.startDate.slice(0, 10) < start).sort((a, b) => b.startDate.localeCompare(a.startDate))) {
        const s = q.startDate.slice(0, 10), f = end(s, length); if (f > ccd) continue;
        const res = pushLaterPlans(all, s, f, holidays); if (res.blockedBy || res.moved.some((m) => m.split || sewn.has(m.styleId) || dateOnly(m.newFinish)! > (ships.get(m.styleId) || ''))) continue;
        if (await full(s, f, res.moved)) continue;
        add({ kind: 'BEFORE', line: g.lineCode, lineKey: at?.key || undefined, lineId: g.lineId, start: s, finish: f, moves: res.moved.map((m) => m.jobNo) }); break;
      }
    }
    // More hours a day, at most two of overtime. A line in two shifts has no room for it.
    const from = begun ? (start > today ? start : today) : start < tomorrow ? tomorrow : start, rest = begun ? Math.max(1, workingDays(new Date(from), new Date(finish), holidays, skip)) : length, had = num(g.overtimeHours), hours = (num(g.workingHours) || 8) + had;
    if (finish >= from && hours < 16) for (let overtime = 1; had + overtime <= 2; overtime++) { const f = end(from, Math.ceil((rest * hours) / (hours + overtime))); if (f <= ccd || had + overtime === 2) { if (begun || from === start || (!overlappingPlans(all, from, f).length && !(await full(from, f)))) add({ kind: 'OT', line: g.lineCode, start: begun ? start : from, finish: f, overtime: had + overtime }); break; } }
    // As few Sundays as the ship date needs, on the floor of the line.
    if (floor && skip) {
      const closed = offDays(holidays), sundays: string[] = []; let d = start > tomorrow ? start : tomorrow;
      for (; d <= finish && sundays.length < 6; d = plus(d, 1)) if (new Date(d).getUTCDay() === 0 && closed(d)) { sundays.push(d); const f = end(start, length, [...holidays, ...sundays.map((date) => ({ date, name: '', factor: 1 }))]); if (f <= ccd) { add({ kind: 'SUNDAY', line: g.lineCode, floor, start, finish: f, sundays }); break; } if (plus(d, 7) > f) { add({ kind: 'SUNDAY', line: g.lineCode, floor, start, finish: f, sundays }); break; } }
    }
    const good = found.filter((o) => !o.late), from3 = good.length ? good : [...found].sort((a, b) => a.late - b.late), pick = (...kinds: string[]) => kinds.map((k) => from3.find((o) => o.kind === k)).find(Boolean);
    const first = [pick('EARLIER', 'BEFORE'), pick('OTHER'), pick('OT', 'SUNDAY')].filter(Boolean) as Option[], kinds = new Set(first.map((o) => o.kind));
    return { shipDate: ccd, locked: false, now: { start, finish, late: Math.max(0, diff(ccd, finish)) }, begun, options: [...first, ...from3.filter((o) => !kinds.has(o.kind) && kinds.add(o.kind))].slice(0, 3) };
  }

  /** Cutting tables, print or embroidery machines with their jobs one after another. `styleId`, `row` and `start` try a place without saving it. */
  @Get('section-gantt')
  async sectionGantt(@Req() req: any, @Query('section') section: Section, @Query('styleId') tryId?: string, @Query('row') tryRow?: string, @Query('start') tryStart?: string) {
    this.view(req); if (!SECTIONS.includes(section)) throw new BadRequestException('Choose cutting, print or embroidery');
    const today = factoryToday(), planning = new PlanningController(this.prisma), policies: any = await planning.capacityInUse(), holidays: HolidayEntry[] = policies.holidays || [], daily = num(policies.bulk[section]?.dailyCapacity) || 1;
    const [styles, off, tables] = await Promise.all([this.prisma.style.findMany({ select: { id: true, quantity: true, printEmbType: true, printEmbDesc: true, itemDescription: true, planningItemDesc: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }), cancelledStyles(this.prisma), section === 'cutting' ? cuttingTables(this.prisma) : []]);
    const work = await openWork(this.prisma, styles.map((s) => ({ id: s.id, quantity: s.quantity, jobNo: s.order.jobNo })));
    const rows: { key: string; label: string; group: string; daily: number }[] = section === 'cutting'
      ? (() => { const nfl = tables.filter((t) => /^T\d/i.test(t.code)).map((t) => ({ key: t.code, label: t.code, group: `NFL ${t.floor || ''}`.trim() })), all = [...nfl, ...[1, 2, 3, 4].map((n) => ({ key: `NCL ${n}`, label: `Table ${n}`, group: 'NCL' }))]; return all.map((t) => ({ ...t, daily: daily / all.length })); })()
      // Print & Emb Capacity of the factory: machines and tables 20,500 pcs a day of 58,500, the rest by hand and heat press.
      : section === 'printing' ? [...['M/C-1', 'M/C-2', 'M/C-3', 'Table'].map((k) => ({ key: k, label: k, group: 'Print', daily: (daily * 20500) / 58500 / 4 })), { key: 'Manual', label: 'Manual', group: 'Print', daily: (daily * 38000) / 58500 }]
        : ['Sequin 1', 'Sequin 2', 'Sequin 3', 'Flat 1', 'Flat 2'].map((k) => ({ key: k, label: k, group: 'Embroidery', daily: daily / 5 }));
    // Working days from today on; the place of a job is counted in them.
    const days: string[] = []; for (let d = today; days.length < 420; d = plus(d, 1)) if (dateOnly(openDay(new Date(d), holidays)) === d) days.push(d);
    const at = (d: string) => { const i = days.findIndex((x) => x >= d); return i < 0 ? days.length : i; }, back = (p: number, end = false) => { let i = Math.floor(p), part = p - i; if (end && part < 1e-6 && i) { i -= 1; part = 1; } return { day: days[Math.min(i, days.length - 1)], part: Math.round(part * 100) / 100 }; };
    const [a, b] = FIELDS[section], kindOfJob = (s: (typeof styles)[number]) => { if (section === 'cutting') return ''; const parts = garmentOf(s.sourceMetadata)?.rows || readParts(String(s.printEmbDesc || ''), { PRINT: [], EMB: [] }, []); return [...new Set(parts.filter((r) => r.kind === (section === 'printing' ? 'PRINT' : 'EMB') && r.type).map((r) => r.type))].join(', '); };
    const jobs: (SectionJob & { qty: number; left: number; needStart: string; needEnd: string; ta: string | null; sew: string | null; type: string; item: string; saved: boolean; floor: string })[] = [], outside: any[] = [], undated: string[] = []; let expired = 0;
    for (const s of styles) {
      if (off.has(s.id)) continue; const sm = (s.sourceMetadata || {}) as any, p = sm.planning || {}, g = sm.ganttPlan;
      const res = loadsOf({ id: s.id, quantity: s.quantity, fabricKg: styleFacts(s).fabricKg, needs: needsOf(s), planning: p, gantt: g, work: work.get(s.id) }, [section]); if (res.undated.length) { undated.push(s.id); continue; } const item = s.planningItemDesc || s.itemDescription || '', ccd = dateOnly(firstCcd(s));
      const moved = followDates(p, g?.startDate, {}, holidays).steps.find((x) => x.key === section), sew = dateOnly(g?.startDate || p.sewingStartDate), type = kindOfJob(s);
      for (const l of res.loads) {
        const left = l.left ?? l.qty; if (!(left > 0) || (sew && diff(sew, today) > 45)) continue; // sewn long ago: the pieces were only not entered
        const needStart = moved?.start || l.start, needEnd = moved?.end || l.end, head = { id: s.id, qty: l.qty, left: Math.round(left), needStart, needEnd, ta: dateOnly(p[b]), sew, type, item };
        if (l.out) { outside.push({ ...head, vendor: l.vendor || 'Outsource', start: l.start, end: l.end }); continue; }
        const plan = tryId === s.id && tryRow ? { row: tryRow, start: tryStart || needStart } : p.sectionPlan?.[section], floor = g?.lineCode ? `${String(g.factoryCode || 'NFL').toUpperCase()}|${String(g.floorCode || '').match(/\d+/)?.[0].replace(/^0+/, '') || ''}` : '';
        const fits = section === 'cutting' ? rows.filter((r) => (floor.startsWith('NCL') ? r.group === 'NCL' : r.group !== 'NCL' && (!floor || r.group.match(/\d+/)?.[0].replace(/^0+/, '') === floor.split('|')[1]))) : section === 'printing' ? (/glitter|foil|flock|puff|high density|gel|stone|stud|heat|crack|label/i.test(type) ? rows.slice(3) : rows) : /sequin/i.test(type) ? rows.slice(0, 3) : rows;
        const ok = plan?.row && rows.some((r) => r.key === plan.row); if (!ok && ccd && ccd < today) { expired++; continue; } // needs a new ship date before it takes a table
        const use = ok ? rows.filter((r) => r.key === plan.row) : fits.length ? fits : rows, d = Object.fromEntries(use.map((r) => [r.key, left / r.daily]));
        jobs.push({ ...head, floor, saved: !!ok, rows: use.map((r) => r.key), days: d, want: at(ok ? plan.start : needStart), due: needEnd, running: left < l.qty && needStart <= today, first: section === 'printing' && use.length < rows.length });
      }
    }
    const placed = placeJobs(jobs), heads = await jobHeads(this.prisma, [...new Set([...jobs, ...outside].map((j) => j.id))]);
    return {
      section, today, holidays, rows, undated: undated.length, expired, can: canAct(actorOf(req).roles, ['PLANNING']),
      jobs: jobs.flatMap((j) => { const x = placed.get(j.id); if (!x) return []; const s = back(x.start), e = back(x.end, true); return [{ id: j.id, row: x.row, start: s.day, startPart: s.part, end: e.day, endPart: e.part, days: Math.round((x.end - x.start) * 10) / 10, qty: j.qty, left: j.left, needStart: j.needStart, needEnd: j.needEnd, ta: j.ta, sew: j.sew, type: j.type, item: j.item, saved: j.saved, running: !!j.running, late: Math.max(0, diff(j.needEnd, e.day)), tight: !!j.sew && e.day >= j.sew }]; }),
      outside, heads: Object.fromEntries(heads),
    };
  }

  @Put('section-gantt/:styleId')
  async setSection(@Req() req: any, @Param('styleId') styleId: string, @Body() b: SectionPlanDto) {
    const a = actorOf(req); requireRole(a, ['PLANNING'], 'The plan of a section'); if (!b.auto && !(b.row && b.start)) throw new BadRequestException('Choose the row and the start');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gantt'))`;
      const s = await tx.style.findUnique({ where: { id: styleId }, select: { sourceMetadata: true } }); if (!s) throw new BadRequestException('Job not found');
      const sm = (s.sourceMetadata || {}) as any, was = sm.planning?.sectionPlan || {}, plan = { ...was, [b.section]: b.auto ? undefined : { row: b.row, start: b.start, by: a.name, at: new Date().toISOString() } };
      await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toJson({ ...sm, planning: { ...sm.planning, sectionPlan: plan } }) as Prisma.InputJsonValue } });
      await audit(tx, a, 'SECTION_PLAN_SAVED', 'STYLE', styleId, { [b.section]: was[b.section] || null }, { [b.section]: plan[b.section] || null });
      return { ok: true };
    });
  }

  /** What is planned on a floor from today on, as it is handed out. */
  private async floorPlan() {
    const [rows, places, off] = await Promise.all([this.plans(), sewingPlaces(this.prisma), cancelledStyles(this.prisma)]), today = factoryToday(), out = new Map<string, Record<string, string>>();
    for (const r of rows) { const at = places.find(r.factory || 'NFL', r.line || ''); if (!at?.floor || off.has(r.id) || r.finish < today) continue; const k = `${String(r.factory || 'NFL').toUpperCase()}|${at.floor}`; out.set(k, { ...out.get(k), [r.id]: [r.line, r.start, r.finish, r.qty].join('|') }); }
    return out;
  }
  /** The last revision of every floor and how many jobs changed since. */
  @Get('line-plan/revisions')
  async revisions(@Req() req: any) {
    this.view(req); const now = await this.floorPlan(), today = factoryToday(), logs = await this.prisma.auditLog.findMany({ where: { entityType: 'LINE_PLAN', action: 'LINE_PLAN_SUBMITTED' }, orderBy: { createdAt: 'desc' }, take: 200, include: { user: { select: { name: true } } } });
    const last = new Map<string, any>(); for (const l of logs) if (l.entityId && !last.has(l.entityId)) last.set(l.entityId, l);
    return { holidays: await this.holidays(), limits: await new PlanningController(this.prisma).floorLimits(), can: canAct(actorOf(req).roles, ['PLANNING']), floors: [...new Set([...now.keys(), ...last.keys()])].sort().map((floor) => {
      const l = last.get(floor), plan = now.get(floor) || {}, was: Record<string, string> = l?.after?.plan || {}, changed = l ? [...new Set([...Object.keys(plan), ...Object.keys(was)])].filter((id) => plan[id] !== was[id] && !(plan[id] === undefined && was[id].split('|')[2] < today)) : [];
      return { floor, jobs: Object.keys(plan).length, revision: l ? Number(l.after.revision) : null, at: l?.createdAt || null, by: l?.user?.name || null, changed };
    }) };
  }
  @Post('line-plan/revisions')
  async submit(@Req() req: any, @Body() b: RevisionDto) {
    const a = actorOf(req); requireRole(a, ['PLANNING'], 'Submitting the line plan');
    const plan = (await this.floorPlan()).get(b.floor); if (!plan) throw new BadRequestException('No plan on this floor');
    const before = await this.prisma.auditLog.findFirst({ where: { entityType: 'LINE_PLAN', entityId: b.floor, action: 'LINE_PLAN_SUBMITTED' }, orderBy: { createdAt: 'desc' } }), revision = before ? Number((before.after as any).revision) + 1 : 0;
    await audit(this.prisma as any, a, 'LINE_PLAN_SUBMITTED', 'LINE_PLAN', b.floor, null, { revision, plan, note: b.note || '' });
    return { revision };
  }
}
