import { NotFoundException } from '@nestjs/common';
import { colourQty } from '../planning-approvals/pa.rules';
import { fabricLoss, greigeKg } from '../fabric-loss';
import { jobKey } from '../management/management.rules';
import { estimateKgPerPiece } from '../planning.rules';
import { finishFabricKg } from '../merch/merch.rules';
import { PrismaService } from '../prisma.service';
import { Fabric, Program, shares, Suggestion, suggestYarn, yarnsOf } from './yarn-suggest';
import { n, r2 } from './yk.rules';

type Row = Fabric & { part: string; /** greige kg = yarn to buy */ kg: number | null; suggestion: Suggestion | null };
/** `from`: where the fabrics come from. PROGRAM: knitting has the count already. `estimate`: the kg are the usual fabric per piece, no consumption is known yet. */
export type YarnOfOrder = { from: 'PROGRAM' | 'CAD' | 'PO' | 'SAMPLE' | 'NONE'; estimate: boolean; rows: Row[]; lines: { countCode: string; kg: number | null }[] };

export async function suggestFor(prisma: PrismaService, q: { styleId?: string; sampleId?: string; qty?: number; /** typed by the merchandiser, where the order does not say it */ fabric?: string; composition?: string; gsm?: string }): Promise<YarnOfOrder> {
  const [style, sample, counts] = await Promise.all([
    q.styleId ? prisma.style.findUnique({ where: { id: q.styleId }, include: { order: { include: { buyer: true } }, breakdowns: true, merchSteps: { where: { step: { in: ['CAD', 'FABRIC_SHEET'] } } } } }) : null,
    q.sampleId ? prisma.sampleStyle.findUnique({ where: { id: q.sampleId }, include: { buyer: true, sheets: { orderBy: { createdAt: 'desc' } } } }) : null, prisma.yarnCount.findMany({ select: { code: true } }),
  ]);
  if (!style && !sample && !q.fabric) throw new NotFoundException('Style not found');
  const codes = counts.map((c) => c.code), all = await prisma.knitLine.findMany({ select: { jobCode: true, fabric: true, gsm: true, yarnCount: true, countType: true, orderKg: true, finalKg: true, stage: true, part: true } });
  const own = style ? all.filter((l) => jobKey(l.jobCode) === jobKey(style.order.jobNo)) : [];
  const done = (from: YarnOfOrder['from'], estimate: boolean, rows: Row[]): YarnOfOrder => ({ from: rows.length ? from : 'NONE', estimate, rows, lines: linesOf(rows) });

  // The program is there: its count is no suggestion.
  if (own.length && own.some((l) => l.countType || l.yarnCount)) {
    const by = new Map<string, Row>();
    for (const l of own) {
      const k = [l.fabric, l.gsm, l.yarnCount].join('|'), kg = l.stage === 'ACTIVE' && l.finalKg != null ? n(l.finalKg) : n(l.orderKg), had = by.get(k); if (had) { had.kg = r2((had.kg || 0) + kg); continue; }
      const yarns = yarnsOf(l.yarnCount, l.countType, codes); by.set(k, { part: l.part || '', fabric: l.fabric, gsm: l.gsm, kg, suggestion: yarns.length ? { yarns: shares(yarns), from: 'FACTORY', jobs: 0, same: 0, other: null } : null });
    }
    return done('PROGRAM', false, [...by.values()]);
  }
  const programs: Program[] = all.filter((l) => l.yarnCount).map((l) => ({ job: l.jobCode, fabric: l.fabric, gsm: l.gsm, yarn: l.yarnCount, code: l.countType }));
  const row = (part: string, f: Fabric, kg: number | null): Row => ({ part, ...f, kg, suggestion: suggestYarn(f, programs, codes) }), greige = (f: Fabric, part: string, kg: number, colour?: string) => greigeKg(kg, fabricLoss({ fabric: f.fabric, composition: f.composition, part, colour, colourKg: kg }).pct);
  if (q.fabric) { const f = { fabric: q.fabric, composition: q.composition || null, gsm: q.gsm || null }, pcs = q.qty || style?.quantity || sample?.decisionQty || 0; return done('SAMPLE', true, [row('', f, pcs ? greige(f, 'Body', pcs * estimateKgPerPiece(style || { buyerName: sample?.buyer.name, itemDescription: sample?.styleName })) : null)]); }
  if (style) {
    const step = (s: string) => (style.merchSteps.find((m) => m.step === s && (s !== 'CAD' || m.status === 'DONE'))?.data || {}) as any, colours = colourQty(style.breakdowns), parts = (step('CAD').parts || []) as any[], sheetKg = n(step('FABRIC_SHEET').greyKg);
    if (parts.length) {
      const rows = parts.map((p) => { const f = { fabric: p.fabric || p.part, composition: p.comp || null, gsm: p.gsm || null }, own = colours.length ? colours : [{ colour: '', qty: style.quantity }], total = own.reduce((a, c) => a + c.qty, 0) || 1; return row(p.part, f, own.reduce((a, c) => { const kg = finishFabricKg([p], (style.quantity * c.qty) / total, [c]); return !p.colors?.length || p.colors.some((x: string) => x.toUpperCase() === c.colour.toUpperCase()) ? a + (kg ? greige(f, p.part, kg, c.colour) : 0) : a; }, 0)); });
      // The fabric order sheet has the last word on the kg of the job.
      const sum = rows.reduce((a, r) => a + (r.kg || 0), 0); if (sheetKg && sum) for (const r of rows) r.kg = r2(((r.kg || 0) * sheetKg) / sum);
      return done('CAD', false, rows);
    }
    const sheet = ((style.sourceMetadata || {}) as any).sheet?.fabrics as any[] | undefined, kg = style.quantity * estimateKgPerPiece(style);
    if (sheet?.length) return done('PO', true, sheet.map((s, i) => { const f = { fabric: s.fabric || s.part || '', composition: s.composition || null, gsm: s.gsm || null }; return row(s.part || '', f, i ? null : greige(f, 'Body', kg)); }));
    return { ...done('NONE', true, []), lines: [{ countCode: '', kg: Math.ceil(greigeKg(kg, fabricLoss({ fabric: 'cotton' }).pct)) }] };
  }
  const cloth = (sample!.sheets.find((s) => Array.isArray(s.fabric) && (s.fabric as any[]).length)?.fabric || []) as any[], kg = (q.qty || sample!.decisionQty || 0) * estimateKgPerPiece({ buyerName: sample!.buyer.name, itemDescription: sample!.styleName });
  return done('SAMPLE', true, cloth.map((c, i) => { const f = clothOf(c); return row(String(c?.[0] || ''), f, i || !kg ? null : greige(f, 'Body', kg)); }));
}
/** A line of the sample order sheet: part, fabric, knit kg, dye kg. GSM and composition stand in the text of the fabric, where the merchandiser wrote them. */
export function clothOf(c: any): Fabric {
  const text = String(c?.[1] || c?.[0] || '').trim(); return { fabric: text, composition: /%|cotton|visc|poly|modal/i.test(text) ? text : null, gsm: text.match(/(\d{2,3})\s*(?:gsm|g\/m)/i)?.[1] || null };
}
/** One line per count. A yarn whose share is not known has no kg: the merchandiser writes it. */
export function linesOf(rows: Pick<Row, 'kg' | 'suggestion'>[]) {
  const out = new Map<string, number | null>();
  for (const r of rows) for (const y of r.suggestion?.yarns || []) { const kg = r.kg && y.pct !== null ? (r.kg * y.pct) / 100 : null, had = out.get(y.code); out.set(y.code, had === undefined ? kg : had === null || kg === null ? null : had + kg); }
  return [...out].map(([countCode, kg]) => ({ countCode, kg: kg === null ? null : Math.ceil(kg - 1e-9) }));
}
