import { jobKey } from '../management/management.rules';
import type { PrismaService } from '../prisma.service';
import { doneShare, floorLeft, Work } from './actuals.rules';

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
type Kg = { all: number; own: number; left: number; outLeft: number };

type Row = { job: string; kg: number; made: number; own: boolean };
/** Every line of the knitting plan: its job, the kg to knit, the kg knitted, and whether our own factory knits it. */
async function knitRows(prisma: PrismaService): Promise<Row[]> {
  const [knit, knitted] = await Promise.all([prisma.knitLine.findMany({ select: { id: true, jobCode: true, mode: true, stage: true, finalKg: true, orderKg: true, openingKnitKg: true } }), prisma.knitProduction.groupBy({ by: ['knitLineId'], _sum: { knittedKg: true } })]), kg = new Map(knitted.map((k) => [k.knitLineId, n(k._sum.knittedKg)]));
  return knit.map((l) => ({ job: l.jobCode, kg: l.stage === 'ACTIVE' && l.finalKg != null ? n(l.finalKg) : n(l.orderKg), made: n(l.openingKnitKg) + (kg.get(l.id) || 0), own: l.mode === 'IN_HOUSE' }));
}
/** Kg to knit and kg knitted of every job in the knitting plan. A colour knitted above its need does not fill another. */
export async function knitByJob(prisma: PrismaService) {
  const out = new Map<string, { need: number; made: number }>();
  for (const r of await knitRows(prisma)) if (r.kg > 0) { const k = jobKey(r.job), x = out.get(k) || { need: 0, made: 0 }; x.need += r.kg; x.made += Math.min(r.kg, Math.max(0, r.made)); out.set(k, x); }
  return out;
}

/** What every job still has to do in each section, and which part of its fabric is knitted and dyed in our own factory. */
export async function openWork(prisma: PrismaService, styles: { id: string; quantity: number; jobNo: string }[]): Promise<Map<string, Work>> {
  const [knit, dye, slice, pieces] = await Promise.all([
    knitRows(prisma),
    prisma.dyeingLine.findMany({ select: { id: true, data: true } }), prisma.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }), prisma.productionEntry.groupBy({ by: ['styleId', 'process'], _sum: { qty: true } }),
  ]);
  const put = (by: Map<string, Kg>, job: string, kg: number, made: number, own: boolean) => { if (!(kg > 0)) return; const k = jobKey(job), x = by.get(k) || { all: 0, own: 0, left: 0, outLeft: 0 }, open = made < kg * doneShare() ? kg - Math.max(0, made) : 0; x.all += kg; if (own) { x.own += kg; x.left += open; } else x.outLeft += open; by.set(k, x); };
  const K = new Map<string, Kg>(), D = new Map<string, Kg>(), ent = (slice?.data || {}) as Record<string, any[]>;
  for (const l of knit) put(K, l.job, l.kg, l.made, l.own);
  for (const { id, data } of dye) { const x = data as any; if ('it' in x) continue; put(D, String(x.j || ''), n(x.rb) + n(x.rl) + n(x.rs) || n(x.rt), n(x.vt) + (ent[id] || []).reduce((a, e) => a + (e.t === 'dlv' ? n(e.q) : 0), 0), !x.df || x.df === 'NFL'); }
  const made = new Map<string, Record<string, number>>(); for (const p of pieces) made.set(p.styleId, { ...made.get(p.styleId), [p.process]: p._sum.qty || 0 });
  return new Map(styles.map((s) => {
    const left = floorLeft(s.quantity, made.get(s.id) || {}), kg = (by: Map<string, Kg>) => { const x = by.get(jobKey(s.jobNo)); return { own: x ? x.own / x.all : 1, left: left.cutting === 0 ? 0 : !x ? 1 : x.own ? x.left / x.own : 0, outLeft: left.cutting !== 0 && x && x.all > x.own ? x.outLeft / (x.all - x.own) : 0 }; };
    return [s.id, { knitting: kg(K), dyeing: kg(D), ...Object.fromEntries(Object.entries(left).map(([k, v]) => [k, { own: 1, left: v }])) }];
  }));
}
