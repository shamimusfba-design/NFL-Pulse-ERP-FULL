/** Quality checks of every section from knitting to the final inspection (no database), so they can be unit-tested. */
export type Stage = 'FABRIC' | 'CUT_PANEL' | 'CUT_FEEDBACK' | 'PRINT' | 'EMB' | 'BUYER_IN_LINE' | 'LINE_AUDIT' | 'FINISHING' | 'PRE_FINAL' | 'PRINT_IN_LINE' | 'PRINT_AUDIT' | 'EMB_IN_LINE' | 'EMB_AUDIT' | 'SEW_EARLY' | 'FIN_EARLY' | 'PACKING';
/** Everything the quality centre counts: the section checks, and what other screens already keep. */
export type Kind = Stage | 'KNIT' | 'IN_LINE' | 'END_LINE' | 'FINAL';

/** The defects of the factory's end-line, audit and inspection reports, in their order. The first group is stitching. */
export const STITCHING = ['Broken stitch', 'Skip stitch', 'Open seam', 'Uncut thread', 'Part up down / uneven', 'Pleat', 'Button problem', 'Label missing / mistake', 'Chap tack missing', 'Number mistake / shading', 'Puckering / roping', 'Raw edge', 'Sewing rejection', 'Needle cut', 'Sewing others'];
export const GARMENT_OTHERS = ['Measurement problem', 'Fabric problem', 'Cutting problem', 'Print / emb problem', 'Dirty spot', 'Oil spot', 'Poor shape', 'Poor iron', 'Others'];
export const GARMENT_DEFECTS = [...STITCHING, ...GARMENT_OTHERS];
const PANEL = ['Hole', 'Lycra out', 'Line mark', 'Pen mark', 'Contamination & fly yarn', 'Needle breakage / drop', 'Oil spot', 'Patta', 'Knot', 'Slub', 'Thick & thin', 'Crease mark', 'Shading', 'Width variation', 'Dyeing colour spot', 'Roll joint', 'Print missing', 'Dirty stain', 'Big hole', 'GSM cut', 'Panel up down', 'Others'];
const FEEDBACK = ['Fabric fault', 'Fabric shading', 'Notch missing', 'Poor pattern shape', 'Dirty stain', 'Oil stain', 'Bundle mistake', 'Cutting sticker mistake', 'Measurement plus minus', 'Uneven cutting', 'Yarn contamination', 'Part up down', 'Print & embroidery problem', 'Others'];
const FABRIC = ['Hole', 'Lycra out', 'Needle line', 'Oil spot', 'Slub', 'Thick & thin', 'Patta', 'Crease mark', 'Shading', 'Width variation', 'GSM variation', 'Shrinkage', 'Dyeing colour spot', 'Dirty stain', 'Contamination & fly yarn', 'Others'];
const PRINTING = ['Placement out', 'Colour shade', 'Print missing', 'Smudge / spread', 'Poor curing / crack', 'Pinhole', 'Registration out', 'Size mistake', 'Dirty spot', 'Fabric damage', 'Part shading', 'Others'];
const EMBROIDERY = ['Placement out', 'Thread break', 'Loose thread', 'Colour mistake', 'Gap / density', 'Puckering', 'Backing problem', 'Sequin missing', 'Needle hole', 'Dirty spot', 'Fabric damage', 'Others'];
const PACKING = ['Wrong assortment', 'Short or excess pcs', 'Label / barcode mistake', 'Hang tag / price tag mistake', 'Folding problem', 'Polybag problem', 'Carton problem', 'Dirty spot', 'Others'];

type StageRule = { name: string; roles: string[]; unit: 'pcs' | 'kg'; defects: string[]; /** needs a sewing line */ line?: boolean; /** passes or fails by AQL */ limit?: boolean };
export const STAGES: Record<Stage, StageRule> = {
  FABRIC: { name: 'Fabric inspection', roles: ['FABRIC_FINISHING'], unit: 'kg', defects: FABRIC },
  CUT_PANEL: { name: 'Cutting end line', roles: ['CUTTING_QC'], unit: 'pcs', defects: PANEL },
  CUT_FEEDBACK: { name: 'Cutting faults found in sewing', roles: ['CUTTING_QC', 'SEWING_QC'], unit: 'pcs', defects: FEEDBACK, line: true },
  PRINT: { name: 'Print end line', roles: ['PRINT_QC'], unit: 'pcs', defects: PRINTING },
  EMB: { name: 'Embroidery end line', roles: ['PRINT_QC'], unit: 'pcs', defects: EMBROIDERY },
  PRINT_IN_LINE: { name: 'Print in line', roles: ['PRINT_QC'], unit: 'pcs', defects: PRINTING },
  PRINT_AUDIT: { name: 'Print audit', roles: ['PRINT_QC'], unit: 'pcs', defects: PRINTING, limit: true },
  EMB_IN_LINE: { name: 'Embroidery in line', roles: ['PRINT_QC'], unit: 'pcs', defects: EMBROIDERY },
  EMB_AUDIT: { name: 'Embroidery audit', roles: ['PRINT_QC'], unit: 'pcs', defects: EMBROIDERY, limit: true },
  BUYER_IN_LINE: { name: 'In line by buyer', roles: ['SEWING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS, line: true },
  LINE_AUDIT: { name: 'Line audit (OQL)', roles: ['SEWING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS, line: true, limit: true },
  SEW_EARLY: { name: 'Sewing early audit', roles: ['SEWING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS, line: true, limit: true },
  FIN_EARLY: { name: 'Finishing early audit', roles: ['FINISHING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS, limit: true },
  PACKING: { name: 'Packing check', roles: ['FINISHING_QC'], unit: 'pcs', defects: PACKING },
  FINISHING: { name: 'Finishing check', roles: ['FINISHING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS },
  PRE_FINAL: { name: 'Pre-final inspection', roles: ['FINISHING_QC'], unit: 'pcs', defects: GARMENT_DEFECTS, limit: true },
};
export const STAGE_IDS = Object.keys(STAGES) as Stage[];

export type SectionInput = { stage: Stage; checkedQty: number; defectiveQty: number; defects: { name: string; qty: number }[]; lotQty?: number; rectifiedQty?: number; result?: string; remarks?: string };
/**
 * Normal inspection, single sample: pieces inspected and the most defective ones a passed lot may have. The line audit goes by AQL 1.5, as in NFL Live;
 * the pre-final and the final inspection by AQL 2.5, the factory's own table (OQL Goal 2026-2027: 80 → 5, 125 → 7, 200 → 10).
 * The web shows the same (apps/web/lib/floor-entry.ts).
 */
const AQL: Record<'1.5' | '2.5', [sample: number, most: number][]> = {
  '1.5': [[8, 0], [32, 1], [50, 2], [80, 3], [125, 5], [200, 7], [315, 10], [500, 14], [800, 21]],
  '2.5': [[5, 0], [20, 1], [32, 2], [50, 3], [80, 5], [125, 7], [200, 10], [315, 14], [500, 21]],
};
export type AqlLevel = keyof typeof AQL;
export const mostDefective = (sample: number, level: AqlLevel = '1.5') => AQL[level].reduce((a, [size, most]) => (sample >= size ? most : a), 0);
export const lotResult = (checked: number, defective: number, level: AqlLevel = '1.5') => (defective <= mostDefective(checked, level) ? ('PASS' as const) : ('FAIL' as const));
/** AQL decides an audit; the auditor can still fail one that passes by it. A fabric inspection is decided by the inspector. */
export function resultOf(c: SectionInput): 'PASS' | 'FAIL' | 'HOLD' | null {
  if (STAGES[c.stage].limit) return c.result === 'FAIL' ? 'FAIL' : lotResult(c.checkedQty, c.defectiveQty, c.stage === 'LINE_AUDIT' ? '1.5' : '2.5');
  return c.stage === 'FABRIC' ? (c.result as 'PASS' | 'FAIL' | 'HOLD') || null : null;
}
/** Error text when the check cannot be right, or null. */
export function sectionProblem(c: SectionInput): string | null {
  const s = STAGES[c.stage], total = c.defects.reduce((a, d) => a + d.qty, 0);
  if (!(c.checkedQty > 0)) return 'Write the checked quantity';
  if (s.unit === 'pcs' && [c.checkedQty, c.defectiveQty, c.lotQty ?? 0].some((q) => !Number.isInteger(q))) return 'Pieces must be a whole number';
  if (c.defectiveQty > c.checkedQty) return `Defective ${s.unit === 'kg' ? 'kg' : 'pieces'} cannot be more than checked`;
  if (s.unit === 'pcs' && total < c.defectiveQty) return 'Every defective piece needs at least one defect';
  if (total > 0 && !c.defectiveQty) return `Write how many ${s.unit === 'kg' ? 'kg' : 'pieces'} are defective`;
  if (s.unit === 'pcs' && c.lotQty && c.lotQty < c.checkedQty) return 'Checked pieces cannot be more than the lot';
  if (c.rectifiedQty && c.rectifiedQty > total) return 'Rectified cannot be more than the defects';
  if (c.stage === 'FABRIC' && !c.result) return 'Select pass, hold or fail';
  if (c.stage === 'FABRIC' && c.result !== 'PASS' && !total && !c.remarks?.trim()) return 'Write the reason in the remarks';
  if (s.limit && c.result === 'FAIL' && resultOf({ ...c, result: undefined }) === 'PASS' && !c.remarks?.trim()) return 'Write in the remarks why it fails';
  return null;
}

/** One group of checks: the same day, kind, job, colour, line and place. */
export type Sum = {
  date: string; kind: Kind; styleId: string | null; jobCode?: string; buyerText?: string; color: string | null; lineId: string | null; lineName: string | null; place: string | null;
  checks: number; checked: number; defective: number; total: number; defects: Record<string, number>; lot: number; passed: number; failed: number; held: number; rectified: number; pointsKg: number;
  /** checked and defects of each production hour, for the first and the last hour */
  hours: Record<string, [number, number]>;
};
export type One = Pick<Sum, 'date' | 'kind' | 'styleId' | 'jobCode' | 'buyerText' | 'color' | 'lineId' | 'lineName' | 'place'> & { checked: number; defective: number; total: number; defects: { name: string; qty: number }[]; lot?: number | null; result?: string | null; rectified?: number | null; points?: number | null; hour?: number | null };
const r2 = (v: number) => Math.round(v * 100) / 100;
/** Adds single checks up, so that a month of hourly checks stays small. Nothing is divided here. */
export function sumChecks(rows: One[]): Sum[] {
  const m = new Map<string, Sum>();
  for (const r of rows) {
    const k = [r.date, r.kind, r.styleId || r.jobCode || '', (r.color || '').toLowerCase(), r.lineId || '', (r.place || '').toLowerCase()].join('|');
    let s = m.get(k);
    if (!s) m.set(k, (s = { date: r.date, kind: r.kind, styleId: r.styleId, jobCode: r.jobCode, buyerText: r.buyerText, color: r.color, lineId: r.lineId, lineName: r.lineName, place: r.place, checks: 0, checked: 0, defective: 0, total: 0, defects: {}, lot: 0, passed: 0, failed: 0, held: 0, rectified: 0, pointsKg: 0, hours: {} }));
    s.checks++; s.checked = r2(s.checked + r.checked); s.defective = r2(s.defective + r.defective); s.total += r.total; s.lot += r.lot || 0; s.rectified += r.rectified || 0; s.pointsKg = r2(s.pointsKg + (r.points || 0) * r.checked);
    if (r.result === 'PASS') s.passed++; else if (r.result === 'HOLD') s.held++; else if (r.result) s.failed++;
    for (const d of r.defects) s.defects[d.name] = (s.defects[d.name] || 0) + d.qty;
    if (r.hour) { const h = s.hours[r.hour] || [0, 0]; s.hours[r.hour] = [h[0] + r.checked, h[1] + r.total]; }
  }
  return [...m.values()];
}

/** What the lines write in NFL Live beside the counts: the operators whose work had defects, and the pieces sent to repair and spot wash and back. */
export function lineFindings(entries: unknown[]) {
  const by = new Map<string, { name: string; process: string; defects: number; types: Set<string> }>(), repair = { sent: 0, back: 0, spotSent: 0, spotBack: 0 }, q = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  for (const e of entries as any[]) {
    const c = e?.inline || e; repair.sent += q(e?.defectSent); repair.back += q(e?.defectReceived); repair.spotSent += q(e?.spotSent); repair.spotBack += q(e?.spotReceived);
    for (const o of Array.isArray(c?.defectiveOperators) ? c.defectiveOperators : []) {
      const name = String(o?.name || '').trim(), process = String(o?.process || '').trim(), k = `${name}|${process}`.toUpperCase(); if (!name || !q(o.defects)) continue;
      const r = by.get(k) || { name, process, defects: 0, types: new Set<string>() }; by.set(k, r); r.defects += q(o.defects); if (o.defectType) r.types.add(String(o.defectType));
    }
  }
  return { operators: [...by.values()].map((r) => ({ ...r, types: [...r.types].join(', ') })).sort((a, b) => b.defects - a.defects || a.name.localeCompare(b.name)).slice(0, 10), repair };
}
