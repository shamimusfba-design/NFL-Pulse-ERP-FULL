import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { Actor, audit, toJson } from '../merch/merch.common';
import { withProcesses } from '../merch/tna.link';
import type { PrismaService } from '../prisma.service';
import { styleFacts } from '../planning.rules';
import { listValues } from '../settings/lists';
import { describe, garmentOf, itemOf, ITEMS, PARTS, PartRow, partsOf, PROCESSES, readParts, TYPES, typeOf, withMarked } from './parts.rules';

class PartDto {
  @IsIn(['PRINT', 'EMB']) kind!: 'PRINT' | 'EMB';
  @IsString() @MaxLength(60) part!: string;
  @IsString() @MaxLength(60) type!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) clr?: number;
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) colors!: string[];
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) pcs?: number;
}
export class PartsDto {
  @IsString() @MaxLength(60) item!: string;
  @IsString() @MaxLength(300) desc!: string;
  @IsArray() @ArrayMaxSize(400) @ValidateNested({ each: true }) @Type(() => PartDto) rows!: PartDto[];
  /** the processes of the job; left out: they stay as they are */ @IsOptional() @IsArray() @IsIn(PROCESSES.map(([k]) => k), { each: true }) processes?: string[];
}

type Db = Pick<Prisma.TransactionClient, 'referenceValue'>;
/** The words of the drop-downs, as Settings > Lists has them. */
async function wordsOf(db: Db) {
  const own = await db.referenceValue.findMany({ where: { category: { in: ['GARMENT_PART', 'PRINT_TYPE', 'EMB_TYPE'] } }, select: { category: true, value: true, active: true } }), list = (c: string) => listValues(c, own.filter((r) => r.category === c));
  return { items: ITEMS, parts: list('GARMENT_PART'), types: { PRINT: list('PRINT_TYPE'), EMB: list('EMB_TYPE') } };
}

/** The processes of a job: what Planning chose, else what the order, the CAD and the fabric order sheet say. */
function processesOf(s: any): string[] {
  const sheet = (s.merchSteps || []).find((x: any) => x.step === 'FABRIC_SHEET')?.data?.finishing, f = styleFacts(sheet && !s.sourceMetadata?.planning?.fabricProcesses ? { ...s, sourceMetadata: withProcesses(s.sourceMetadata || {}, null, sheet) } : s), own: string[] = f.sm.planning?.fabricProcesses || [];
  const on: Record<string, boolean> = { YD: f.yarnDyeingApplicable, AOP: f.finish.aop, BRUSH: f.finish.brush, PEACH: f.finish.peach, SINGEING: own.includes('SINGEING'), STONE: f.stoneApplicable, WASH: f.washApplicable };
  return PROCESSES.flatMap(([k]) => (on[k] ? [k] : []));
}

/** Item, description, and the print and embroidery by part of every job. Before Planning has saved them, what the reports say is proposed. */
export async function loadParts(db: PrismaService, styleId?: string) {
  const [words, styles] = await Promise.all([wordsOf(db), db.style.findMany({ where: styleId ? { id: styleId } : {}, select: { id: true, itemDescription: true, planningItemDesc: true, printEmbType: true, printEmbDesc: true, sourceMetadata: true, quantity: true, ...(styleId ? { merchSteps: { select: { step: true, data: true } } } : {}), breakdowns: { select: { color: true, qty: true }, orderBy: { color: 'asc' } } } })]);
  return {
    words, jobs: styles.map((s) => {
      const meta = (s.sourceMetadata || {}) as any, saved = garmentOf(meta), qty: Record<string, number> = {}, colors = (s.breakdowns.forEach((b) => { qty[b.color] = (qty[b.color] || 0) + b.qty; }), Object.keys(qty)), desc = s.planningItemDesc || s.itemDescription || '', from = meta.factoryFiles || {};
      return {
        id: s.id, ...(styleId ? { processes: processesOf(s) } : {}), item: saved?.item || itemOf(meta.item, desc), desc, type: s.printEmbType, colors, ...(styleId ? { qty } : {}), saved: !!saved, by: saved?.by || null, at: saved?.at || null,
        /** what Planning typed in its report */ text: saved ? '' : s.printEmbDesc || '',
        rows: saved ? saved.rows : s.printEmbType === 'None' ? [] : withMarked(readParts(s.printEmbDesc || '', { PRINT: partsOf(from.printPos), EMB: partsOf(from.embPos) }, colors), s.printEmbType),
      };
    }),
  };
}

export async function saveParts(tx: Prisma.TransactionClient, a: Actor, styleId: string, dto: PartsDto) {
  await tx.$queryRaw`SELECT id FROM "Style" WHERE id = ${styleId} FOR UPDATE`;
  const s = await tx.style.findUnique({ where: { id: styleId }, include: { breakdowns: { select: { color: true } } } }); if (!s) throw new NotFoundException('Job not found');
  const words = await wordsOf(tx), colours = new Set(s.breakdowns.map((b) => b.color)), meta = (s.sourceMetadata || {}) as any, before = garmentOf(meta);
  if (!words.items.includes(dto.item)) throw new BadRequestException('Choose the item');
  const old = (r: PartDto, k: 'part' | 'type') => before?.rows.some((x) => x.kind === r.kind && x[k] === r[k]); // a word that was switched off since stays valid on its job, and the T&A report may still propose a built-in one
  const rows: PartRow[] = [];
  for (const [i, r] of dto.rows.entries()) {
    if (!words.parts.includes(r.part) && !PARTS.includes(r.part) && !old(r, 'part')) throw new BadRequestException(`Row ${i + 1}: choose the part`);
    if (!words.types[r.kind].includes(r.type) && !TYPES[r.kind].includes(r.type) && !old(r, 'type')) throw new BadRequestException(`Row ${i + 1}: choose the type`);
    const strange = r.colors.find((c) => !colours.has(c)); if (strange) throw new BadRequestException(`Row ${i + 1}: the job has no colour ${strange}`);
    // Two rows that read the same are two prints on one part: both stay.
    rows.push({ kind: r.kind, part: r.part, type: r.type, clr: r.clr || null, colors: new Set(r.colors).size === colours.size ? [] : [...new Set(r.colors)], note: (r.note || '').trim(), ...(r.pcs ? { pcs: r.pcs } : {}) });
  }
  const garment = { item: dto.item, rows, by: a.name, at: new Date().toISOString() }, type = typeOf(rows), on = meta.planning?.applicableProcesses;
  const list = dto.processes && [...new Set(dto.processes)], fabric = list?.filter((p) => ['AOP', 'BRUSH', 'PEACH', 'SINGEING'].includes(p));
  const chosen = list && { yarnDyeing: list.includes('YD'), aop: fabric!.some((p) => p !== 'SINGEING'), stone: list.includes('STONE'), wash: list.includes('WASH') };
  const planning = on || list ? { planning: { ...meta.planning, ...(fabric ? { fabricProcesses: fabric } : {}), applicableProcesses: { ...on, ...chosen, printing: type.includes('Print'), embroidery: type.includes('Emb') } } } : {};
  const after = await tx.style.update({ where: { id: styleId }, data: { planningItemDesc: dto.desc.trim() || s.planningItemDesc, printEmbType: type, printEmbDesc: describe(rows) || null, sourceMetadata: toJson({ ...meta, ...planning, garment }) } });
  await audit(tx, a, 'GARMENT_PARTS_SAVED', 'STYLE', styleId, { item: before?.item, desc: s.planningItemDesc, printEmbType: s.printEmbType, printEmb: s.printEmbDesc }, { item: dto.item, desc: after.planningItemDesc, printEmbType: type, printEmb: after.printEmbDesc });
  return { printEmbType: type, printEmbDesc: after.printEmbDesc };
}
