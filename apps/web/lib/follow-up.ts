/** Production and shipment follow-up: one line per job from fabric to shipment, against the date the factory now ships it. */
import { LIMIT } from './limits';
import { daysBetween, isLateStep, planSteps, PlanRow } from './planning';

export type ShipPlan = { date: string | null; reason: string; note: string; cancelled: boolean; by: string | null; on: string; changes: { date: string | null; reason: string; note: string; cancelled: boolean; by: string | null; on: string }[] };
export type FollowRow = PlanRow & { made: Record<string, number>; needs: { print: boolean; emb: boolean }; day: Record<string, number>; shipPlan: ShipPlan | null; lastShip: string | null };
export type FollowData = { today: string; date: string; reasons: string[]; can: boolean; jobs: FollowRow[] };
export type FollowState = 'CANCELLED' | 'SHIPPED' | 'PASSED' | 'SHORT' | 'MISS' | 'LATE' | 'OK' | 'NODATE';
export type StageCol = [process: string, name: string];
export const STAGE_COLS: StageCol[] = [['CUT', 'Cut'], ['PRINT_SEND', 'Print sent'], ['PRINT_RECEIVE', 'Print back'], ['EMB_SEND', 'Emb sent'], ['EMB_RECEIVE', 'Emb back'], ['INPUT', 'Input'], ['SEW', 'Sewn'], ['FINISH', 'Finished'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];

/** The date the factory works to: its own when it gave one, else the buyer's. */
export const shipOn = (j: FollowRow) => j.shipPlan?.date || j.ccd;
/** Days after the buyer's date. */
export const moved = (j: FollowRow) => (j.shipPlan?.date && j.ccd ? daysBetween(j.ccd, j.shipPlan.date) : 0);
/** Days that the plan runs past the date the factory works to. */
export const behind = (j: FollowRow) => (j.shipped ? 0 : Math.max(0, j.slip - moved(j)));
const goes = (j: FollowRow, p: string) => (p.startsWith('PRINT') ? j.needs.print : p.startsWith('EMB') ? j.needs.emb : true) || (j.made[p] || 0) > 0;
/** Pieces still to do at a stage. Null = the job does not have this stage. */
export const balanceAt = (j: FollowRow, p: string) => (!goes(j, p) ? null : j.shipped || j.shipPlan?.cancelled ? 0 : Math.max(0, j.orderQty - (j.made[p] || 0)));

export function followState(j: FollowRow, today: string): FollowState {
  if (j.shipPlan?.cancelled) return 'CANCELLED';
  if (j.shipped) return 'SHIPPED';
  const on = shipOn(j); if (!on) return 'NODATE';
  if (on < today) return j.ship > 0 ? 'SHORT' : 'PASSED';
  if (behind(j) > 0) return 'MISS';
  return planSteps(j).some((s) => isLateStep(s, today)) ? 'LATE' : 'OK';
}
const RANK: FollowState[] = ['PASSED', 'SHORT', 'MISS', 'LATE', 'OK', 'NODATE', 'SHIPPED', 'CANCELLED'];
/** Open work first by ship date; shipped and cancelled jobs last. */
export const inOrder = (l: FollowRow[], today: string) => { const closed = (j: FollowRow) => Number(RANK.indexOf(followState(j, today)) > 5); return [...l].sort((a, b) => closed(a) - closed(b) || (shipOn(a) || '9').localeCompare(shipOn(b) || '9')); };

/** The stage that holds a job: the first one that is not complete, with its balance. */
export function holdsAt(j: FollowRow): { name: string; left: number } | null {
  if (j.shipped || j.shipPlan?.cancelled) return null;
  // Cutting that is ahead of the fabric entries shows that the fabric is there and only not entered.
  const cutPct = j.orderQty ? (j.cut / j.orderQty) * 100 : 0;
  if (j.fabricRequired > 0 && (j.fabricPct || 0) < LIMIT.doneShare && cutPct <= (j.fabricPct || 0) + 5) return { name: 'Fabric', left: Math.max(0, Math.round(j.fabricRequired - j.fabricDelivered)) };
  for (const [p, name] of STAGE_COLS) { const left = balanceAt(j, p); if (left !== null && (j.made[p] || 0) < j.orderQty * (LIMIT.doneShare / 100)) return { name: HOLD[p] || name, left }; }
  return null;
}
const HOLD: Record<string, string> = { CUT: 'Cutting', PRINT_SEND: 'Printing', PRINT_RECEIVE: 'Printing', EMB_SEND: 'Embroidery', EMB_RECEIVE: 'Embroidery', INPUT: 'Sewing input', SEW: 'Sewing', FINISH: 'Finishing', PACK: 'Packing', SHIP: 'Shipment' };
