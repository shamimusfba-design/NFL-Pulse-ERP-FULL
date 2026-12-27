import { loadActuals } from '../planning-records/actuals';
import type { PrismaService } from '../prisma.service';
import { orderOf } from '../yarn-knit/yk.data';
import { FabricShare, TaRow, taRows, trimsNote } from './job-history.rules';
import { jobKey } from './management.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const ends = (days: unknown[]) => { const l = days.filter(Boolean).map((d) => String(d).slice(0, 10)).sort(); return { start: l[0] || null, end: l.at(-1) || null }; };

type KnitRow = { jobCode: string; stage: any; orderKg: any; finalKg: any; openingKnitKg: any; production: { date: Date; knittedKg: any }[] };
type DyeRow = { id: string; jobNo: string; data: unknown };
const KNIT = { jobCode: true, stage: true, orderKg: true, finalKg: true, openingKnitKg: true, production: { select: { date: true, knittedKg: true } } } as const, DYE = { id: true, jobNo: true, data: true } as const;
/** Knitting and dyeing of one job from the lines of their own sheets: kg against the order, and the first and last day. */
function shares(lines: KnitRow[], own: DyeRow[], ent: any): Partial<Record<string, FabricShare>> {
  const out: Partial<Record<string, FabricShare>> = {}, made = lines.flatMap((l) => l.production), need = lines.reduce((a, l) => a + orderOf(l as any), 0), knitted = lines.reduce((a, l) => a + n(l.openingKnitKg), made.reduce((a, p) => a + n(p.knittedKg), 0));
  if (need > 0) out.knitting = { pct: Math.min(100, Math.floor((knitted / need) * 100)), qty: { need: Math.round(need), made: Math.round(knitted), unit: 'kg' }, ...ends(made.filter((p) => n(p.knittedKg) > 0).map((p) => p.date.toISOString())) };
  // The share of dyeing is the fabric that reached cutting (loadActuals); here only its days: dyed, sent back by a sub-contractor, delivered.
  const entries = (id: string) => (ent?.[id] as any[]) || [], days = own.flatMap((l) => { const d = l.data as any; return [d.dd, d.rd, d.as, d.ae, ...entries(l.id).filter((e) => ['dye', 'drcv', 'dlv'].includes(e.t)).map((e) => e.d)]; });
  // Kg as in fabricByJob of the management pages; collars and cuffs are counted in pieces and left out.
  const cloth = own.filter((l) => !('it' in (l.data as any))), asked = cloth.reduce((a, l) => { const d = l.data as any; return a + (n(d.rb) + n(d.rl) + n(d.rs) || n(d.rt)); }, 0), sent = cloth.reduce((a, l) => a + n((l.data as any).vt) + entries(l.id).filter((e) => e.t === 'dlv').reduce((x, e) => x + n(e.q), 0), 0);
  if (asked > 0 || days.some(Boolean)) out.dyeing = { pct: null, ...ends(days), ...(asked > 0 && { qty: { need: Math.round(asked), made: Math.round(sent), unit: 'kg' as const } }) };
  return out;
}
async function fabricOf(prisma: PrismaService, jobNo: string): Promise<Partial<Record<string, FabricShare>>> {
  const key = jobKey(jobNo), like = { contains: key.split('#')[0], mode: 'insensitive' as const };
  const [knit, dye, ent] = await Promise.all([prisma.knitLine.findMany({ where: { jobCode: like }, select: KNIT }), prisma.dyeingLine.findMany({ where: { jobNo: like }, select: DYE }), prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } })]);
  return shares(knit.filter((l) => jobKey(l.jobCode) === key), dye.filter((l) => jobKey(l.jobNo) === key), ent?.data);
}
/** The same for every job at once, for the lists: ask with the job number. */
export async function fabricOfAll(prisma: PrismaService): Promise<(jobNo: string) => Partial<Record<string, FabricShare>>> {
  const [knit, dye, ent] = await Promise.all([prisma.knitLine.findMany({ select: KNIT }), prisma.dyeingLine.findMany({ select: DYE }), prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } })]);
  const k = new Map<string, KnitRow[]>(), d = new Map<string, DyeRow[]>();
  for (const l of knit) { const key = jobKey(l.jobCode); k.set(key, [...(k.get(key) || []), l]); }
  for (const l of dye) { const key = jobKey(l.jobNo); d.set(key, [...(d.get(key) || []), l]); }
  return (jobNo) => { const key = jobKey(jobNo); return k.has(key) || d.has(key) ? shares(k.get(key) || [], d.get(key) || [], ent?.data) : {}; };
}
/** What the sections entered for one style, with the trims status of the reports taken in: a job whose trims the reports call complete has them in house. */
export function actualsWithTrims(f: { actuals: any; trims?: any } | undefined, meta: any) {
  const trims = trimsNote(f?.trims || null, meta?.sectionData?.trims?.status);
  return { trims, actuals: trims.done && !f?.actuals.trims?.done ? { ...f?.actuals, trims: { ...f?.actuals.trims, done: true } } : f?.actuals || {} };
}

/** The T&A of the styles of one job beside what the sections have entered. */
export async function taOfJob(prisma: PrismaService, jobNo: string, styles: { id: string; sourceMetadata: unknown }[], today: string): Promise<Map<string, TaRow[]>> {
  const ids = styles.map((s) => s.id);
  const [facts, fabric, audits] = await Promise.all([
    loadActuals(prisma, ids), fabricOf(prisma, jobNo), prisma.qualityCheck.findMany({ where: { styleId: { in: ids }, checkType: 'AUDIT', voidedAt: null, result: { not: null } }, orderBy: [{ checkDate: 'asc' }, { createdAt: 'asc' }], select: { styleId: true, result: true } }),
  ]);
  const last = new Map(audits.map((a) => [a.styleId, a.result]));
  return new Map(styles.map((s) => {
    const f = facts.get(s.id), m = (s.sourceMetadata || {}) as any, { trims, actuals } = actualsWithTrims(f, m);
    const notes = { trims: trims.text, file: /^po sheet due/i.test(m.merchandisingFollowUp?.presentStatus || '') ? 'Po Sheet Due' : null, final: last.get(s.id) === 'FAIL' ? 'Inspection Fail' : null };
    return [s.id, taRows(m.planning, actuals, today, f?.shares, fabric, f?.pieces, notes)];
  }));
}
