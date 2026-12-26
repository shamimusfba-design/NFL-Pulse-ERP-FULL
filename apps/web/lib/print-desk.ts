import { group, sum } from './cutting';
import type { Placed } from './outside';
import { startTone } from './outside';
import { complete, hoursNeeded, isOutside, OUTSIDE, PrintSetup, PrintState, printState, toPrint } from './print-house';
import type { Tone } from './quality';
import { LIMIT } from './limits';

export type PrintPart = PrintSetup & { id: string; styleId: string; color: string; part: string; qty: number; perGarment: number; places: string[]; bulkOk: string | null; buyerOk: string | null; washOn: string | null; washPassed: boolean | null; washes: number | null; remarks: string | null; updatedByName: string | null; panels: number; came: number; back: number; printed: number; reject: number; last: string | null; target: number | null };
export type PrintRun = { id: string; programId: string; date: string; place: string; hour: number | null; workers: number | null; hours: number | null; target: number | null; qty: number; rejectQty: number; opening: boolean; remarks: string | null; reversalOfId: string | null; createdByName: string | null; reversed?: boolean };
export type PrintHouse = { today: string; from: string; to: string; places: string[]; canWork: boolean; canApprove: boolean; programs: PrintPart[]; runs: PrintRun[] };
export type PrintRow = Placed & PrintPart & { state: PrintState; left: number; hours: number | null; now: number };

/** A part with its job, what is left of the order and what can be printed now. */
export const printRows = (parts: PrintPart[], places: Map<string, Placed>): PrintRow[] => parts.flatMap((p) => { const j = places.get(p.styleId), state = printState(p), left = state === 'DONE' ? 0 : Math.max(0, p.panels - p.printed - p.reject); return j ? [{ ...j, ...p, state, left, hours: isOutside(p) ? null : hoursNeeded(p, left), now: state === 'DONE' || isOutside(p) ? 0 : toPrint(p) }] : []; });

/** Every table and machine: its production in the period against the target, and the work that is still planned for it. A part on two machines counts half for each. */
export function byPlace(places: string[], rows: PrintRow[], runs: PrintRun[]) {
  const made = group(runs, (r) => r.place), names = [...new Set([...places, ...rows.flatMap((r) => r.places), ...made.keys()])].filter((p) => p !== OUTSIDE);
  return names.map((place) => {
    const l = made.get(place) || [], own = rows.filter((r) => r.state !== 'DONE' && r.places.includes(place)), withTarget = l.filter((r) => r.target), target = sum(withTarget, (r) => r.target!), hours = own.filter((r) => r.hours !== null);
    const pct = target > 0 ? Math.round((sum(withTarget, (r) => r.qty) / target) * 100) : null, tone: Tone = pct === null ? '' : pct >= LIMIT.lineGreen ? 'done' : pct >= LIMIT.lineAmber ? 'mid' : 'due';
    return { place, printed: sum(l, (r) => r.qty), reject: sum(l, (r) => r.rejectQty), target, pct, tone, parts: own, left: Math.round(sum(own, (r) => r.left / r.places.length)), hours: hours.length ? Math.round(sum(hours, (r) => r.hours! / r.places.length) * 10) / 10 : null, unknown: own.length - hours.length };
  });
}
/** Garments with every part printed that the print house still holds of this colour. */
export const readyOf = (all: PrintRow[]) => { const parts = all.filter((p) => !isOutside(p)); return parts.length ? Math.max(0, Math.min(complete(parts), Math.floor(parts[0].came / parts[0].perGarment)) - parts[0].back) : 0; };
export const toHand = (rows: PrintRow[]) => [...group(rows.filter((r) => !isOutside(r)), (r) => `${r.styleId}|${r.color}`).values()].map((l) => ({ ...l[0], ready: readyOf(l) })).filter((r) => r.ready > 0);
export const waitsApproval = (r: PrintRow) => ['APPROVAL', 'WASH', 'WASH_FAILED'].includes(r.state) || (r.state === 'RUN' && !r.bulkOk);
/** Parts that wait for an approval or the wash test, the nearest sewing start first. */
export const approvals = (rows: PrintRow[], today: string) => rows.filter(waitsApproval).map((r) => ({ ...r, tone: startTone(r.sewingStart, today) })).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9'));
