/** Garment quality rules (no database), so they can be unit-tested. DHU and OQL themselves are in production.rules.ts. */
export const QUALITY_DEFAULTS = {
  /** The factory's present limits: DHU must stay below, an audit passes at this OQL or less. */
  dhuLimit: 4, oqlLimit: 4.5,
  defects: ['Broken stitch', 'Skip stitch', 'Open seam', 'Uneven stitch', 'Down stitch', 'Puckering', 'Raw edge', 'Loose thread', 'Oil spot', 'Dirty spot', 'Hole', 'Shade variation', 'Measurement out', 'Label mistake', 'Print defect', 'Embroidery defect'],
};
export type CheckType = 'IN_LINE' | 'END_LINE' | 'AUDIT';
export type CheckInput = { checkType: string; checkedQty: number; defectiveQty: number; defects: { name: string; qty: number }[]; result?: string; remarks?: string; lotQty?: number };

export const withinOql = (c: { checkedQty: number; defectiveQty: number }, limit: number) => (c.defectiveQty / c.checkedQty) * 100 <= limit + 1e-9;

/** Error text when the check cannot be right, or null. */
export function checkProblem(c: CheckInput, oqlLimit: number): string | null {
  const total = c.defects.reduce((s, d) => s + d.qty, 0);
  if (c.defectiveQty > c.checkedQty) return 'Defective pieces cannot be more than checked pieces';
  if (total < c.defectiveQty) return 'Every defective piece needs at least one defect';
  if (total > 0 && c.defectiveQty === 0) return 'Write how many pieces are defective';
  if (c.checkType !== 'AUDIT') return null;
  if (c.lotQty && c.lotQty < c.checkedQty) return 'Audited pieces cannot be more than the lot';
  const within = withinOql(c, oqlLimit);
  if (c.result === 'PASS' && !within) return `OQL is above ${oqlLimit}%, so this audit cannot pass`;
  if (c.result === 'FAIL' && within && !c.remarks?.trim()) return 'Write in the remarks why the audit fails';
  return null;
}
/** The OQL decides. An audit within the limit can still be failed by the auditor, for example for a critical defect. */
export const auditResult = (c: CheckInput, oqlLimit: number): 'PASS' | 'FAIL' => (c.result === 'FAIL' || !withinOql(c, oqlLimit) ? 'FAIL' : 'PASS');

export type AuditRow = { styleId: string; color: string | null; result: string | null; checkDate: Date; createdAt: Date; releasedAt?: Date | null };
export type AuditState = 'PASSED' | 'RELEASED' | 'FAILED' | 'NONE';
/** Audits of each style, newest first. Cancelled audits must be left out before. */
export function auditStates<T extends AuditRow>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const r of [...rows].sort((a, b) => +b.checkDate - +a.checkDate || +b.createdAt - +a.createdAt)) map.set(r.styleId, [...(map.get(r.styleId) || []), r]);
  return map;
}
/** The newest audit that covers the colour. An audit without a colour covers all colours of the style. */
export function lastAudit<T extends AuditRow>(map: Map<string, T[]>, styleId: string, color: string) {
  return (map.get(styleId) || []).find((r) => !r.color || r.color.toLowerCase() === color.toLowerCase());
}
export function stateFor<T extends AuditRow>(map: Map<string, T[]>, styleId: string, color: string): AuditState {
  const a = lastAudit(map, styleId, color);
  return !a ? 'NONE' : a.result === 'PASS' ? 'PASSED' : a.releasedAt ? 'RELEASED' : 'FAILED';
}
