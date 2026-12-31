import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth';
import { fabricLoss, greigeKg, LossInput } from '../fabric-loss';
import { jobKey } from '../management/management.rules';
import { Actor, actorOf, audit, ownJobs, ownsJob, requireRole, seesAllJobs, toJson, Tx } from '../merch/merch.common';
import { canAct, MERCH_EDIT_ROLES } from '../merch/merch.rules';
import { garmentOf } from '../planning-records/parts.rules';
import { PrismaService } from '../prisma.service';
import { Kind, KIND, KINDS, Line, missing, orderQty, Sheet, SheetJob, TERMS, totals } from './sheet';

/** Print, embroidery and trims are ordered by merchandising, fabric and yarn by their own sections. */
export const MAKERS: Record<Kind, string[]> = {
  TRIMS: MERCH_EDIT_ROLES, PRINTING: [...MERCH_EDIT_ROLES, 'PRINTING'], EMBROIDERY: [...MERCH_EDIT_ROLES, 'EMBROIDERY'],
  DYEING: ['DYEING_PLANNER', 'DYEING'], KNITTING: ['KNIT_PLANNER', 'KNIT_INCHARGE', 'KNITTING'], YARN_DYEING: ['YARN_DYEING', 'YARN_MANAGEMENT', 'KNIT_PLANNER', 'KNIT_INCHARGE'],
};
/** `linked`: the trims list lines that this sheet marked as ordered. */
type Stored = Sheet & { linked?: string[] };
type Candidate = Line & { pick: boolean; /** another sheet that has it already */ on: string };
type Db = PrismaService | Tx;

const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max), n = (v: unknown) => Number(v) || 0, ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10); // Dhaka
const kindOf = (v: unknown): Kind => { if (!KINDS.includes(v as Kind)) throw new BadRequestException('Choose the kind of work order'); return v as Kind; };
const isoDay = (v: unknown, name: string) => { const s = text(v, 10); if (s && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))) throw new BadRequestException(`${name} is not a valid date`); return s; };
const amount = (v: unknown, name: string, max = 1e9) => { const x = v === '' || v == null ? 0 : Number(v); if (!Number.isFinite(x) || x < 0 || x > max) throw new BadRequestException(`${name} is not a valid number`); return x; };
const EMPTY: Line = { styleId: '', job: '', item: '', colour: '', size: '', unit: '', count: '', width: '', part: '', qty: 0, extra: 0, finish: 0, rolls: 0, price: 0, remarks: '' };
const sheetOf = (row: { data: Prisma.JsonValue }) => row.data as unknown as Stored;

/** What was typed, as it is stored. The jobs on the paper are always read from the orders. */
export function cleanSheet(kind: Kind, b: Record<string, any>, jobs: SheetJob[]): Sheet {
  const known = new Map(jobs.map((j) => [j.styleId, j]));
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 400).map((l: any, i: number): Line => {
    const at = `line ${i + 1}`, j = known.get(String(l?.styleId || '')); if (!j) throw new BadRequestException(`Choose the job of ${at}`);
    return {
      styleId: j.styleId, job: j.job, item: text(l.item, 300), colour: text(l.colour, 120), size: text(l.size, 80), unit: text(l.unit, 20), count: text(l.count, 120), width: text(l.width, 80), part: text(l.part, 60),
      qty: amount(l.qty, `Quantity of ${at}`), extra: amount(l.extra, `Extra % of ${at}`, 100), finish: amount(l.finish, `Finish kg of ${at}`), rolls: amount(l.rolls, `Rolls of ${at}`), price: amount(l.price, `Price of ${at}`), remarks: text(l.remarks, 200),
      ...(kind === 'TRIMS' && l.checklistLineId ? { checklistLineId: text(l.checklistLineId, 60) } : {}),
    };
  });
  return {
    issueDate: isoDay(b.issueDate, 'Issue date') || today(), closeDate: isoDay(b.closeDate, 'Delivery date'), supplier: text(b.supplier, 120), address: text(b.address, 400), contact: text(b.contact, 200), payment: text(b.payment, 60), delivery: text(b.delivery, 200),
    currency: b.currency === 'USD' ? 'USD' : 'BDT', per: b.per === 'dz' ? 'dz' : 'pcs', item: text(b.item, 200), notes: text(b.notes, 1500), terms: (Array.isArray(b.terms) ? b.terms : TERMS[kind]).map((t: unknown) => text(t, 500)).filter(Boolean).slice(0, 30), jobs, lines,
  };
}

async function jobsOf(db: Db, ids: string[]): Promise<SheetJob[]> {
  const styles = await db.style.findMany({ where: { id: { in: ids } }, include: { order: { include: { buyer: true } }, purchaseOrders: true } });
  const people = new Map((await db.user.findMany({ where: { id: { in: styles.flatMap((s) => (s.order.merchandiserId ? [s.order.merchandiserId] : [])) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const by = new Map(styles.map((s) => [s.id, s]));
  return ids.flatMap((id) => {
    const s = by.get(id); if (!s) return [];
    // Jobs from the factory's reports carry a stand-in instead of the buyer's PO number.
    const pos = s.purchaseOrders.map((p) => ({ po: /^IMPORT-/i.test(p.poNumber) ? '' : p.poNumber, qty: p.totalQty, ship: ymd(p.shipmentDate || p.ccd) })).sort((a, b) => a.ship.localeCompare(b.ship) || a.po.localeCompare(b.po));
    return [{ styleId: s.id, job: s.order.jobNo, buyer: s.order.buyer.name, style: s.styleNo, name: s.itemDescription || '', collection: s.collection || '', qty: s.quantity, merchandiser: people.get(s.order.merchandiserId || '') || '', pos }];
  });
}

/** Greige for a finished quantity, by the factory's loss matrix. 0 = nothing tells what fabric it is, so a person types it. */
function greigeFor(finishKg: number, x: LossInput) { const l = fabricLoss(x); return l.known ? greigeKg(finishKg, l.pct) : 0; }
type DyeRow = { data: Prisma.JsonValue; colour: string | null };
const finishedOf = (d: any) => n(d.rb) + n(d.rl) + n(d.rs) || n(d.rt), colourOf = (c: string | null) => String(c || '').trim().toUpperCase();
/** Lines of the dyeing program as they go to a dyeing factory: body, rib and single jersey apart. `job` = all lines of the job, because the loss depends on the quantity of the whole colour. */
function dyeLines(rows: DyeRow[], j: SheetJob, job: DyeRow[] = rows): Line[] {
  return rows.flatMap((r) => {
    const d = r.data as any; if (d.it) return [];
    const base = { ...EMPTY, styleId: j.styleId, job: j.job, item: [d.f, d.gsm && `${d.gsm} GSM`].filter(Boolean).join(' - ').slice(0, 300), colour: r.colour || '', width: text(d.dia, 80), unit: 'kg' };
    const parts: [string, unknown, unknown][] = [['Body', d.rb, d.gb], ['Rib', d.rl, d.gl], ['S/Jersey', d.rs, d.gs]], split = parts.some(([, need]) => n(need) > 0);
    const colourKg = job.filter((x) => !(x.data as any).it && colourOf(x.colour) === colourOf(r.colour)).reduce((a, x) => a + finishedOf(x.data), 0), finishing = [text(d.ap, 200), d.peach ? 'Peach' : '', d.brush ? 'Brush' : ''].filter(Boolean);
    // Greige that is in the store is what goes out; before that the need by the loss matrix.
    return (split ? parts : ([['', d.rt, n(d.gb) + n(d.gl) + n(d.gs)]] as typeof parts)).flatMap(([part, need, grey]) => (n(need) > 0 ? [{ ...base, part, finish: Math.round(n(need) * 100) / 100, qty: n(grey) > 0 ? Math.round(n(grey) * 100) / 100 : greigeFor(n(need), { fabric: text(d.f, 300), part, colour: r.colour, finishing, colourKg }) }] : []));
  });
}

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class WorkOrdersController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Req() req: any) {
    const a = actorOf(req), roles = a.roles, rows = await this.prisma.workOrderSheet.findMany({ orderBy: { createdAt: 'desc' } });
    const own = seesAllJobs(a) ? null : new Set((await this.prisma.style.findMany({ where: { order: ownJobs(a) }, select: { id: true } })).map((s) => s.id));
    const suppliers: Partial<Record<Kind, Pick<Sheet, 'supplier' | 'address' | 'contact' | 'payment' | 'delivery' | 'currency' | 'per'>[]>> = {};
    for (const r of rows) {
      const { supplier, address, contact, payment, delivery, currency, per } = sheetOf(r), l = (suppliers[r.kind as Kind] ??= []);
      if (supplier && r.status !== 'CANCELLED' && !l.some((x) => x.supplier.toUpperCase() === supplier.toUpperCase())) l.push({ supplier, address, contact, payment, delivery, currency, per });
    }
    return {
      makes: KINDS.filter((k) => canAct(roles, MAKERS[k])), suppliers,
      rows: rows.filter((r) => !own || r.createdById === a.id || r.styleIds.some((id) => own.has(id))).map((r) => {
        const s = sheetOf(r), kind = r.kind as Kind, t = totals(kind, s), uniq = (f: (j: SheetJob) => string) => [...new Set(s.jobs.map(f).filter(Boolean))].join(', ');
        return { id: r.id, no: r.no, kind, status: r.status, revision: r.revision, supplier: s.supplier, buyer: uniq((j) => j.buyer), jobNo: uniq((j) => j.job), styleNo: uniq((j) => j.style), merchandiser: uniq((j) => j.merchandiser) || null, ccd: s.jobs.flatMap((j) => j.pos.map((p) => p.ship)).filter(Boolean).sort()[0] || null, items: [...new Set(s.lines.map((l) => l.item).filter(Boolean))].join(', '), lines: s.lines.length, qty: t.order, unit: t.unit, amount: t.amount, currency: s.currency, issueDate: s.issueDate, closeDate: s.closeDate, by: r.createdByName || '', styleIds: r.styleIds };
      }),
    };
  }

  /** The lines of these jobs, from what the sections already saved. Nothing has to be typed a second time. */
  @Get('prefill')
  async prefill(@Query('kind') kindText: string, @Query('styles') styles?: string) {
    const kind = kindOf(kindText), ids = [...new Set(String(styles || '').split(',').filter(Boolean))].slice(0, 40), jobs = await jobsOf(this.prisma, ids);
    if (!jobs.length) throw new BadRequestException('Choose the job');
    const { lines, supplier } = await this.candidates(kind, jobs), used = await this.used(kind);
    return { jobs, supplier, lines: lines.map((l): Candidate => { const on = used.get(l.checklistLineId || this.key(l)) || ''; return { ...l, on, pick: l.pick && !on }; }) };
  }

  /** A work order of the dyeing desk as a sheet: its factory and its colours. */
  @Get('dyeing/:no')
  async fromDyeing(@Param('no') no: string) {
    const wos = ((await this.prisma.dyeingStateSlice.findUnique({ where: { slice: 'wos' } }))?.data || []) as any[], wo = wos.find((w) => w.no === no); if (!wo) throw new NotFoundException('Dyeing work order not found'); if (wo.st === 'Cancelled') throw new BadRequestException(`${no} is cancelled`);
    const rows = await this.prisma.dyeingLine.findMany({ where: { id: { in: wo.rows || [] } }, orderBy: [{ source: 'asc' }, { sourceRow: 'asc' }] }), keys = new Set(rows.map((r) => jobKey(r.jobNo)));
    const orders = (await this.prisma.style.findMany({ where: { OR: [...keys].map((k) => ({ order: { jobNo: { contains: k.split('#')[0], mode: 'insensitive' as const } } })) }, select: { id: true, order: { select: { jobNo: true } } } })).filter((s) => keys.has(jobKey(s.order.jobNo)));
    const all = await this.prisma.dyeingLine.findMany({ where: { OR: [...keys].map((k) => ({ jobNo: { contains: k.split('#')[0], mode: 'insensitive' as const } })) } });
    const jobs = await jobsOf(this.prisma, orders.map((s) => s.id)); if (!jobs.length) throw new BadRequestException(`Job ${rows[0]?.jobNo || wo.job} is not in the order list`);
    return { jobs, supplier: String(wo.fac || ''), lines: rows.flatMap((r) => { const j = jobs.find((x) => jobKey(x.job) === jobKey(r.jobNo)); return j ? dyeLines([r], j, all.filter((x) => jobKey(x.jobNo) === jobKey(r.jobNo))) : []; }).map((l) => ({ ...l, pick: true, on: '' })) };
  }

  @Get(':id')
  async one(@Param('id') id: string, @Req() req: any) {
    const r = await this.prisma.workOrderSheet.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Work order not found');
    const { linked: _, ...sheet } = sheetOf(r);
    return { id: r.id, no: r.no, kind: r.kind, status: r.status, revision: r.revision, issuedByName: r.issuedByName, createdByName: r.createdByName, cancelReason: r.cancelReason, updatedAt: r.updatedAt, can: canAct(actorOf(req).roles, MAKERS[r.kind as Kind]), sheet };
  }

  @Post()
  async create(@Body() b: any, @Req() req: any) {
    const a = actorOf(req), kind = kindOf(b?.kind); requireRole(a, MAKERS[kind], `${KIND[kind].name} work order`);
    return this.prisma.$transaction(async (tx) => {
      const data = await this.read(tx, kind, b), prefix = `${KIND[kind].prefix}-${data.issueDate.slice(2, 4)}-`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('work-order-sheets'))`;
      const last = await tx.workOrderSheet.findFirst({ where: { no: { startsWith: prefix } }, orderBy: { no: 'desc' }, select: { no: true } }), no = `${prefix}${String(n(last?.no.slice(prefix.length)) + 1).padStart(4, '0')}`;
      const row = await tx.workOrderSheet.create({ data: { no, kind, supplier: data.supplier, styleIds: data.jobs.map((j) => j.styleId), data: toJson(data), createdById: a.id, createdByName: a.name || null } });
      await audit(tx, a, 'WORK_ORDER_CREATED', 'WORK_ORDER', row.id, null, { no, ...data });
      return { id: row.id, no };
    });
  }

  @Put(':id')
  save(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.change(id, req, async (tx, row, a) => {
      if (row.status !== 'DRAFT') throw new BadRequestException(`${row.no} is issued. Revise it first.`);
      if (b?.seen && new Date(b.seen).getTime() !== row.updatedAt.getTime()) throw new ConflictException('Someone else saved this work order. Open it again.');
      const data: Stored = { ...(await this.read(tx, row.kind as Kind, b)), linked: sheetOf(row).linked };
      await tx.workOrderSheet.update({ where: { id }, data: { supplier: data.supplier, styleIds: data.jobs.map((j) => j.styleId), data: toJson(data) } });
      await audit(tx, a, 'WORK_ORDER_SAVED', 'WORK_ORDER', id, row.data, data);
    });
  }

  /** Given to the supplier: from now on a fixed paper. The follow-up of the section gets it at the same moment. */
  @Post(':id/issue')
  issue(@Param('id') id: string, @Req() req: any) {
    return this.change(id, req, async (tx, row, a) => {
      if (row.status !== 'DRAFT') throw new BadRequestException(`${row.no} is ${row.status === 'ISSUED' ? 'issued already' : 'cancelled'}`);
      const kind = row.kind as Kind, s = sheetOf(row), wrong = missing(kind, s); if (wrong) throw new BadRequestException(wrong);
      const linked = await this.link(tx, a, row, s, true);
      await tx.workOrderSheet.update({ where: { id }, data: { status: 'ISSUED', issuedAt: new Date(), issuedByName: a.name || null, data: toJson({ ...s, linked }) } });
      await audit(tx, a, 'WORK_ORDER_ISSUED', 'WORK_ORDER', id, null, { no: row.no, revision: row.revision, supplier: s.supplier });
    });
  }

  @Post(':id/revise')
  revise(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.change(id, req, async (tx, row, a) => {
      const reason = text(b?.reason, 300); if (!reason) throw new BadRequestException('Write what has to change');
      if (row.status !== 'ISSUED') throw new BadRequestException('Only an issued work order is revised');
      await tx.workOrderSheet.update({ where: { id }, data: { status: 'DRAFT', revision: { increment: 1 } } });
      await audit(tx, a, 'WORK_ORDER_REVISED', 'WORK_ORDER', id, row.data, { no: row.no, revision: row.revision + 1, reason });
    });
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() b: any, @Req() req: any) {
    return this.change(id, req, async (tx, row, a) => {
      const cancelReason = text(b?.reason, 300); if (!cancelReason) throw new BadRequestException('Write why it is cancelled');
      if (row.status === 'CANCELLED') throw new BadRequestException(`${row.no} is cancelled already`);
      const s = sheetOf(row); await this.link(tx, a, row, s, false);
      await tx.workOrderSheet.update({ where: { id }, data: { status: 'CANCELLED', cancelReason, data: toJson({ ...s, linked: [] }) } });
      await audit(tx, a, 'WORK_ORDER_CANCELLED', 'WORK_ORDER', id, { status: row.status }, { no: row.no, reason: cancelReason });
    });
  }

  private change(id: string, req: any, work: (tx: Tx, row: Prisma.WorkOrderSheetGetPayload<object>, a: Actor) => Promise<void>) {
    const a = actorOf(req);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('work-order-sheets'))`;
      const row = await tx.workOrderSheet.findUnique({ where: { id } }); if (!row) throw new NotFoundException('Work order not found');
      requireRole(a, MAKERS[row.kind as Kind], `${KIND[row.kind as Kind].name} work order`);
      await work(tx, row, a);
      const now = await tx.workOrderSheet.findUniqueOrThrow({ where: { id } });
      return { id, no: now.no, status: now.status, updatedAt: now.updatedAt };
    });
  }

  private async read(tx: Tx, kind: Kind, b: any) {
    const ids = [...new Set((Array.isArray(b?.lines) ? b.lines : []).map((l: any) => String(l?.styleId || '')).filter(Boolean))] as string[];
    const data = cleanSheet(kind, b || {}, await jobsOf(tx, ids)); if (!data.lines.length) throw new BadRequestException('Add at least one line');
    return data;
  }

  /** Puts an issued sheet into the lists the sections already follow, or takes it out again. */
  private async link(tx: Tx, a: Actor, row: { id: string; no: string; kind: string }, s: Stored, issued: boolean): Promise<string[]> {
    if (row.kind === 'PRINTING' || row.kind === 'EMBROIDERY') {
      const old = await tx.planningRecord.findMany({ where: { kind: 'SUBCONTRACT', data: { path: ['sheetId'], equals: row.id } } }), keep = new Set<string>();
      if (issued) for (const j of s.jobs) {
        const mine = s.lines.filter((l) => l.styleId === j.styleId); if (!mine.length) continue;
        // Several parts of one garment go and come back as the same piece, so the largest part counts, colour by colour.
        const parts = new Map<string, Map<string, number>>(); for (const l of mine) { const p = parts.get(l.colour) || parts.set(l.colour, new Map()).get(l.colour)!, k = `${l.part}|${l.item}`; p.set(k, (p.get(k) || 0) + orderQty(row.kind as Kind, l)); }
        const workOrderNo = s.jobs.length > 1 ? `${row.no}/${j.job}` : row.no, recordKey = workOrderNo.toUpperCase(), qty = [...parts.values()].reduce((sum, p) => sum + Math.max(...p.values()), 0), before = await tx.planningRecord.findUnique({ where: { kind_recordKey: { kind: 'SUBCONTRACT', recordKey } } });
        if (before && (before.data as any)?.sheetId !== row.id) throw new BadRequestException(`Work order ${workOrderNo} already exists`);
        const data = toJson({ workOrderNo, vendorName: s.supplier, processType: row.kind, orderQty: qty, sentDate: s.issueDate, expectedReturnDate: s.closeDate, remarks: s.notes.slice(0, 300), sheetId: row.id }), who = { updatedById: a.id, updatedByName: a.name || null };
        await tx.planningRecord.upsert({ where: { kind_recordKey: { kind: 'SUBCONTRACT', recordKey } }, update: { styleId: j.styleId, data, ...who }, create: { kind: 'SUBCONTRACT', recordKey, styleId: j.styleId, data, ...who } });
        keep.add(recordKey);
      }
      await tx.planningRecord.deleteMany({ where: { id: { in: old.filter((r) => !keep.has(r.recordKey)).map((r) => r.id) } } });
      return [];
    }
    if (row.kind !== 'TRIMS') return [];
    const want = issued ? [...new Set(s.lines.flatMap((l) => (l.checklistLineId ? [l.checklistLineId] : [])))] : [];
    const found = await tx.trimsChecklistLine.findMany({ where: { id: { in: want } }, include: { checklist: { include: { style: { include: { order: true } } } } } });
    for (const l of found) {
      const o = l.checklist.style.order; if (o.merchandiserId && !ownsJob(a, o)) throw new BadRequestException(`Job ${o.jobNo} belongs to another merchandiser`);
      if (l.checklist.status !== 'READY') throw new BadRequestException(`The trims list of job ${o.jobNo} is not approved by Planning yet.`);
    }
    await tx.trimsChecklistLine.updateMany({ where: { id: { in: want }, orderStatus: 'NOT_ORDERED' }, data: { orderStatus: 'ORDERED', orderedAt: new Date() } });
    // Lines that are no longer on it are open again, unless another sheet has them or the store has the goods.
    const gone = (s.linked || []).filter((x) => !want.includes(x));
    if (gone.length) {
      const others = new Set((await tx.workOrderSheet.findMany({ where: { kind: 'TRIMS', status: 'ISSUED', id: { not: row.id } }, select: { data: true } })).flatMap((r) => sheetOf(r).linked || []));
      const received = new Set((await tx.trimsItem.findMany({ where: { checklistLineId: { in: gone }, receivedQty: { gt: 0 } }, select: { checklistLineId: true } })).map((i) => i.checklistLineId));
      await tx.trimsChecklistLine.updateMany({ where: { id: { in: gone.filter((x) => !others.has(x) && !received.has(x)) }, receivedQty: 0 }, data: { orderStatus: 'NOT_ORDERED', orderedAt: null } });
    }
    return found.map((l) => l.id);
  }

  private key = (l: Line) => [l.styleId, l.item, l.colour, l.size, l.part].join('|').toUpperCase();
  private async used(kind: Kind) {
    const m = new Map<string, string>();
    for (const r of await this.prisma.workOrderSheet.findMany({ where: { kind, status: { not: 'CANCELLED' } }, select: { no: true, data: true } })) for (const l of sheetOf(r).lines) m.set(l.checklistLineId || this.key(l), r.no);
    return m;
  }

  private async candidates(kind: Kind, jobs: SheetJob[]): Promise<{ lines: (Line & { pick: boolean })[]; supplier: string }> {
    const ids = jobs.map((j) => j.styleId), sameJob = (j: SheetJob) => jobKey(j.job).split('#')[0], all = (l: Line[]) => l.map((x) => ({ ...x, pick: true }));
    const line = (j: SheetJob, more: Partial<Line>): Line => ({ ...EMPTY, styleId: j.styleId, job: j.job, ...more });
    if (kind === 'TRIMS') {
      const [lists, heads] = await Promise.all([this.prisma.trimsChecklist.findMany({ where: { styleId: { in: ids } }, include: { lines: { orderBy: { sortNo: 'asc' } } } }), this.prisma.trimsJob.findMany({ select: { id: true, jobNo: true, buyer: true } })]);
      const lines = (await Promise.all(jobs.map(async (j) => {
        const list = lists.find((l) => l.styleId === j.styleId);
        if (list?.lines.length) return list.lines.map((l) => {
          const extra = n(l.wastePct), required = n(l.requiredQty), need = j.qty * n(l.perPc), unit = l.unit, order = orderQty(kind, { qty: required, extra: 0, unit }), back = required / (1 + extra / 100);
          // The store counts with the ordered quantity. The need before the extra % is the plainest figure that gives the same order.
          const qty = [need, Math.round(back)].find((q) => q > 0 && orderQty(kind, { qty: q, extra, unit }) === order) ?? Math.floor(back * 100) / 100;
          return { ...line(j, { item: [l.name, l.spec].filter(Boolean).join(', '), colour: l.colour || '', size: l.size || '', remarks: l.forColour ? `For ${l.forColour} garments` : '', unit, extra, qty, checklistLineId: l.id }), pick: false };
        });
        // A job that only the store knows: its items there.
        const same = heads.filter((h) => jobKey(h.jobNo) === jobKey(j.job)), own = same.find((h) => h.buyer.toLowerCase() === j.buyer.toLowerCase()) ?? (same.length === 1 ? same[0] : null);
        const items = own ? await this.prisma.trimsItem.findMany({ where: { jobId: own.id }, orderBy: { sortNo: 'asc' } }) : [];
        return items.map((i) => ({ ...line(j, { item: i.itemName, colour: i.colour || '', size: i.size || '', unit: i.unit, extra: n(i.requiredQty) ? n(i.wastagePct) : 0, qty: n(i.requiredQty) || n(i.totalOrderQty) }), pick: false }));
      }))).flat();
      // The checklist may name the supplier of each item. Only when all of them have the same one is it the supplier of the sheet.
      const suppliers = [...new Set(lists.flatMap((l) => l.lines.map((x) => x.supplier || '')))];
      return { lines, supplier: suppliers.length === 1 ? suppliers[0] : '' };
    }
    if (kind === 'DYEING') {
      const rows = await this.prisma.dyeingLine.findMany({ where: { OR: jobs.map((j) => ({ jobNo: { contains: sameJob(j), mode: 'insensitive' as const } })) }, orderBy: [{ source: 'asc' }, { sourceRow: 'asc' }] });
      const lines = jobs.flatMap((j) => dyeLines(rows.filter((r) => jobKey(r.jobNo) === jobKey(j.job)), j)), has = new Set(lines.map((l) => l.styleId));
      return { lines: all([...lines, ...(await this.fromCad(jobs.filter((j) => !has.has(j.styleId)), true))]), supplier: '' };
    }
    if (kind === 'KNITTING') {
      const rows = (await this.prisma.knitLine.findMany({ where: { OR: jobs.map((j) => ({ jobCode: { contains: sameJob(j), mode: 'insensitive' as const } })) }, include: { outside: true }, orderBy: [{ fabric: 'asc' }, { colour: 'asc' }, { id: 'asc' }] })), out = rows.some((r) => r.mode === 'OUTSOURCE');
      const lines = jobs.flatMap((j) => rows.filter((r) => jobKey(r.jobCode) === jobKey(j.job)).map((r) => ({ ...line(j, { item: r.fabric, colour: r.colour, unit: 'kg', part: r.part || '', count: [r.yarnCount || r.countType, r.brand, r.yarnLot && `lot ${r.yarnLot}`].filter(Boolean).join(', '), width: [r.dia, r.gsm && `${r.gsm} GSM`].filter(Boolean).join(' / '), qty: n(r.finalKg ?? r.orderKg) }), pick: !out || r.mode === 'OUTSOURCE' }))), has = new Set(lines.map((l) => l.styleId));
      const factories = [...new Set(rows.flatMap((r) => (r.outside?.factory ? [r.outside.factory] : [])))];
      return { lines: [...lines, ...all(await this.fromCad(jobs.filter((j) => !has.has(j.styleId)), false))], supplier: factories.length === 1 ? factories[0] : '' };
    }
    const styles = await this.prisma.style.findMany({ where: { id: { in: ids } }, include: { breakdowns: { orderBy: [{ color: 'asc' }, { size: 'asc' }] } } });
    return { supplier: '', lines: all(jobs.flatMap((j) => {
      const s = styles.find((x) => x.id === j.styleId)!, by = new Map<string, { code: string; qty: number }>(); for (const b of s.breakdowns) { const x = by.get(b.color) || by.set(b.color, { code: b.colorCode || '', qty: 0 }).get(b.color)!; x.qty += b.qty; }
      const colours = by.size ? [...by].map(([c, x]) => ({ colour: [c, x.code && !c.includes(x.code) && x.code].filter(Boolean).join(' '), qty: x.qty })) : [{ colour: '', qty: j.qty }];
      // Planning enters every print and embroidery with its part, type and garment colours.
      const parts = (garmentOf(s.sourceMetadata)?.rows || []).filter((r) => r.kind === (kind === 'PRINTING' ? 'PRINT' : 'EMB'));
      if (kind !== 'YARN_DYEING' && parts.length) return parts.flatMap((r) => {
        const mine = [...by].filter(([c]) => !r.colors.length || r.colors.includes(c)), base = { part: text(r.part, 60), item: text([r.clr && `${r.clr} colour${r.clr > 1 ? 's' : ''}`, r.type, r.note].filter(Boolean).join(', '), 300), unit: 'pcs' };
        return mine.length ? mine.map(([c, x]) => line(j, { ...base, colour: [c, x.code && !c.includes(x.code) && x.code].filter(Boolean).join(' '), qty: x.qty })) : [line(j, { ...base, colour: r.colors.join(', '), qty: r.colors.length ? 0 : j.qty })];
      });
      return colours.map((c) => (kind === 'YARN_DYEING' ? line(j, { colour: c.colour, unit: 'kg', item: 'As per swatch' }) : line(j, { colour: c.colour, qty: c.qty, unit: 'pcs', item: text(s.printEmbDesc || (s.sourceMetadata as any)?.printEmbDescription, 300) })));
    })) };
  }

  /** Fabric that is not in the program of the section yet, from the CAD consumption. */
  private async fromCad(jobs: SheetJob[], dyeing: boolean): Promise<Line[]> {
    if (!jobs.length) return [];
    const styles = await this.prisma.style.findMany({ where: { id: { in: jobs.map((j) => j.styleId) } }, select: { id: true, order: { select: { sourceMetadata: true } }, merchSteps: { where: { step: 'FABRIC_SHEET' }, select: { data: true } } } });
    return jobs.flatMap((j) => {
      const style = styles.find((s) => s.id === j.styleId), rows = (((style?.order.sourceMetadata as any)?.cadConsumption?.rows || []) as any[]).filter((r) => r.styleId === j.styleId), sheet = style?.merchSteps[0]?.data as any;
      return rows.map((r) => {
        const finish = n(r.requiredKg), colourKg = rows.filter((x) => colourOf(x.color) === colourOf(r.color)).reduce((a, x) => a + n(x.requiredKg), 0);
        return { ...EMPTY, styleId: j.styleId, job: j.job, unit: 'kg', colour: text(r.color, 120), part: text(r.fabricType, 60), item: [r.fabricDescription, dyeing && r.gsm && `${r.gsm} GSM`].filter(Boolean).join(' - ').slice(0, 300), width: dyeing ? text(r.dia, 80) : [r.dia, r.gsm && `${r.gsm} GSM`].filter(Boolean).join(' / '), finish: dyeing ? Math.round(finish * 100) / 100 : 0,
          qty: finish > 0 ? greigeFor(finish, { fabric: text(r.fabricDescription, 300), part: r.fabricType, colour: r.color, finishing: sheet?.finishing, colourKg }) : 0 };
      });
    });
  }
}
