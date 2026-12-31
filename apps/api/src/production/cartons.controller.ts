import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { CartonMove, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { applyShipPlans, readShipPlan, scheduleOf, SHIP_PLAN } from '../factory-files/ship-plan';
import { Actor, actorOf, audit, requireRole, toJson } from '../merch/merch.common';
import { canAct } from '../merch/merch.rules';
import { doneShare } from '../planning-records/actuals.rules';
import { cancelledStyles } from '../planning-records/ship-plan';
import { PrismaService } from '../prisma.service';
import { listValues } from '../settings/lists';
import { goodsState, missing, MOST_CARTONS, MOVE_KINDS, MoveKind, placesOf, replay, share, windows } from './cartons.rules';
import { jobHeads } from './job.heads';
import { allocate, MADE_UP, poKey } from './packing.rules';
import { group, sewingPlaces } from './places';
import { isDay } from './production.rules';
import { auditStates, stateFor } from './quality.rules';
import { track } from '../history/undo';

class MoveDto {
  @IsDateString() date!: string;
  @IsIn(MOVE_KINDS as unknown as string[]) kind!: MoveKind;
  @IsString() purchaseOrderId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(MOST_CARTONS) fromNo!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(MOST_CARTONS) toNo!: number;
  /** IN only: pieces of a full carton, and of all cartons of the row */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000) perCarton?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty?: number;
  @IsOptional() @IsString() @MaxLength(40) block?: string;
  @IsOptional() @IsString() @MaxLength(60) challanNo?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}
class MovesDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => MoveDto) moves!: MoveDto[]; }
class ReasonDto { @IsString() @MaxLength(300) reason!: string; }

const ROLES = ['FINISHING', 'SHIPMENT'], LIVE = { voidedAt: null }, IN_ORDER = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const ymd = (d: Date) => d.toISOString().slice(0, 10), day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`), factoryToday = () => ymd(new Date(Date.now() + 6 * 3600_000));
const total = (l: Iterable<number>) => { let n = 0; for (const v of l) n += v; return n; };

type Made = { process: string; color: string; _sum: { qty: number | null; rejectQty: number | null } };
type Named = { styleId: string; poNo: string | null; _sum: { qty: number | null } };
/** Pieces packed under the number of each order. */
const byNo = (l: Named[] = []) => { const m = new Map(l.map((p) => [poKey(p.poNo), p._sum.qty || 0])); return (no: string) => m.get(poKey(no)) || 0; };
type Later = { made: Made[]; packs: Named[]; ships: { entryDate: Date; poNo: string | null; styleId: string; _sum: { qty: number | null } }[]; audits: ReturnType<typeof auditStates> };
const pickShip = ({ shipped, doneOn }: { shipped: number; doneOn: string | null }) => ({ shipped, doneOn });
/** The shipments without the later ones. */
const minus = <T extends { date: string; qty: number; po: string | null }>(l: T[], later: T[]) => l.map((x) => ({ ...x, qty: x.qty - total(later.filter((y) => y.date === x.date && y.po === x.po).map((y) => y.qty)) })).filter((x) => x.qty > 0);

export type MoveInput = MoveDto & { /** set by a packing entry that brings its own cartons: the pieces are checked there, and the same time ties the two together */ at?: Date };
const lock = async (tx: Prisma.TransactionClient, styleIds: string[]) => { for (const id of styleIds) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`; };
const blocksOf = async (db: PrismaService | Prisma.TransactionClient) => listValues('CARTON_BLOCK', await db.referenceValue.findMany({ where: { category: 'CARTON_BLOCK' }, select: { value: true, active: true } }));
/** Checks and saves carton rows inside a transaction: all of them, or an error. */
export async function saveMoves(tx: Prisma.TransactionClient, a: Actor, moves: MoveInput[]) {
  const today = factoryToday();
  const ids = [...new Set(moves.map((m) => m.purchaseOrderId))], orders = new Map((await tx.purchaseOrder.findMany({ where: { id: { in: ids } }, select: { id: true, poNumber: true, totalQty: true, sourceMetadata: true, styleId: true, style: { select: { order: { select: { jobNo: true } } } } } })).map((p) => [p.id, p])), styleIds = [...new Set([...orders.values()].map((p) => p.styleId))].sort();
  await lock(tx, styleIds);
  const [had, packs, audits, blocks] = await Promise.all([
    tx.cartonMove.findMany({ where: { styleId: { in: styleIds }, ...LIVE }, orderBy: IN_ORDER }), tx.productionEntry.groupBy({ by: ['styleId', 'color'], where: { styleId: { in: styleIds }, process: 'PACK' }, _sum: { qty: true } }),
    tx.qualityCheck.findMany({ where: { styleId: { in: styleIds }, checkType: 'AUDIT', voidedAt: null } }), blocksOf(tx),
  ]), states = auditStates(audits), errors: string[] = [], rows: Prisma.CartonMoveCreateManyInput[] = [], byPo = new Map<string, Pick<CartonMove, 'kind' | 'fromNo' | 'toNo' | 'perCarton' | 'qty' | 'block'>[]>(group(had, (m) => m.purchaseOrderId));
  const inJob = new Map([...group(had.filter((m) => m.kind === 'IN'), (m) => m.styleId)].map(([k, l]) => [k, total(l.map((m) => m.qty))])), at = Math.max(Date.now(), ...had.map((m) => +m.createdAt + 1));
  moves.forEach((m, i) => {
    const po = orders.get(m.purchaseOrderId), fail = (t: string) => { errors.push(`${po ? `Job ${po.style.order.jobNo} ${MADE_UP.test(po.poNumber) ? '' : `PO ${po.poNumber}`}`.trim() : `Row ${i + 1}`}: ${t}`); };
    if (!po) return fail('PO not found');
    if (m.date.slice(0, 10) > today) return fail('Date cannot be in the future');
    const typed = m.block?.trim().toLowerCase(), block = m.kind === 'OUT' ? null : blocks.find((b) => b.toLowerCase() === typed) || null;
    if (m.kind !== 'OUT' && typed && !block) return fail(`Block ${m.block} is not in the list`);
    if (m.kind === 'OUT' && !m.challanNo?.trim()) return fail('Challan no. is required');
    const colors = packs.filter((p) => p.styleId === po.styleId && (p._sum.qty || 0) > 0);
    if (m.kind === 'OUT' && colors.some((c) => stateFor(states, po.styleId, c.color) === 'FAILED')) return fail('The final audit failed. It loads after a passed re-audit or a written release by Quality');
    const before = byPo.get(po.id) || [], step = { kind: m.kind, fromNo: m.fromNo, toNo: m.toNo, perCarton: m.kind === 'IN' ? m.perCarton || 0 : 0, qty: m.kind === 'IN' ? m.qty ?? (m.toNo - m.fromNo + 1) * (m.perCarton || 0) : 0, block };
    if (m.kind !== 'IN') { const { store } = replay(before); for (let n = m.fromNo; n <= m.toNo; n++) step.qty += store.get(n)?.pcs || 0; }
    const { problem } = replay([...before, step]); if (problem) return fail(problem);
    if (m.kind === 'IN') {
      const plan = scheduleOf(po.sourceMetadata), own = total(before.map((x) => (x.kind === 'IN' ? x.qty : 0))) + step.qty, packed = Math.max(total(colors.map((c) => c._sum.qty || 0)), /* the schedule says that this order is packed */ (plan?.ready === 'SHIP' || plan?.ready === 'INSPECTION') && own <= po.totalQty ? Infinity : 0), put = (inJob.get(po.styleId) || 0) + step.qty;
      if (!m.at && put > packed) return fail(`Only ${Math.max(0, packed - put + step.qty).toLocaleString('en-US')} packed pcs are left to put away`);
      inJob.set(po.styleId, put);
    }
    byPo.set(po.id, [...before, step]);
    rows.push({ ...step, entryDate: day(m.date), styleId: po.styleId, purchaseOrderId: po.id, challanNo: m.kind === 'OUT' ? m.challanNo!.trim() : null, remarks: m.remarks?.trim() || null, createdById: a.id, createdByName: a.name, createdAt: m.at || new Date(at + i) });
  });
  if (errors.length) throw new BadRequestException(errors.slice(0, 5).join(' · ') + (errors.length > 5 ? ` · and ${errors.length - 5} more` : ''));
  await tx.cartonMove.createMany({ data: rows });
  return { saved: rows.length, cartons: total(rows.map((r) => r.toNo - r.fromNo + 1)), pcs: total(rows.map((r) => r.qty)) };
}

/** Finished Goods Warehouse: the packed cartons of every purchase order, block by block, and how far the order is. */
@Controller('production/cartons')
@UseGuards(JwtAuthGuard)
export class CartonsController {
  constructor(private prisma: PrismaService) {}

  /** The jobs that ship this month, this week or the next, and every job with cartons in the warehouse; always with all purchase orders of the job. */
  @Get()
  async goods(@Req() req: any) {
    const today = factoryToday(), { week, month } = windows(today), from = [week[0], month[0]].sort()[0], to = [week[1], month[1]].sort()[1], due = { gte: day(from), lt: new Date(+day(to) + 86400_000) };
    const [all, off, blocks, sheets] = await Promise.all([
      this.prisma.style.findMany({
        where: { purchaseOrders: { some: { OR: [{ ccd: due }, { ccd: null, shipmentDate: due }, { cartonMoves: { some: LIVE } }, /* late ones of the shipment schedule */ { ccd: { lt: day(from) }, sourceMetadata: { path: ['schedule', 'floor'], string_starts_with: 'Sewing' } }] } } },
        select: { id: true, itemDescription: true, quantity: true, purchaseOrders: { select: { id: true, poNumber: true, totalQty: true, ccd: true, shipmentDate: true, destination: true, sourceMetadata: true, cartonMoves: { where: LIVE, orderBy: IN_ORDER } } } },
      }), cancelledStyles(this.prisma), blocksOf(this.prisma), this.prisma.factoryFile.findMany({ where: { kind: SHIP_PLAN }, select: { part: true, reportDate: true, uploadedAt: true, rows: true }, orderBy: { part: 'asc' } }),
    ]);
    const styles = all.filter((s) => !off.has(s.id) || s.purchaseOrders.some((p) => p.cartonMoves.length)), ids = styles.map((s) => s.id);
    const [heads, moves, ships, audits, lines, plans, place, packs] = await Promise.all([
      jobHeads(this.prisma, ids),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: { styleId: { in: ids }, process: { in: ['SEW', 'FINISH', 'PACK'] } }, _sum: { qty: true, rejectQty: true } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'poNo'], where: { styleId: { in: ids }, process: 'SHIP' }, _sum: { qty: true } }),
      this.prisma.qualityCheck.findMany({ where: { styleId: { in: ids }, checkType: 'AUDIT', voidedAt: null } }),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'lineId'], where: { styleId: { in: ids }, process: 'SEW', lineId: { not: null } }, _sum: { qty: true } }),
      this.prisma.style.findMany({ where: { id: { in: ids } }, select: { id: true, sourceMetadata: true } }), sewingPlaces(this.prisma),
      this.prisma.productionEntry.groupBy({ by: ['styleId', 'poNo'], where: { styleId: { in: ids }, process: 'PACK', poNo: { not: null } }, _sum: { qty: true } }),
    ]), sewnOn = group(lines.filter((l) => place.byId.has(l.lineId!)), (l) => l.styleId), ofPo = group(packs, (p) => p.styleId), planOf = new Map(plans.map((s) => [s.id, (s.sourceMetadata as any)?.ganttPlan || {}])), made = group(moves, (m) => m.styleId), sent = group(ships, (s) => s.styleId), states = auditStates(audits), done = doneShare();
    const since = await this.since(all.map((s) => [s.id, s.purchaseOrders.map((p) => scheduleOf(p.sourceMetadata)?.at || '').sort().pop() || ''])), dates = new Map(sheets.map((f) => [f.part, f.reportDate]));
    const pos = styles.flatMap((s) => {
      // The floor that has sewn most of the job, before that the floor of its line plan.
      const g = planOf.get(s.id)!, line = [...(sewnOn.get(s.id) || [])].sort((a, b) => (b._sum.qty || 0) - (a._sum.qty || 0))[0], at = line ? place.byId.get(line.lineId!)! : place.find(g.factoryCode, g.lineCode), floor: string | null = at?.floor || g.floorName || g.floorCode || null, sewnIn = line ? place.byId.get(line.lineId!)!.factory : null;
      const add = (l: Made[], process: string, k: 'qty' | 'rejectQty' = 'qty') => total(l.map((m) => (m.process === process ? m._sum[k] || 0 : 0))), goodOf = (l: Made[]) => ({ sew: Math.max(0, add(l, 'SEW') - add(l, 'FINISH', 'rejectQty') - add(l, 'PACK', 'rejectQty')), pack: add(l, 'PACK') });
      const orders = s.purchaseOrders.map((p) => ({ id: p.id, key: p.poNumber, no: MADE_UP.test(p.poNumber) || p.poNumber.startsWith('REF-') ? '' : p.poNumber, qty: p.totalQty, ccd: p.ccd || p.shipmentDate ? ymd((p.ccd || p.shipmentDate)!) : null, destination: p.destination, moves: p.cartonMoves, plan: scheduleOf(p.sourceMetadata) })).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.no.localeCompare(b.no));
      const goods = new Map(orders.map((p) => {
        const r = replay(p.moves), gone = total([...r.out.values()]), store = total([...r.store.values()].map((c) => c.pcs));
        return [p.id, { r, gone, store, numbers: [...r.store.keys(), ...r.out.keys()], put: gone + store }] as const;
      })), listed = orders.filter((p) => p.plan), rest = orders.filter((p) => !p.plan), own = made.get(s.id) || [], later = since.get(s.id), shipsOf = (l: typeof ships) => l.map((x) => ({ date: ymd(x.entryDate), qty: x._sum.qty || 0, po: x.poNo }));
      // Good pieces after ironing and quality check, so that sewing output less packing is what waits for packing.
      const all = goodOf(own), fresh = goodOf(later?.made || []), shipsAll = shipsOf(sent.get(s.id) || []), newShips = shipsOf(later?.ships || []), n = new Map<string, { sewn: number; packed: number; shipped: number; doneOn: string | null }>();
      const packedAs = byNo(ofPo.get(s.id)), freshAs = byNo(later?.packs), freshRest = total(rest.map((p) => freshAs(p.key)));
      if (rest.length) {
        // What the job has beyond its shipment schedule keeps to its own pieces.
        const most = listed.length ? total(rest.map((p) => p.qty)) : Infinity, out = allocate(rest, listed.length ? minus(shipsAll, newShips) : shipsAll).pos, pack = Math.min(most, all.pack - fresh.pack + freshRest), packed = share(pack, rest.map((p) => ({ id: p.id, qty: p.qty, base: Math.max(goods.get(p.id)!.put, out.get(p.id)!.shipped, packedAs(p.key)) }))), sewn = share(Math.min(most, Math.max(all.sew - fresh.sew, pack)), rest.map((p) => ({ id: p.id, qty: p.qty, base: packed.get(p.id)! })));
        for (const p of rest) n.set(p.id, { sewn: sewn.get(p.id)!, packed: packed.get(p.id)!, ...pickShip(out.get(p.id)!) });
      }
      if (listed.length) {
        // The sheet says how far these orders are; what is entered after it comes on top.
        const out = allocate(listed.map((p) => ({ ...p, qty: Math.max(0, p.qty - p.plan!.shipped) })), newShips).pos, shipped = new Map(listed.map((p) => [p.id, p.plan!.shipped + out.get(p.id)!.shipped]));
        const had = new Map(listed.map((p) => [p.id, Math.max(goods.get(p.id)!.store + Math.max(goods.get(p.id)!.gone, shipped.get(p.id)!), p.plan!.ready === 'SHIP' || p.plan!.ready === 'INSPECTION' ? p.qty : 0)])), /* an order packed by its number after the sheet: those pieces, not once more its cartons */ base = new Map(listed.map((p) => { const n = freshAs(p.key), h = had.get(p.id)!; return [p.id, n && h < p.qty ? Math.max(p.plan!.shipped + n, shipped.get(p.id)!) : h]; })), room = (b: Map<string, number>) => total(listed.map((p) => Math.max(p.qty, b.get(p.id)!)));
        const packed = share(Math.min(room(base), total(base.values()) + Math.max(0, fresh.pack - freshRest - total(listed.map((p) => freshAs(p.key))))), listed.map((p) => ({ id: p.id, qty: p.qty, base: base.get(p.id)! }))), known = new Map(listed.map((p) => [p.id, Math.max(packed.get(p.id)!, p.plan!.sewn || 0)])), silent = listed.every((p) => p.plan!.sewn === null);
        const more = silent ? Math.max(0, all.sew - total(rest.map((p) => p.qty)) - total(known.values())) : fresh.sew, sewn = share(Math.min(room(known), total(known.values()) + more), listed.map((p) => ({ id: p.id, qty: p.qty, base: known.get(p.id)! })));
        for (const p of listed) n.set(p.id, { sewn: sewn.get(p.id)!, packed: packed.get(p.id)!, shipped: shipped.get(p.id)!, doneOn: out.get(p.id)!.doneOn || (p.plan!.shipped >= p.qty * done ? p.plan!.date : null) });
      }
      const audit = (l: typeof states, colors: string[]) => { const x = colors.map((c) => stateFor(l, s.id, c)); return x.includes('FAILED') ? 'FAILED' as const : x.length && !x.includes('NONE') ? 'PASS' as const : 'NONE' as const; }, colors = own.filter((m) => m.process === 'PACK' && (m._sum.qty || 0) > 0).map((m) => m.color || ''), checked = audit(states, colors), rechecked = listed.length ? audit(later?.audits || new Map(), colors.length ? colors : ['']) : 'NONE';
      const factory = sewnIn || heads.get(s.id)!.factory || 'NFL', covered = (f: string | null) => (factory === 'NFL' && f ? dates.get(`Sewing ${f.match(/\d+/)?.[0].replace(/^0+/, '')}`) : undefined), sheetDay = covered(floor) || listed[0]?.plan!.date;
      return orders.map(({ moves: rows, plan, key: _key, ...p }) => {
        const g = goods.get(p.id)!, x = n.get(p.id)!;
        // The schedule holds everything that still has to leave. An order whose day has passed and that is not in it has left.
        if (!plan && sheetDay && !x.doneOn && !g.store && p.ccd && p.ccd <= sheetDay) Object.assign(x, { shipped: p.qty, packed: Math.max(p.qty, x.packed), sewn: Math.max(p.qty, x.sewn), doneOn: p.ccd });
        const here = Math.max(0, x.packed - Math.max(x.shipped, g.gone));
        // Shipment has everything of this order: its cartons are out, nobody enters that a second time here.
        const cleared = !!x.doneOn || (x.shipped > 0 && !here), places = cleared ? [] : placesOf(g.r.store), last = [...rows].reverse().find((m) => m.kind === 'IN'), state = plan ? (rechecked === 'NONE' && plan.ready === 'SHIP' ? 'PASS' as const : rechecked) : checked;
        return {
          ...p, ...heads.get(s.id)!, ccd: p.ccd, styleId: s.id, item: s.itemDescription, floor: plan?.floor || floor, ...((plan || sewnIn) && { factory: plan ? 'NFL' : sewnIn }), ...x, state: goodsState({ qty: p.qty, ...x, shipped: !!x.doneOn, audit: state }, done), listed: plan ? true : sheetDay ? false : null,
          places, cartons: total(places.map((l) => l.cartons)), pcs: total(places.map((l) => l.pcs)), toPut: cleared ? 0 : Math.max(0, here - g.store), takeOut: cleared ? 0 : Math.max(0, g.store - here), nextNo: Math.max(0, ...g.numbers) + 1, missing: missing(g.numbers), perCarton: last?.perCarton || null, updated: rows.length ? ymd(rows[rows.length - 1].createdAt) : null,
        };
      });
    });
    return { today, week, month, blocks, schedules: sheets.map((f) => ({ floor: f.part, date: f.reportDate })), canEdit: canAct(actorOf(req).roles, ROLES), pos };
  }

  /** What was entered after the shipment schedule of a job was read: [style, when]. */
  private async since(read: string[][]) {
    const found = new Map<string, Later>();
    for (const [at, l] of group(read.filter(([, at]) => at), ([, at]) => at)) {
      const ids = l.map(([id]) => id), createdAt = { gt: new Date(at) }, styleId = { in: ids };
      const [made, ships, audits, packs] = await Promise.all([
        this.prisma.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: { styleId, createdAt, process: { in: ['SEW', 'FINISH', 'PACK'] } }, _sum: { qty: true, rejectQty: true } }),
        this.prisma.productionEntry.groupBy({ by: ['styleId', 'entryDate', 'poNo'], where: { styleId, createdAt, process: 'SHIP' }, _sum: { qty: true } }), this.prisma.qualityCheck.findMany({ where: { styleId, createdAt, checkType: 'AUDIT', voidedAt: null } }),
        this.prisma.productionEntry.groupBy({ by: ['styleId', 'poNo'], where: { styleId, createdAt, process: 'PACK', poNo: { not: null } }, _sum: { qty: true } }),
      ]), k = group(packs, (x) => x.styleId), m = group(made, (x) => x.styleId), s = group(ships, (x) => x.styleId), q = auditStates(audits);
      for (const id of ids) found.set(id, { made: m.get(id) || [], packs: k.get(id) || [], ships: s.get(id) || [], audits: q });
    }
    return found;
  }

  /** The weekly shipment schedule of a sewing floor, as Excel. A newer one takes the place of the last. */
  @Post('schedule')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 40 * 1024 * 1024 } }))
  async schedule(@UploadedFile() file: any, @Req() req: any) {
    const a = actorOf(req); requireRole(a, [...ROLES, 'PLANNING'], 'Shipment schedule'); if (!file?.buffer) throw new BadRequestException('Choose the Excel file');
    const name = String(file.originalname || 'schedule').slice(0, 200); let plan: ReturnType<typeof readShipPlan>; try { plan = readShipPlan(file.buffer); } catch { throw new BadRequestException('This file cannot be opened as Excel'); }
    if (!plan) throw new BadRequestException('This is not a shipment schedule: no floor, date or PO list found');
    const had = await this.prisma.factoryFile.findUnique({ where: { kind_part: { kind: SHIP_PLAN, part: plan.floor } }, select: { reportDate: true } }); if (had && had.reportDate > plan.date) throw new BadRequestException(`${plan.floor}: a newer schedule, of ${had.reportDate.split('-').reverse().join('.')}, is here`);
    const { floor, date, rows } = plan, data = { reportDate: date, fileName: name, rows: rows.length, data: toJson(rows), uploadedAt: new Date(), uploadedByName: a.name || null };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('factory-files'))`; await track(tx, a, 'CARTON_PLAN', name); await tx.factoryFile.upsert({ where: { kind_part: { kind: SHIP_PLAN, part: floor } }, update: data, create: { kind: SHIP_PLAN, part: floor, ...data } });
      const result = (await applyShipPlans(tx)).get(floor)!; await tx.auditLog.create({ data: { userId: a.id, action: 'SHIPMENT_SCHEDULE', entityType: 'FACTORY_FILES', entityId: floor, after: toJson({ date, file: name, ...result }) } }); return { floor, date, ...result };
    }, { timeout: 300_000, maxWait: 20_000 });
  }

  /** What was put away, moved and loaded in a period. */
  @Get('moves')
  async moves(@Query('from') from?: string, @Query('to') to?: string) {
    const rows = await this.prisma.cartonMove.findMany({
      where: { entryDate: { ...(isDay(from) ? { gte: day(from) } : {}), ...(isDay(to) ? { lte: day(to) } : {}) } }, orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }], take: 2000,
      include: { purchaseOrder: { select: { poNumber: true } }, style: { select: { styleNo: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } } } } },
    });
    return rows.map(({ style, purchaseOrder, entryDate, ...r }) => ({ ...r, date: ymd(entryDate), po: MADE_UP.test(purchaseOrder.poNumber) ? '' : purchaseOrder.poNumber, jobNo: style.order.jobNo, buyer: style.order.buyer.name, styleNo: style.styleNo }));
  }

  /** All rows are saved together, or none. */
  @Post()
  async save(@Body() dto: MovesDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ROLES, 'Warehouse entry');
    return this.prisma.$transaction((tx) => saveMoves(tx, a, dto.moves), { timeout: 30_000 });
  }

  /** Takes a wrong row back. The row stays in the history with the reason. */
  @Post(':id/void')
  async cancel(@Param('id') id: string, @Body() dto: ReasonDto, @Req() req: any) {
    const a = actorOf(req); requireRole(a, ROLES, 'Warehouse correction'); if (!dto.reason.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.cartonMove.findUnique({ where: { id } }); if (!found) throw new NotFoundException('Entry not found');
      await lock(tx, [found.styleId]);
      const rows = await tx.cartonMove.findMany({ where: { purchaseOrderId: found.purchaseOrderId, ...LIVE }, orderBy: IN_ORDER }); if (!rows.some((r) => r.id === id)) throw new BadRequestException('This entry is already cancelled');
      const { problem } = replay(rows.filter((r) => r.id !== id)); if (problem) throw new BadRequestException(`These cartons have a later entry. Cancel that one first. ${problem}`);
      const saved = await tx.cartonMove.update({ where: { id }, data: { voidedAt: new Date(), voidReason: dto.reason.trim(), voidedByName: a.name } });
      await audit(tx, a, 'CANCEL', 'CartonMove', id, found, saved); return { id };
    });
  }
}
