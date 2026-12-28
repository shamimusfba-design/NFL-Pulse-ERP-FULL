/** Kg and pieces of a sample by colour (pure rules): what sample knitting and sample dyeing enter is what the sample section follows. Covered by sample-qty.rules.spec.ts. */
import { isDate, type RoomStep } from '../samples/schedule.rules';

export const QTY_KINDS = ['KNIT', 'GREY', 'DYE', 'DELIVER', 'CUT'] as const;
export type QtyKind = (typeof QTY_KINDS)[number];
/** Who enters what. The sample section may enter all of it: it follows the sample from the fabric to the courier. */
export const QTY_ROLES: Record<QtyKind, string[]> = { KNIT: ['KNITTING', 'KNIT_PLANNER', 'KNIT_REPORTER', 'KNIT_INCHARGE', 'SAMPLE'], GREY: ['KNITTING', 'KNIT_PLANNER', 'KNIT_REPORTER', 'KNIT_INCHARGE', 'DYEING', 'DYEING_PLANNER', 'SAMPLE'], DYE: ['DYEING', 'DYEING_PLANNER', 'FABRIC_FINISHING', 'SAMPLE'], DELIVER: ['DYEING', 'DYEING_PLANNER', 'FABRIC_FINISHING', 'SAMPLE'], CUT: ['SAMPLE'] };
/** The step that is finished once enough is made. */
export const QTY_STEP: Partial<Record<QtyKind, RoomStep>> = { KNIT: 'knit', DYE: 'dye', DELIVER: 'fabric', CUT: 'cut' };
export type Ledger = { key: string; finishKg: number | null; knitKg: number | null; knit: number; grey: number; dye: number; deliver: number; cut: number; priority: boolean };

/** What the sections write beside the figures, as in their sheets for bulk. */
export const INFO_KEYS = ['fabric', 'gsm', 'width', 'yarn', 'lot', 'machine', 'knitNote', 'dyeAt', 'batch', 'challan', 'dyeNote', 'knitStart', 'knitEnd', 'dyeStart', 'dyeEnd'] as const;
/** The T&A days a section wrote for its own work: why they cannot be right, or ''. */
export function daysProblem(info: Record<string, string>): string {
  for (const k of ['knit', 'dye']) { const s = info[`${k}Start`], e = info[`${k}End`]; if ((s && !isDate(s)) || (e && !isDate(e))) return 'A date is not valid'; if (s && e && e < s) return 'The T&A end is before its start'; }
  return '';
}
export function cleanInfo(had: unknown, raw: Record<string, unknown>): Record<string, string> {
  const out = { ...((had || {}) as Record<string, string>) };
  for (const k of INFO_KEYS) if (raw[k] !== undefined) { const v = String(raw[k] ?? '').trim().slice(0, 200); if (v) out[k] = v; else delete out[k]; }
  return out;
}

export const colourKey = (styleKey: string, kind: string, round: number, color: string) => [styleKey, kind, round > 1 ? `R${round}` : '', color.trim().toUpperCase().replace(/\s+/g, ' ')].join('#');
const kg = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; }, two = (v: number) => Math.round(v * 100) / 100;
/** Knit and finish kg of one colour from the order sheet (part, fabric, knit kg, dye kg), by its share of the pieces. */
export function needOfSheet(fabric: string[][] | null, qty: number, all: number): { knitKg: number | null; finishKg: number | null } {
  const sum = (i: number) => (Array.isArray(fabric) ? fabric.reduce((t, r) => t + kg(r?.[i]), 0) : 0), part = (v: number) => (v > 0 && all > 0 ? two((v * qty) / all) : null);
  return { knitKg: part(sum(2)), finishKg: part(sum(3)) };
}
/** What a kind is measured against. Not known: nobody can say that it is finished. */
export const needFor = (l: Pick<Ledger, 'finishKg' | 'knitKg'>, kind: QtyKind, pcs: number) => (kind === 'KNIT' || kind === 'GREY' ? l.knitKg : kind === 'CUT' ? pcs : l.finishKg);
export const madeOf = (l: Ledger, kind: QtyKind) => ({ KNIT: l.knit, GREY: l.grey, DYE: l.dye, DELIVER: l.deliver, CUT: l.cut })[kind];
/** `share`: the part of the need that counts as all of it, for kg. Pieces are counted one by one. */
export const enough = (l: Ledger, kind: QtyKind, pcs: number, share: number) => { const need = needFor(l, kind, pcs); return !!need && madeOf(l, kind) >= need * (kind === 'CUT' ? 1 : share); };
/** Why a day's figure cannot be right, or ''. `rest`: what the other days hold. */
export function qtyProblem(kind: QtyKind, qty: number, rest: number, l: Ledger): string {
  if (!(qty >= 0) || qty > 100_000) return 'the quantity is not valid';
  if (kind === 'CUT' && !Number.isInteger(qty)) return 'pieces are whole numbers';
  if (kind === 'GREY' && qty > 0 && qty + rest > l.knit) return 'more is delivered than knitted';
  if (kind === 'KNIT' && qty + rest < l.grey) return 'more is delivered already';
  if (kind === 'DELIVER' && qty > 0 && qty + rest > l.dye) return 'more is delivered than dyed';
  if (kind === 'DYE' && qty + rest < l.deliver) return 'more is delivered already';
  return '';
}
