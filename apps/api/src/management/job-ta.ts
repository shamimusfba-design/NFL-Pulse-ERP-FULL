import { loadActuals } from '../planning-records/actuals';
import type { PrismaService } from '../prisma.service';
import { orderOf } from '../yarn-knit/yk.data';
import { FabricShare, TaRow, taRows } from './job-history.rules';
import { jobKey } from './management.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const ends = (days: unknown[]) => { const l = days.filter(Boolean).map((d) => String(d).slice(0, 10)).sort(); return { start: l[0] || null, end: l.at(-1) || null }; };

/** Knitting and dyeing of one job from their own sheets: kg against the order, and the first and last day. */
async function fabricOf(prisma: PrismaService, jobNo: string): Promise<Partial<Record<string, FabricShare>>> {
  const key = jobKey(jobNo), like = { contains: key.split('#')[0], mode: 'insensitive' as const };
  const [knit, dye, ent] = await Promise.all([
    prisma.knitLine.findMany({ where: { jobCode: like }, select: { jobCode: true, stage: true, orderKg: true, finalKg: true, openingKnitKg: true, production: { select: { date: true, knittedKg: true } } } }),
    prisma.dyeingLine.findMany({ where: { jobNo: like }, select: { id: true, jobNo: true, data: true } }), prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }),
  ]);
  const out: Partial<Record<string, FabricShare>> = {}, lines = knit.filter((l) => jobKey(l.jobCode) === key), made = lines.flatMap((l) => l.production), need = lines.reduce((a, l) => a + orderOf(l), 0);
  if (need > 0) out.knitting = { pct: Math.min(100, Math.floor((lines.reduce((a, l) => a + n(l.openingKnitKg), made.reduce((a, p) => a + n(p.knittedKg), 0)) / need) * 100)), ...ends(made.filter((p) => n(p.knittedKg) > 0).map((p) => p.date.toISOString())) };
  // The share of dyeing is the fabric that reached cutting (loadActuals); here only its days: dyed, sent back by a sub-contractor, delivered.
  const days = dye.filter((l) => jobKey(l.jobNo) === key).flatMap((l) => { const d = l.data as any; return [d.dd, d.rd, d.as, d.ae, ...(((ent?.data as any)?.[l.id] as any[]) || []).filter((e) => ['dye', 'drcv', 'dlv'].includes(e.t)).map((e) => e.d)]; });
  if (days.some(Boolean)) out.dyeing = { pct: null, ...ends(days) };
  return out;
}

/** The T&A of the styles of one job beside what the sections have entered. */
export async function taOfJob(prisma: PrismaService, jobNo: string, styles: { id: string; sourceMetadata: unknown }[], today: string): Promise<Map<string, TaRow[]>> {
  const [facts, fabric] = await Promise.all([loadActuals(prisma, styles.map((s) => s.id)), fabricOf(prisma, jobNo)]);
  return new Map(styles.map((s) => { const f = facts.get(s.id); return [s.id, taRows((s.sourceMetadata as any)?.planning, f?.actuals || {}, today, f?.shares, fabric)]; }));
}
