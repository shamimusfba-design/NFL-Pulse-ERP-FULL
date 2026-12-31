import { BadRequestException, Body, Controller, ForbiddenException, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { JwtAuthGuard } from '../auth';
import { actorOf, toJson } from '../merch/merch.common';
import { dayText } from '../settings/formats';
import { PrismaService } from '../prisma.service';
import { factoryToday } from '../trims/trims.rules';
import { dropDelivery, lockSlices, postDeliveries, readSlices, REPORT_AS_OF, writeSlice } from './dyeing.data';
import { checkEntry, checkQuantity, Entry, ENTRY_TYPES, figuresOf, pickLot, uiRolesOf, withLot } from './dyeing.rules';
import { mergeReport, splitEntries } from './import.rules';
import { batchNo, lotsOf, needOf, partTotal, partsNeeded } from './lots';
import { track } from '../history/undo';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
class RowDto {
  @IsString() lineId!: string; @IsString() t!: string;
  @IsNumber() @Min(0.01) q!: number;
  @IsOptional() @IsString() @MaxLength(60) f?: string; @IsOptional() @IsString() @MaxLength(20) k?: string; @IsOptional() @IsString() @MaxLength(60) b?: string; @IsOptional() @IsString() @MaxLength(60) ch?: string;
  @IsOptional() @IsNumber() @Min(0) body?: number; @IsOptional() @IsNumber() @Min(0) lrib?: number; @IsOptional() @IsNumber() @Min(0) sj?: number; @IsOptional() @IsNumber() @Min(0) rolls?: number;
}
class SheetDto {
  @Matches(DAY) date!: string; @IsString() @MinLength(6) @MaxLength(60) ref!: string;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => RowDto) rows!: RowDto[];
}
class ReasonDto { @IsString() @MinLength(2) @MaxLength(200) reason!: string; }
class DayDto { @Matches(DAY) date!: string; }
class SplitDto { @IsString() lineId!: string; @IsNumber() @Min(0) lrib!: number; @IsNumber() @Min(0) sj!: number; }
class DyedDto extends DayDto { /** rib and single jersey in the batch; the rest of the job is body */ @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SplitDto) split?: SplitDto[]; }
class ImportDto { @Matches(DAY) date!: string; @IsString() @MaxLength(200) file!: string; @IsArray() @ArrayNotEmpty() @ArrayMaxSize(30000) lines!: any[]; }

/**
 * Dyeing desk, the parts that write more than one record at a time (base /api/dyeing).
 *  POST /entries               the sheet of a day: all rows or none; a delivery is waiting in the finished fabric store at once
 *  POST /entries/:id/reverse   takes an entry back with a reason; it stays in the list
 *  POST /batches/:id/dyed      all jobs of a batch card are dyed
 *  POST /batches/:id/cancel    takes an issued card back before it is dyed
 *  POST /import                a new Finish Fabric Plan & Execution report
 */
@Controller('dyeing')
@UseGuards(JwtAuthGuard)
export class DyeingDeskController {
  constructor(private prisma: PrismaService) {}

  private who(req: any, ...roles: string[]) {
    const a = actorOf(req), ui = uiRolesOf(a.roles);
    if (!ui.length || (roles.length && !roles.some((r) => ui.includes(r)))) throw new ForbiddenException(roles.length ? `This is done by ${roles.join(' or ')}` : 'Your user has no dyeing desk role');
    return { a, ui };
  }
  private write<T>(f: (tx: any) => Promise<T>) { return this.prisma.$transaction(f, { timeout: 60_000, maxWait: 20_000 }); }
  private async linesOf(tx: any, ids: string[], edit: any) {
    const rows: any[] = await tx.dyeingLine.findMany({ where: { id: { in: ids } }, select: { id: true, data: true } });
    return new Map<string, any>(rows.map((l) => [l.id, { ...l.data, ...(edit?.[l.id] || {}) }]));
  }
  /** Adds the rows to the entries after every check. */
  private async add(tx: any, req: any, date: string, ref: string, rows: (RowDto & { bid?: string })[], batches?: any[]) {
    const { a, ui } = this.who(req), today = factoryToday(), st = await readSlices(tx, ['ent', 'edit', 'tests', 'fqc', 'cond', 'rep', 'rev']), ent: Record<string, Entry[]> = { ...st.ent };
    if (Object.values(ent).some((l) => l.some((e) => e.ref === ref))) return { rows: 0, saved: true, lost: [] as string[] }; // the same sheet, sent twice
    if (date <= (st.rep.date || '')) throw new BadRequestException(`The report of ${dayText(st.rep.date)} has the quantities up to that day`);
    const lines = await this.linesOf(tx, [...new Set(rows.map((r) => r.lineId))], st.edit), keyOf = (id: string) => { const l = lines.get(id); return l ? `${l.j}|${l.c ?? l.it ?? ''}` : null; }, errs: string[] = [], out: { id: string; line: any; r: RowDto }[] = [];
    for (const r of rows) {
      const line = lines.get(r.lineId), name = (keyOf(r.lineId) || 'Line').replace('|', ' · '), role = ENTRY_TYPES[r.t], own: string[] = [];
      const kg = { body: r.body || 0, lrib: r.lrib || 0, sj: r.sj || 0 }, before = ent[r.lineId] || [];
      const typed: Entry = { id: randomUUID().slice(0, 13), t: r.t, d: date, q: Math.round(r.q * 100) / 100, f: r.f?.trim() || '', k: r.k || '', b: r.b?.trim() || '', by: role, nm: a.name || '', at: new Date().toISOString(), ref, ...(r.bid ? { bid: r.bid } : {}), ...(r.t === 'dlv' ? { ch: r.ch?.trim() || '' } : {}), ...(partTotal(kg) ? kg : {}) }, e = line ? withLot(typed, pickLot(lotsOf(line, before, st.rev[r.lineId]), typed).lot) : typed;
      checkEntry(e, r.lineId, { ui, lineKey: keyOf, state: st, sms: {}, today, line: (id) => lines.get(id) }, own, before);
      if (line) { const w = checkQuantity(figuresOf(line, before), e); if (w) own.push(w); } else own.push('The line does not exist');
      if (r.t === 'dlv') { if (!e.ch) own.push('Enter the challan no.'); if (!partTotal(kg)) own.push('Body, rib and single jersey must add up to the quantity'); out.push({ id: e.id!, line, r }); }
      if (own.length) errs.push(`${name}: ${[...new Set(own)].join(', ')}`); else ent[r.lineId] = [...before, e];
    }
    if (errs.length) throw new BadRequestException({ message: errs.slice(0, 5).join('. ') + (errs.length > 5 ? `. ${errs.length - 5} more` : ''), details: errs });
    await writeSlice(tx, 'ent', ent, a, `${rows.length} entries on ${date}`);
    if (batches) await writeSlice(tx, 'batches', batches, a, `Batch dyed on ${date}`);
    const lost = await postDeliveries(tx, out.map(({ id, line, r }) => ({ id, line, ch: r.ch!.trim(), body: r.body || 0, lrib: r.lrib || 0, sj: r.sj || 0, rolls: r.rolls || 0, d: date })), a);
    return { rows: rows.length, saved: true, lost: lost.map((x) => `${x.line.j} · ${x.line.c || x.line.it || ''}`) };
  }

  @Post('entries')
  async sheet(@Req() req: any, @Body() b: SheetDto) { return this.write(async (tx) => { await lockSlices(tx, ['ent']); return this.add(tx, req, b.date, b.ref, b.rows); }); }

  @Post('entries/:id/reverse')
  async reverse(@Req() req: any, @Param('id') id: string, @Body() b: ReasonDto) {
    const { a, ui } = this.who(req);
    return this.write(async (tx) => {
      await lockSlices(tx, ['batches', 'ent', 'rev']);
      const st = await readSlices(tx, ['ent', 'rev', 'edit', 'batches']), found = Object.entries(st.ent as Record<string, Entry[]>).flatMap(([line, l]) => l.map((e) => ({ line, e }))), hit = found.find((x) => x.e.id === id);
      if (!hit) throw new NotFoundException('This entry is not there any more');
      const role = ENTRY_TYPES[hit.e.t];
      if (![role, 'Dyeing Planner'].some((r) => ui.includes(r))) throw new ForbiddenException(`${role} reverses its own entries`);
      const all = hit.e.bid ? found.filter((x) => x.e.bid === hit.e.bid) : [hit], ids = new Set(all.map((x) => x.e.id)), ent = { ...st.ent }, rev = { ...st.rev }, x = { by: a.name || '', at: new Date().toISOString(), rs: b.reason.trim() };
      const lines = await this.linesOf(tx, all.map((y) => y.line), st.edit);
      for (const { line, e } of all) {
        ent[line] = ent[line].filter((y: Entry) => !ids.has(y.id)); if (!ent[line].length) delete ent[line];
        rev[line] = [...(rev[line] || []), { ...e, x }];
        const f = figuresOf(lines.get(line) || {}, ent[line]), before = figuresOf(lines.get(line) || {}, st.ent[line]);
        if (f.dyed < before.dyed && f.delivered > f.dyed * 1.1 + 5) throw new BadRequestException('This fabric is already delivered; reverse the delivery first');
        if (e.t === 'dye' || e.t === 'drcv') { // the batch itself, when another batch of the line hides it in the total
          const b = batchNo(e.b), out = (ent[line] || []).filter((y: Entry) => y.t === 'dlv' && y.b && batchNo(y.b) === b).reduce((s: number, y: Entry) => s + y.q, 0), dyed = lotsOf(lines.get(line) || {}, ent[line], rev[line]).find((l) => l.b === b)?.dyed || 0;
          if (out > dyed * 1.1 + 5) throw new BadRequestException('This batch is already delivered; reverse the delivery first');
        }
        for (const [k, p] of Object.entries(f.process)) if (p.sent < (before.process[k]?.sent || 0) && p.back > p.sent * 1.1 + 5) throw new BadRequestException('This fabric is back from the process; reverse the receipt first');
        if (e.t === 'dlv' && !(await dropDelivery(tx, e.id!, a))) throw new BadRequestException('The finished fabric store has already taken this challan in');
      }
      await writeSlice(tx, 'ent', ent, a, `${all.length} reversed: ${x.rs}`);
      await writeSlice(tx, 'rev', rev, a, `${all.length} reversed: ${x.rs}`);
      if (hit.e.bid) await writeSlice(tx, 'batches', st.batches.map(({ dn, ...y }: any) => (y.id === hit.e.bid ? y : { ...y, ...(dn ? { dn } : {}) })), a, `${hit.e.b} is not dyed any more`);
      return { reversed: all.length };
    });
  }

  @Post('batches/:id/dyed')
  async dyed(@Req() req: any, @Param('id') id: string, @Body() b: DyedDto) {
    this.who(req, 'Dyeing Production', 'Dyeing Planner');
    return this.write(async (tx) => {
      await lockSlices(tx, ['batches', 'ent']);
      const st = await readSlices(tx, ['batches', 'ent']), batch = st.batches.find((x: any) => x.id === id);
      if (!batch?.conf) throw new BadRequestException('Issue the batch card first');
      if (batch.dn || Object.values(st.ent as Record<string, Entry[]>).some((l) => l.some((e) => e.t === 'dye' && e.b === batch.card))) throw new BadRequestException(`${batch.card} is already dyed`);
      const lines = await this.linesOf(tx, batch.parts.map((p: any) => p.i), (await readSlices(tx, ['edit'])).edit);
      const parts = (p: any) => { // a line with one part needs no split
        const one = partsNeeded(needOf(lines.get(p.i) || {})), s = b.split?.find((x) => x.lineId === p.i);
        if (one.length === 1) return { [one[0].id]: p.kg };
        if (s && s.lrib + s.sj > p.kg + 0.05) throw new BadRequestException('Rib and single jersey are more than the kg of the batch');
        return s ? { body: Math.max(0, Math.round((p.kg - s.lrib - s.sj) * 100) / 100), lrib: s.lrib, sj: s.sj } : {};
      };
      return this.add(tx, req, b.date, `batch-${id}-${randomUUID()}`, batch.parts.map((p: any) => ({ lineId: p.i, t: 'dye', q: p.kg, b: batch.card, bid: id, ...parts(p) })), st.batches.map((x: any) => (x.id === id ? { ...x, dn: b.date } : x)));
    });
  }

  @Post('batches/:id/cancel')
  async cancel(@Req() req: any, @Param('id') id: string, @Body() b: ReasonDto) {
    const { a } = this.who(req, 'Dyeing Planner');
    return this.write(async (tx) => {
      await lockSlices(tx, ['batches', 'ent']);
      const st = await readSlices(tx, ['batches', 'ent']), batch = st.batches.find((x: any) => x.id === id);
      if (!batch) throw new NotFoundException('This batch is not there any more');
      if (batch.dn || Object.values(st.ent as Record<string, Entry[]>).some((l) => l.some((e) => batch.card && e.t === 'dye' && e.b === batch.card))) throw new BadRequestException(`${batch.card} is already dyed; reverse the dyeing entry first`);
      await writeSlice(tx, 'batches', st.batches.filter((x: any) => x.id !== id), a, `${batch.card || 'Batch'} cancelled: ${b.reason.trim()}`);
      return { cancelled: true };
    });
  }

  @Post('import')
  async importReport(@Req() req: any, @Body() b: ImportDto) {
    const { a } = this.who(req, 'Dyeing Planner');
    if (b.date > factoryToday()) throw new BadRequestException('The report date is in the future');
    const bad = b.lines.findIndex((l) => !l || typeof l !== 'object' || !l.b || !l.j || !/^\d{4}-\d{2}$/.test(l.m || ''));
    if (bad >= 0) throw new BadRequestException(`Line ${bad + 1} has no buyer, job or month`);
    return this.write(async (tx) => {
      await lockSlices(tx, ['ent', 'rep', 'rev']);
      const st = await readSlices(tx, ['ent', 'rev', 'rep', 'plan', 'rowWo', 'batches', 'hold', 'edit']), last = st.rep.date || REPORT_AS_OF;
      if (b.date < last) throw new BadRequestException(`The report of ${dayText(last)} is newer`);
      const old: any[] = await tx.dyeingLine.findMany({ select: { id: true, source: true, data: true }, orderBy: [{ source: 'asc' }, { sourceRow: 'asc' }] }), m = mergeReport(old, b.lines), row = (d: any) => ({ month: String(d.m), slot: d.sl ? String(d.sl) : null, buyer: String(d.b), jobNo: String(d.j), colour: d.c || d.it || null, data: d });
      // Lines that the factory took out of its report go, unless somebody has worked on them here. A file with much less than before is not trusted that far.
      const used = new Set<string>([st.ent, st.rev, st.plan, st.rowWo, st.hold, st.edit].flatMap((x) => Object.keys(x || {}))); for (const x of st.batches) for (const p of x.parts || []) used.add(p.i);
      await track(tx, a, 'DYEING', b.file);
      const months = new Set(b.lines.map((l) => l.m)), before = old.filter((o) => months.has(o.data.m)).length, free = m.gone.filter((id) => !used.has(id)), drop = free.length <= before * 0.2 ? free : [];
      if (drop.length) await tx.dyeingLine.deleteMany({ where: { id: { in: drop } } });
      for (let i = 0; i < m.update.length; i += 1000) {
        const part = JSON.stringify(m.update.slice(i, i + 1000).map((u) => ({ id: u.id, ...row(u.data) })));
        await tx.$executeRaw`UPDATE "DyeingLine" l SET month = x.month, slot = x.slot, buyer = x.buyer, "jobNo" = x."jobNo", colour = x.colour, data = x.data, "updatedAt" = now() FROM jsonb_to_recordset(${part}::jsonb) AS x(id text, month text, slot text, buyer text, "jobNo" text, colour text, data jsonb) WHERE l.id = x.id`;
      }
      const source = 'IMPORT', from = ((await tx.dyeingLine.aggregate({ where: { source }, _max: { sourceRow: true } }))._max.sourceRow ?? -1) + 1;
      if (m.add.length) await tx.dyeingLine.createMany({ data: m.add.map((d, k) => ({ source, sourceRow: from + k, ...row(d), data: toJson(d) })) });
      const covered = new Set([...m.update.map((u) => u.id), ...m.same]), split = splitEntries(st.ent as Record<string, Entry[]>, (id) => covered.has(id), b.date), inReport = Object.values(split.covered).reduce((s, l) => s + l.length, 0);
      if (inReport) {
        const rev = { ...st.rev }, x = { by: a.name || '', at: new Date().toISOString(), rs: `In the report of ${dayText(b.date)}`, inc: true };
        for (const [id, l] of Object.entries(split.covered)) rev[id] = [...(rev[id] || []), ...l.map((e) => ({ ...e, x }))];
        await writeSlice(tx, 'ent', split.stay, a, `${inReport} entries are in the report of ${b.date}`); await writeSlice(tx, 'rev', rev, a, `${inReport} entries are in the report of ${b.date}`);
      }
      const result = { date: b.date, file: b.file, at: new Date().toISOString(), by: a.name || '', added: m.add.length, updated: m.update.length, same: m.same.length, removed: drop.length, missing: m.gone.length - drop.length, inReport };
      await writeSlice(tx, 'rep', result, a, `${b.file}: ${result.added} new, ${result.updated} updated, ${result.removed} removed`);
      return result;
    });
  }
}
