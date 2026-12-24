import { Process } from '../production/production.rules';
/**
 * Owner's view, pure rules (no database).
 * Orders say "46804 3rd", the fabric reports "BS-ONS 46804 3RD": both are job 46804, lot 3. The first lot is written with or without "1st".
 */
export function jobKey(raw: string | null | undefined) {
  const t = String(raw || '').trim().toLowerCase();
  const m = t.match(/(?:^|[^\d])(\d{4,6})(?!\d)(?:[\s-]*(\d{1,3})\s*(?:st|nd|rd|th)\b)?/);
  if (!m) return t.replace(/\s+/g, ' ');
  return m[2] && m[2] !== '1' ? `${m[1]}#${m[2]}` : m[1];
}

export type JobFigures = { orderQty: number; fabricRequired: number; fabricDelivered: number; fabricDyed: number } & Partial<Record<Process, number>>;
export type JobStage = 'SHIPPED' | 'PART_SHIPPED' | 'PACKING' | 'FINISHING' | 'SEWING' | 'CUTTING' | 'FABRIC_READY' | 'DYEING' | 'NOT_STARTED';
/** The furthest step the job has reached, from the entries. */
export function jobStage(j: JobFigures): JobStage {
  const v = (p: Process) => j[p] || 0;
  if (v('SHIP') > 0) return j.orderQty > 0 && v('SHIP') >= j.orderQty ? 'SHIPPED' : 'PART_SHIPPED';
  if (v('PACK') > 0) return 'PACKING';
  if (v('FINISH') > 0) return 'FINISHING';
  if (v('SEW') > 0 || v('INPUT') > 0) return 'SEWING';
  if (v('CUT') > 0) return 'CUTTING';
  if (j.fabricRequired > 0 && j.fabricDelivered >= j.fabricRequired * 0.98) return 'FABRIC_READY';
  if (j.fabricDyed > 0 || j.fabricDelivered > 0) return 'DYEING';
  return 'NOT_STARTED';
}
/** Days to the cargo closing date; negative = passed. null = no date. */
export const daysTo = (ccd: string | null, today: string) => (ccd ? Math.round((Date.parse(ccd) - Date.parse(today)) / 864e5) : null);
/** Who sees the company-wide dashboard; the menu uses the same list. ADMIN always can. */
export const MANAGEMENT_ROLES = ['MANAGEMENT', 'DIRECTOR', 'OWNER', 'MANAGEMENT_HEAD'];
