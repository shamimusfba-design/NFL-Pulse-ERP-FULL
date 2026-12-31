import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { IsObject } from 'class-validator';
import { JwtAuthGuard } from '../auth';
import { PrismaService } from '../prisma.service';
import { actorOf, toJson } from '../merch/merch.common';
import { fabConstruction, fabType, numOf } from '../reuse/reuse.rules';
import { fileDay } from '../factory-files/apply';
import { GreigeEvent, greigeOf, postToDyeing } from './fabric.link';
import { asOfDay, canon, checkSlice, Desk, emptyOf, SLICES, STORE_ROLE, uiRolesOf } from './stores.rules';
import { describe, QUIET } from '../history/describe';

class SaveDto { @IsObject() slices!: Record<string, { version: number; data: unknown }>; }
const DESKS: Record<string, Desk> = { greige: 'GREIGE', finished: 'FINISHED' };
const KINDS: Record<Desk, string[]> = { GREIGE: ['G', 'A'], FINISHED: ['F', 'R'] };
/** Days of the factory reports loaded by prisma/stores-seed.ts. */
const AS_OF: Record<Desk, string> = { GREIGE: '2026-09-28', FINISHED: '2026-09-29' };

/**
 * Greige Fabric Store and Finished Fabric Store desks (base /api/stores/:desk, desk = greige | finished).
 *  GET  /:desk/bootstrap  user + desk roles, report lines, working slices with versions
 *  GET  /:desk/state      slices only
 *  PUT  /:desk/state      save changed slices (checked by stores.rules.ts; compare-and-set on version → 409)
 *  POST /:desk/demo       load the labelled demo records once (store role)
 *  GET  /:desk/changes    change log
 * Sending fabric to reuse also writes it to ReuseStock, so fabric order sheet suggestions see it.
 */
@Controller('stores')
@UseGuards(JwtAuthGuard)
export class StoresController {
  constructor(private prisma: PrismaService) {}

  private desk(d: string) { const x = DESKS[d]; if (!x) throw new BadRequestException('Unknown store'); return x; }
  private async slices(db: any, desk: Desk) {
    const rows = await db.storeSlice.findMany({ where: { desk } });
    const out: Record<string, { version: number; data: unknown }> = {};
    for (const s of SLICES[desk]) out[s] = { version: 0, data: emptyOf(s) };
    for (const r of rows) if (SLICES[desk].includes(r.slice)) out[r.slice] = { version: r.version, data: r.data };
    return out;
  }
  private async lines(db: any, desk: Desk) {
    const out: Record<string, any[]> = {};
    for (const k of KINDS[desk]) out[k] = (await db.storeLine.findMany({ where: { desk, kind: k }, orderBy: { sourceRow: 'asc' }, select: { data: true } })).map((x: any) => x.data);
    // Lines opened by the knitting plan show what knitting says now (quantity, dia, yarn, factory).
    const linked = (out.G || []).filter((x) => x.kl);
    if (linked.length) {
      const live = new Map<string, any>((await db.knitLine.findMany({ where: { id: { in: linked.map((x) => x.kl) } }, include: { outside: true } })).map((l: any) => [l.id, l]));
      out.G = out.G.map((x) => (x.kl && live.has(x.kl) ? { ...x, ...toJson(greigeOf(live.get(x.kl))) as object } : x));
    }
    return out;
  }
  /** Shipment date and merchandiser by job number, for the filters. */
  private async jobs() {
    const rows = await this.prisma.order.findMany({ select: { jobNo: true, merchandiserId: true, styles: { select: { purchaseOrders: { select: { ccd: true, shipmentDate: true } } } } } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.merchandiserId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const out: Record<string, { ship?: string; mr?: string }> = {};
    for (const o of rows) {
      const ship = o.styles.flatMap((x) => x.purchaseOrders).map((p) => p.ccd || p.shipmentDate).filter(Boolean).map((d) => d!.toISOString().slice(0, 10)).sort()[0];
      if (ship || o.merchandiserId) out[o.jobNo.trim().toUpperCase()] = { ship, mr: names.get(o.merchandiserId || '') };
    }
    return out;
  }
  private roles(req: any, desk: Desk) { const a = actorOf(req); const ui = uiRolesOf(desk, a.roles); if (!ui.length) throw new ForbiddenException('Your user has no role on this store'); return { a, ui }; }

  @Get(':desk/bootstrap')
  async bootstrap(@Param('desk') d: string, @Req() req: any) {
    const desk = this.desk(d); const { a, ui } = this.roles(req, desk);
    const [lines, state, jobs, report] = await Promise.all([this.lines(this.prisma, desk), this.slices(this.prisma, desk), this.jobs(), fileDay(this.prisma, desk === 'GREIGE' ? 'KNITTING' : 'FABRIC')]);
    return { jobs, user: { id: a.id, name: a.name, roles: a.roles, uiRoles: ui }, asOf: asOfDay(report || AS_OF[desk], Object.fromEntries(Object.entries(state).map(([k, v]) => [k, v.data])), new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10)), lines, state };
  }

  @Get(':desk/state')
  async state(@Param('desk') d: string, @Req() req: any) { const desk = this.desk(d); this.roles(req, desk); return { state: await this.slices(this.prisma, desk) }; }

  @Get(':desk/changes')
  async changes(@Param('desk') d: string, @Req() req: any, @Query('limit') limit?: string) {
    const desk = this.desk(d); this.roles(req, desk);
    return this.prisma.storeChange.findMany({ where: { desk }, orderBy: { createdAt: 'desc' }, take: Math.min(500, Math.max(1, Number(limit) || 100)) });
  }

  @Put(':desk/state')
  save(@Param('desk') d: string, @Req() req: any, @Body() body: SaveDto) { return this.write(this.desk(d), req, body, false); }

  @Post(':desk/demo')
  async demo(@Param('desk') d: string, @Req() req: any, @Body() body: SaveDto) {
    const desk = this.desk(d); const { ui } = this.roles(req, desk);
    if (!ui.includes(STORE_ROLE[desk])) throw new ForbiddenException(`${STORE_ROLE[desk]} loads the demo data`);
    const cur = await this.slices(this.prisma, desk);
    if (cur.demoSeeded.data) throw new BadRequestException('Demo data was already loaded once');
    for (const [k, v] of Object.entries(body.slices || {})) {
      const list = Array.isArray(v.data) ? v.data : [];
      if (Array.isArray(v.data) && list.some((x: any) => !x?.demo && !(cur[k]?.data as any[] || []).some((y: any) => canon(y) === canon(x)))) throw new BadRequestException('Only records marked demo can be loaded here');
    }
    return this.write(desk, req, body, true);
  }

  private async write(desk: Desk, req: any, body: SaveDto, demo: boolean) {
    const { a, ui } = this.roles(req, desk);
    const names = Object.keys(body.slices || {});
    if (!names.length) throw new BadRequestException('Nothing to save');
    for (const n of names) if (!SLICES[desk].includes(n)) throw new BadRequestException(`Unknown slice ${n}`);
    return this.prisma.$transaction(async (tx: any) => {
      const current = await this.slices(tx, desk);
      const conflicts = names.filter((n) => current[n].version !== Number(body.slices[n].version));
      if (conflicts.length) throw new ConflictException({ message: `Someone else saved ${conflicts.join(', ')} first. The page will reload with the latest data.`, conflicts });
      const after: Record<string, any> = {};
      for (const s of SLICES[desk]) after[s] = names.includes(s) ? body.slices[s].data : current[s].data;
      const ctx = { desk, ui, demo, lines: await this.lines(tx, desk), state: after, today: new Date().toISOString().slice(0, 10) };
      const errors = names.flatMap((n) => checkSlice(n, current[n].data, body.slices[n].data, ctx));
      if (errors.length) throw new BadRequestException({ message: [...new Set(errors)].slice(0, 5).join(' · '), details: errors });
      const versions: Record<string, number> = {}, lineOf = (i: number) => ctx.lines[desk === 'GREIGE' ? 'G' : 'F']?.[i];
      for (const n of names) {
        const data = toJson(body.slices[n].data);
        if (current[n].version === 0) {
          try { await tx.storeSlice.create({ data: { desk, slice: n, data, version: 1, updatedById: a.id } }); } catch { throw new ConflictException({ message: `Someone else saved ${n} first. The page will reload with the latest data.`, conflicts: [n] }); }
          versions[n] = 1;
        } else {
          const r = await tx.storeSlice.updateMany({ where: { desk, slice: n, version: current[n].version }, data: { data, version: current[n].version + 1, updatedById: a.id } });
          if (r.count !== 1) throw new ConflictException({ message: `Someone else saved ${n} first. The page will reload with the latest data.`, conflicts: [n] });
          versions[n] = current[n].version + 1;
        }
        const summary = QUIET.has(n) ? '' : demo ? 'Demo data' : describe(current[n].data, body.slices[n].data, (k, r) => { const l = lineOf(Number.isInteger(r?.i) ? r.i : /^\d+$/.test(k) ? Number(k) : -1); return l ? [l.j, l.c].filter(Boolean).join(' ') : ''; });
        if (summary) await tx.storeChange.create({ data: { desk, slice: n, summary, actorId: a.id, actorName: a.name || null } });
      }
      if (desk === 'GREIGE') await postToDyeing(tx, this.greigeEvents(names, current, after, ctx.lines.G), a);
      await this.syncReuse(tx, desk, names, current, after, ctx.lines, a.id);
      return { ok: true, versions };
    }, { timeout: 30_000 });
  }

  /** What this save received into or gave out of the greige store. */
  private greigeEvents(names: string[], cur: any, after: any, lines: any[]): GreigeEvent[] {
    const out: GreigeEvent[] = [];
    if (names.includes('kdel')) {
      const was = new Map((cur.kdel.data as any[]).map((d) => [d.id, d]));
      for (const d of after.kdel) {
        const o: any = was.get(d.id), had = o?.st === 'Accepted' ? Number(o.acc?.kg) || 0 : 0, has = d.st === 'Accepted' ? Number(d.acc?.kg) || 0 : 0;
        if (had !== has) out.push({ line: lines[d.i], t: 'grcv', kg: has - had, d: (d.acc || o.acc)?.d || '', ch: d.ch });
      }
    }
    if (names.includes('giss')) {
      const old = new Set((cur.giss.data as any[]).map((x) => x.no));
      for (const x of after.giss) if (!old.has(x.no)) { const q = after.req.find((r: any) => r.id === x.req), sub = q?.type === 'Subcontract WO'; out.push({ line: lines[x.i], t: sub ? 'gsub' : 'giss', kg: Number(x.kg), d: x.d, ch: x.no, f: sub ? q.fac : undefined }); }
    }
    return out.filter((e) => e.line);
  }

  /** Left-over fabric sent to reuse on the store page → ReuseStock, so merchandising / planning suggestions see it. */
  private async syncReuse(tx: any, desk: Desk, names: string[], cur: any, after: any, lines: Record<string, any[]>, by: string) {
    const slice = desk === 'GREIGE' ? 'reuse' : 'fre';
    if (!names.includes(slice)) return;
    const before = (cur[slice].data || {}) as Record<string, any>, now = (after[slice] || {}) as Record<string, any>;
    for (const [k, u] of Object.entries(now)) {
      if (canon(before[k]) === canon(u)) continue;
      const ref = `${desk}:${desk === 'GREIGE' ? 'G' : 'F'}:${k}`;
      const r = (desk === 'GREIGE' ? lines.G : lines.F)[+k] || {};
      if (desk === 'GREIGE' && u.st !== 'In reuse') { await tx.reuseStock.updateMany({ where: { ref }, data: { status: 'NOT_REUSABLE', note: u.why || null } }); continue; }
      const fabric = desk === 'GREIGE' ? r.ft : r.f;
      const row = { store: desk, source: desk === 'GREIGE' ? 'LEFT_AFTER_DYEING' : 'LEFT_AFTER_CUTTING', buyer: r.b || null, jobNo: r.j || null, fabric: fabric || 'Not recorded', fabricType: fabType(fabric), construction: fabConstruction(fabric), gsm: numOf(r.gsm), dia: r.dia || null, colour: r.c || null, process: r.ap || null, kg: Number(u.kg) || 0, location: u.loc || null, status: 'AVAILABLE', createdById: by };
      await tx.reuseStock.upsert({ where: { ref }, create: { ref, ...row }, update: row });
    }
  }
}
