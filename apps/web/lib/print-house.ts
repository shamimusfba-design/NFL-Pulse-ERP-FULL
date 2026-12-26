/** Printing inside the factory: panels, target and state. apps/api/src/production/print.rules.ts is the same file, a test compares them. */
export const IN_HOUSE = 'In-house';
/** Imported challans of the own print house may have no name. */
export const isInHouse = (party: string | null | undefined) => ['', 'INHOUSE'].includes(String(party || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
/** The place of a part that a supplier prints: its approvals are here, its pieces are in the challans. */
export const OUTSIDE = 'Outside';
export const PRINT_PLACES = ['Manual', 'Table', 'M/C-1', 'M/C-2', 'M/C-3'];

export type PrintSetup = { screens: number | null; strokes: number | null; cycles: number | null; bodySize: number | null; workers: number | null; sizeSets: number | null };
/** Seconds of one stroke and of laying one body, by body size 1, 2 and 3: the factory's own sheet. */
const STROKE = [1.25, 1.5, 1.75], LAY = [20, 28, 36];
/** Panels an hour: workers × 3600 ÷ (total cycle × stroke time + lay time + cycle time × 5 + 18 + 20). Null while something is missing. */
export function targetPerHour(p: PrintSetup, workers = p.workers) {
  if (!p.screens || !p.strokes || !workers) return null;
  const at = Math.min(3, Math.max(1, p.bodySize || 1)) - 1, cycle = p.screens * p.strokes, total = cycle * (p.cycles || 1);
  return Math.floor((workers * 3600) / (total * STROKE[at] + LAY[at] + cycle * 5 + 18 + 20));
}
/** Hours for these panels: panels ÷ target, and 3 minutes for every screen of every size set. */
export function hoursNeeded(p: PrintSetup, panels: number) {
  const target = targetPerHour(p); if (!target) return null;
  return panels > 0 ? Math.round((panels / target + ((p.sizeSets || 0) * (p.screens || 0) * 3) / 60) * 10) / 10 : 0;
}

export const isOutside = (p: { places?: string[] }) => !!p.places?.includes(OUTSIDE);
export type PartFigures = { perGarment: number; printed: number };
/** Garments that have every printed part: the part that is furthest behind decides. */
export const complete = (parts: PartFigures[]) => (parts.length ? Math.max(0, Math.min(...parts.map((p) => Math.floor(p.printed / Math.max(1, p.perGarment))))) : 0);

export type PrintState = 'APPROVAL' | 'WASH' | 'WASH_FAILED' | 'PANELS' | 'READY' | 'RUN' | 'DONE';
/** Washes that a strike-off has to stand. */
export const WASHES = 5;
/**
 * What a part waits for. `panels` = ordered, `came` = panels that cutting has given; for a part that is printed outside, what is sent and what is back.
 * Before the bulk approval stands the buyer's approval, then the wash test. The bulk approval settles both, unless the last wash test failed.
 */
export function printState(p: { panels: number; came: number; printed: number; reject: number; bulkOk: string | null; buyerOk: string | null; washPassed: boolean | null; places?: string[] }): PrintState {
  if (p.printed > 0 && p.printed + p.reject >= p.panels * 0.98) return 'DONE';
  if (p.printed > 0 || (isOutside(p) && p.came > 0)) return 'RUN';
  if (p.washPassed === false) return 'WASH_FAILED';
  if (!p.bulkOk) return p.buyerOk && !p.washPassed ? 'WASH' : 'APPROVAL';
  return p.came > 0 ? 'READY' : 'PANELS';
}
/** Panels of a part that can still be printed: what cutting gave, less what is printed or spoiled. */
export const toPrint = (p: { came: number; printed: number; reject: number }) => Math.max(0, p.came - p.printed - p.reject);
/** "M/C-2+1" of the factory's report is machine 2 and machine 1. */
export const placesOf = (text: string | null | undefined) => [...new Set(String(text || '').split('+').map((x) => x.trim()).filter(Boolean).map((x) => (/^\d+$/.test(x) ? `M/C-${x}` : x)))];
