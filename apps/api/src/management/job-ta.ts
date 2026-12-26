import { loadActuals } from '../planning-records/actuals';
import type { PrismaService } from '../prisma.service';
import { orderOf } from '../yarn-knit/yk.data';
import { FabricShare, TaRow, taRows, trimsNote } from './job-history.rules';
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
  const out: Partial<Record<string, FabricShare>> = {}, lines = knit.filter((l) => jobKey(l.jobCode) === key), made = lines.flatMap((l) => l.production), need = lines.reduce((a, l) => a + orderOf(l), 0), knitted = lines.reduce((a, l) => a + n(l.openingKnitKg), made.reduce((a, p) => a + n(p.knittedKg), 0));
  if (need > 0) out.knitting = { pct: Math.min(100, Math.floor((knitted / need) * 100)), qty: { need: Math.round(need), made: Math.round(knitted), unit: 'kg' }, ...ends(made.filter((p) => n(p.knittedKg) > 0).map((p) => p.date.toISOString())) };
  // The share of dyeing is the fabric that reached cutting (loadActuals); here only its days: dyed, sent back by a sub-contractor, delivered.
  const own = dye.filter((l) => jobKey(l.jobNo) === key), entries = (id: string) => ((ent?.data as any)?.[id] as any[]) || [], days = own.flatMap((l) => { const d = l.data as any; return [d.dd, d.rd, d.as, d.ae, ...entries(l.id).filter((e) => ['dye', 'drcv', 'dlv'].includes(e.t)).map((e) => e.d)]; });
  // Kg as in fabricByJob of the management pages; collars and cuffs are counted in pieces and left out.
  const cloth = own.filter((l) => !('it' in (l.data as any))), asked = cloth.reduce((a, l) => { const d = l.data as any; return a + (n(d.rb) + n(d.rl) + n(d.rs) || n(d.rt)); }, 0), sent = cloth.reduce((a, l) => a + n((l.data as any).vt) + entries(l.id).filter((e) => e.t === 'dlv').reduce((x, e) => x + n(e.q), 0), 0);
  if (asked > 0 || days.some(Boolean)) out.dyeing = { pct: null, ...ends(days), ...(asked > 0 && { qty: { need: Math.round(asked), made: Math.round(sent), unit: 'kg' as const } }) };
  return out;
}

/** The T&A of the styles of one job beside what the sections have entered. */
export async function taOfJob(prisma: PrismaService, jobNo: string, styles: { id: string; sourceMetadata: unknown }[], today: string): Promise<Map<string, TaRow[]>> {
  const ids = styles.map((s) => s.id);
  const [facts, fabric, audits] = await Promise.all([
    loadActuals(prisma, ids), fabricOf(prisma, jobNo), prisma.qualityCheck.findMany({ where: { styleId: { in: ids }, checkType: 'AUDIT', voidedAt: null, result: { not: null } }, orderBy: [{ checkDate: 'asc' }, { createdAt: 'asc' }], select: { styleId: true, result: true } }),
  ]);
  const last = new Map(audits.map((a) => [a.styleId, a.result]));
  return new Map(styles.map((s) => {
    const f = facts.get(s.id), m = (s.sourceMetadata || {}) as any, trims = trimsNote(f?.trims || null, m.sectionData?.trims?.status), actuals = trims.done && !f?.actuals.trims?.done ? { ...f?.actuals, trims: { ...f?.actuals.trims, done: true } } : f?.actuals || {};
    const notes = { trims: trims.text, file: /^po sheet due/i.test(m.merchandisingFollowUp?.presentStatus || '') ? 'Po Sheet Due' : null, final: last.get(s.id) === 'FAIL' ? 'Inspection Fail' : null };
    return [s.id, taRows(m.planning, actuals, today, f?.shares, fabric, f?.pieces, notes)];
  }));
}
