/** Sample knitting and dyeing by line of the factory's own sheet (pure rules). Covered by fabric.rules.spec.ts. */
import { isDate } from './schedule.rules';
import { typeText } from './schedule.sheet';

export const FABRIC_DATES = ['receivedOn', 'knitStart', 'knitEnd', 'knitClosedOn', 'dyedOn', 'dyeStart', 'dyeEnd', 'deliveredOn'] as const;
export type FabricDate = (typeof FABRIC_DATES)[number];
export type FabricInput = Partial<Record<FabricDate, string | null>> & { buyer: string; sampleType?: string | null; coll?: string | null; styleNo: string; process?: string | null; colour: string; fabric?: string | null; gsm?: string | null; orderKg?: number | null; knitKg?: number; challan?: string | null; batch?: string | null; deliveredKg?: number; aopEnd?: string | null; remarks?: string | null; merchandiser?: string | null; slot?: string | null; texts?: Partial<Record<FabricDate, string>> | null };
/** What each section writes; order, type and remarks belong to both. */
const BOTH = ['remarks', 'orderKg'] as const;
export const KNIT_FIELDS = ['knitKg', 'knitStart', 'knitEnd', 'challan', 'knitClosedOn', ...BOTH] as const, DYE_FIELDS = ['batch', 'dyedOn', 'deliveredKg', 'dyeStart', 'dyeEnd', 'aopEnd', 'deliveredOn', ...BOTH] as const;
export const KNIT_ROLES = ['KNITTING', 'KNIT_PLANNER', 'KNIT_REPORTER', 'KNIT_INCHARGE', 'SAMPLE'], DYE_ROLES = ['DYEING', 'DYEING_PLANNER', 'FABRIC_FINISHING', 'SAMPLE'];

const flat = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' '), text = (v: unknown, max: number) => flat(v).slice(0, max) || null, word = (v: unknown) => flat(v).toUpperCase();
export const sampleGroup = (type: unknown) => (/\bPPS?\b/i.test(flat(type)) ? 'PP' : /^SMS\b/i.test(flat(type)) ? 'SMS' : 'OTHER');
/** The sample a line is made for. The report of the sample room and the sheet of knitting and dyeing meet here. */
export const matchKey = (styleNo: string, group: string, colour: string, round = 1) => [word(styleNo), group === 'SMS' || group === 'PP' ? group : 'OTHER', word(colour), ...(round > 1 ? [`R${round}`] : [])].join('|');

export type FabricFigures = { orderKg: number | null; knitKg: number; deliveredKg: number; batch: string | null; dyedOn: string | null; knitClosedOn: string | null; deliveredOn: string | null; remarks: string | null; texts?: Partial<Record<FabricDate, string>> | null };
export const isCancelled = (l: Pick<FabricFigures, 'batch' | 'remarks'>) => /^cancel/i.test(l.batch || '') || /^cancel/i.test(l.remarks || '');
const two = (v: number) => Math.round(v * 100) / 100;
/** Balances as in the sheet: both against the order quantity. The sheet has no dyed kg: what was knitted counts as dyed once a dyeing day, a dyeing factory or stock stands there. */
export function fabricState(l: FabricFigures, /** part of the order that counts as all of it, for the steps */ share = 1) {
  const gone = isCancelled(l), need = l.orderKg || 0, dyed = l.dyedOn || l.texts?.dyedOn || /stock/i.test(l.batch || '') ? Math.max(l.knitKg, l.deliveredKg) : l.deliveredKg;
  const knitDone = need ? l.knitKg >= need * share : !!(l.knitClosedOn || l.texts?.knitClosedOn || l.deliveredOn), delivered = need ? l.deliveredKg >= need * share : !!(l.deliveredOn || l.texts?.deliveredOn);
  return { cancelled: gone, dyed, knitLeft: gone ? 0 : Math.max(0, two(need - l.knitKg)), dyeLeft: gone ? 0 : Math.max(0, two(need - dyed)), deliverLeft: gone ? 0 : Math.max(0, two(need - l.deliveredKg)), knitDone: gone || knitDone, dyeDone: gone || delivered || (need > 0 && dyed >= need), delivered: gone || delivered };
}

/** Cleans the lines of one month of the sheet and gives each a key that stays the same when it is imported again. */
export function fabricLines(rows: FabricInput[]) {
  const errors: string[] = [], seen = new Map<string, number>(), kg = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) && n > 0 ? two(n) : 0; };
  const lines = rows.map((r, i) => {
    const buyer = text(r.buyer, 80), styleNo = text(r.styleNo, 120), colour = text(r.colour, 120), sampleType = typeText(r.sampleType).slice(0, 60) || null, process = text(r.process, 60), fabric = text(r.fabric, 120), gsm = text(r.gsm, 40), coll = text(r.coll, 40), orderKg = kg(r.orderKg) || null, knitKg = kg(r.knitKg), deliveredKg = kg(r.deliveredKg);
    const problem = !buyer ? 'buyer is missing' : !styleNo ? 'style is missing' : !colour ? 'colour is missing' : ''; if (problem) errors.push(`Line ${i + 1}: ${problem}`);
    const base = [sampleType, styleNo, coll, process, colour, fabric, gsm].map(word).join('|'), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const days = Object.fromEntries(FABRIC_DATES.map((k) => [k, isDate(r[k]) ? new Date(`${r[k]}T00:00:00.000Z`) : null])) as Record<FabricDate, Date | null>, texts = Object.fromEntries(FABRIC_DATES.flatMap((k) => { const v = text(r.texts?.[k], 60); return v ? [[k, v]] : []; }));
    return { rowKey: `${base}|${n}`, seq: i, buyer: buyer || '', sampleType, coll, styleNo: styleNo || '', process, colour: colour || '', fabric, gsm, orderKg, knitKg, challan: text(r.challan, 60), batch: text(r.batch, 60), deliveredKg, aopEnd: text(r.aopEnd, 60), remarks: text(r.remarks, 300), merchandiser: text(r.merchandiser, 80), slot: text(r.slot, 20), ...days, texts: Object.keys(texts).length ? texts : null, matchKey: matchKey(styleNo || '', sampleGroup(sampleType), colour || '') };
  });
  return { lines, errors };
}

/** Why a change cannot be right, or ''. `l` is the line as it will be. */
export function fabricProblem(l: FabricFigures & Partial<Record<FabricDate, string | null>>, today: string): string {
  if (!(l.knitKg >= 0 && l.knitKg <= 100_000 && l.deliveredKg >= 0 && l.deliveredKg <= 100_000)) return 'the quantity is not valid';
  if (l.deliveredKg > l.knitKg) return 'more is delivered than knitted';
  for (const k of FABRIC_DATES) if (l[k] && !isDate(l[k])) return 'a date is not valid';
  for (const k of ['knitClosedOn', 'dyedOn', 'deliveredOn'] as const) if (l[k] && l[k]! > today) return 'a day of finished work cannot be in the future';
  for (const [s, e] of [['knitStart', 'knitEnd'], ['dyeStart', 'dyeEnd']] as const) if (l[s] && l[e] && l[e]! < l[s]!) return 'the T&A end is before its start';
  return '';
}

type Days = Partial<Record<FabricDate, string | null>>;
export type ClothLine = FabricFigures & Days & { fabric: string | null; matchKey: string; month: string; changed: string };
/** All fabrics of one colour of a sample together. A step has a day once every fabric is through it. */
export function clothOf(lines: ClothLine[], share: number) {
  const live = lines.filter((l) => !isCancelled(l)); if (!live.length) return undefined;
  const all = live.map((l) => ({ l, s: fabricState(l, share) })), kg = all.filter((x) => x.l.orderKg), count = kg.length ? kg : all, // tapes and collars without kg mostly get no closing day in the sheet: they hold nothing up
    sum = (f: (x: (typeof all)[number]) => number) => two(all.reduce((t, x) => t + f(x), 0)), days = (k: FabricDate) => live.map((l) => l[k]).filter(Boolean).sort() as string[], words = (f: (l: ClothLine) => string | null) => [...new Set(live.map(f).filter(Boolean))].join(', ');
  const through = (k: 'knitDone' | 'dyeDone' | 'delivered', d: FabricDate) => (count.every((x) => x.s[k]) ? count.map(({ l }) => l[d] || l.changed).sort().at(-1)! : null);
  return { orderKg: sum((x) => x.l.orderKg || 0) || null, knitKg: sum((x) => x.l.knitKg), dyed: sum((x) => x.s.dyed), deliveredKg: sum((x) => x.l.deliveredKg), knitLeft: sum((x) => x.s.knitLeft), dyeLeft: sum((x) => x.s.dyeLeft), deliverLeft: sum((x) => x.s.deliverLeft), knitStart: days('knitStart')[0] || null, knitEnd: days('knitEnd').at(-1) || null, dyeStart: days('dyeStart')[0] || null, dyeEnd: days('dyeEnd').at(-1) || null, fabrics: words((l) => l.fabric), remarks: words((l) => l.remarks), knit: through('knitDone', 'knitClosedOn'), dye: through('dyeDone', 'dyedOn'), fabric: through('delivered', 'deliveredOn') };
}
export type Cloth = NonNullable<ReturnType<typeof clothOf>>;
/** The steps of Daily Work that knitting and dyeing have finished for every colour of a sample. */
export function clothSteps(cloths: (Cloth | undefined)[]): { knit?: string; dye?: string; fabric?: string } {
  return Object.fromEntries((['knit', 'dye', 'fabric'] as const).flatMap((k) => { const d = cloths.map((c) => c?.[k]); return d.length && d.every(Boolean) ? [[k, (d as string[]).sort().at(-1)!]] : []; }));
}

/** A line as the pages read it. Written out here and not taken from the database client: the web app is built without it. */
export type FabricView = Record<FabricDate, string | null> & {
  id: string; month: string; seq: number; buyer: string; sampleType: string | null; coll: string | null; styleNo: string; process: string | null; colour: string; fabric: string | null; gsm: string | null; orderKg: number | null; knitKg: number; challan: string | null; batch: string | null; deliveredKg: number; aopEnd: string | null;
  remarks: string | null; merchandiser: string | null; slot: string | null; texts: Partial<Record<FabricDate, string>> | null; matchKey: string; editedAt: Date | null; updatedByName: string | null; changed: string;
};
export type FabricSheet = { id: string; styleNo: string; buyer: string; type: string; group: string; round: number; coll: string | null; created: string; merchandiser: string | null; fabric: string[][] | null; tna: Record<string, { s?: string; e?: string } | undefined> | null; colors: { id: string; color: string; qty: number }[] };
/** The lines of a sample order sheet of the ERP: every fabric of it for every colour, the kg by the pieces of the colour. */
export function sheetLines(s: FabricSheet) {
  const all = s.colors.reduce((t, c) => t + c.qty, 0), num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; }, rows = (Array.isArray(s.fabric) ? s.fabric : []).filter((r) => flat(r?.[1]) || num(r?.[2]) || num(r?.[3]));
  return s.colors.flatMap((c) => (rows.length ? rows : [[]]).map((r, i) => ({
    rowKey: `sheet|${s.id}|${c.id}|${i}`, month: s.created.slice(0, 7), buyer: s.buyer, sampleType: s.type, coll: s.coll, styleNo: s.styleNo, colour: c.color, fabric: [flat(r[0]), flat(r[1])].filter(Boolean).join(', ') || null, gsm: [flat(r[4]), r[7] && r[7] !== 'kg' && all ? `${two((num(r[3] || r[2]) * c.qty) / all)} ${r[7]}` : ''].filter(Boolean).join(', ') || null, orderKg: all && (r[7] || 'kg') === 'kg' ? two(((num(r[3]) || num(r[2])) * c.qty) / all) || null : null, receivedOn: s.created,
    knitStart: s.tna?.Knitting?.s || null, knitEnd: s.tna?.Knitting?.e || null, dyeStart: s.tna?.Dyeing?.s || null, dyeEnd: s.tna?.Dyeing?.e || null, aopEnd: s.tna?.AOP?.e || null, merchandiser: s.merchandiser, matchKey: matchKey(s.styleNo, s.group, c.color, s.round),
  })));
}
