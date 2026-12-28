/**
 * Sample stage rules (pure functions): tech pack → design → proto → salesman sample → buyer's decision → PO → fit sample → PP sample.
 * A style has only the samples its buyer asks for (told on 2026-12-27): the fit sample comes after the PO, and a style may need only one of fit and PP.
 * Told by the factory on 2026-12-24. Covered by sample.rules.spec.ts.
 */
export type SampleKind = 'Proto' | 'SMS' | 'Fit' | 'PP';
export const KIND_LABEL: Record<SampleKind, string> = { Proto: 'Proto', SMS: 'SMS', Fit: 'Fit', PP: 'PP' };
/** The samples a style can be given, apart from the PP sample, which belongs to the job. */
export const ROUND_KINDS: SampleKind[] = ['Proto', 'SMS', 'Fit'];
/** ASSUMPTION: every buyer starts with both samples; each style can drop one when it is entered. */
export const DEFAULT_ROUNDS: SampleKind[] = ['Proto', 'SMS'];

export type SampleStage = 'DESIGN' | 'PROTO' | 'SALESMAN' | 'DECISION' | 'WAITING_PO' | 'FIT_SAMPLE' | 'PP_SAMPLE' | 'APPROVED' | 'DROPPED';
/** Where the current sample is: not ordered, with Sample Planning, returned, in the sample room, with the buyer, to be made again. */
export type SampleState = 'TO_ORDER' | 'PLANNING' | 'RETURNED' | 'MAKING' | 'WITH_BUYER' | 'REVISE' | 'APPROVED';
export type Sheet = { sampleType: string; round: number; status: string; sentAt?: Date | string | null; result?: string | null };
export type Dev = { rounds: string[]; designDoneAt?: Date | string | null; decision?: string | null; styleId?: string | null; ppDone?: boolean; sheets: Sheet[] };

/** One sample can be two at once: "Fit + PP" is made, sent and answered together. */
export const isKind = (s: Pick<Sheet, 'sampleType'>, kind: SampleKind) => s.sampleType.split(' + ').includes(kind);
export const latest = <S extends Sheet>(sheets: S[], kind: SampleKind): S | null => sheets.filter((s) => isKind(s, kind)).sort((a, b) => b.round - a.round)[0] || null;

export function sheetState(s: Sheet | null): SampleState {
  if (!s) return 'TO_ORDER';
  if (s.result === 'APPROVED') return 'APPROVED';
  if (s.result === 'REVISE') return 'REVISE';
  if (s.sentAt) return 'WITH_BUYER';
  if (s.status === 'RETURNED') return 'RETURNED';
  return s.status === 'APPROVED' ? 'MAKING' : 'PLANNING';
}

export function sampleStage(d: Dev): SampleStage {
  if (d.decision === 'DROP') return 'DROPPED';
  if (d.styleId) {
    const pp = sheetState(latest(d.sheets, 'PP')) === 'APPROVED';
    // The fit sample comes before the PP sample. A PP sample the buyer approved ends the stage.
    if (!pp && d.rounds.includes('Fit') && sheetState(latest(d.sheets, 'Fit')) !== 'APPROVED') return 'FIT_SAMPLE';
    return d.ppDone || pp ? 'APPROVED' : 'PP_SAMPLE';
  }
  if (d.decision === 'ORDER') return 'WAITING_PO';
  if (!d.designDoneAt) return 'DESIGN';
  if (d.rounds.includes('Proto') && sheetState(latest(d.sheets, 'Proto')) !== 'APPROVED') return 'PROTO';
  // The buyer answers a salesman sample with the order decision itself, so sending it is enough.
  if (d.rounds.includes('SMS') && !['WITH_BUYER', 'APPROVED'].includes(sheetState(latest(d.sheets, 'SMS')))) return 'SALESMAN';
  return 'DECISION';
}
export const STAGE_KIND: Partial<Record<SampleStage, SampleKind>> = { PROTO: 'Proto', SALESMAN: 'SMS', FIT_SAMPLE: 'Fit', PP_SAMPLE: 'PP' };

/** The sample the stage works on, and its state. */
export function current<S extends Sheet>(d: Omit<Dev, 'sheets'> & { sheets: S[] }) {
  const stage = sampleStage(d), kind = STAGE_KIND[stage] || null, sheet = kind ? latest(d.sheets, kind) : null;
  return { stage, kind, sheet, state: kind ? sheetState(sheet) : null };
}

/** Why a sample order of this kind cannot be made now, or null when it can. */
export function orderBlocked(d: Dev, kind: SampleKind): string | null {
  const c = current(d);
  if (c.stage === 'DROPPED') return 'The buyer dropped this style';
  if ((kind === 'PP' || kind === 'Fit') && !d.styleId) return `The ${KIND_LABEL[kind]} sample is made after the PO is entered`;
  if (c.stage === 'DESIGN') return 'Finish the design first';
  // The buyer may ask for the salesman sample again until the decision is made.
  if (kind === 'SMS' && c.stage === 'DECISION' && sheetState(latest(d.sheets, 'SMS')) === 'WITH_BUYER') return null;
  if (c.kind !== kind) return `The ${KIND_LABEL[kind]} sample is not due now`;
  return c.state === 'TO_ORDER' || c.state === 'REVISE' ? null : `The ${KIND_LABEL[kind]} sample is already ordered`;
}

export type Back = 'DECISION' | 'RESULT' | 'SENT' | 'DATES' | 'ORDER' | 'DESIGN';
/** The last thing saved for this style, which can be taken back when it was a mistake. Older steps come after it is taken back. */
export function lastStep<S extends Sheet>(d: Omit<Dev, 'sheets'> & { /** oldest first */ sheets: S[] }): { what: Back; sheet: S | null } | null {
  if (!d.styleId && d.decision) return { what: 'DECISION', sheet: null };
  const sheet = d.sheets.filter((s) => !d.styleId || isKind(s, 'PP') || isKind(s, 'Fit')).at(-1) || null;
  if (sheet) return { what: sheet.result ? 'RESULT' : sheet.sentAt ? 'SENT' : sheet.status === 'APPROVED' ? 'DATES' : 'ORDER', sheet };
  return !d.styleId && d.designDoneAt ? { what: 'DESIGN', sheet: null } : null;
}

/** The same buyer under the names used in orders: "BS-ONS", "ONS" and "ONLY & SONS" are one. */
const ALIAS: Record<string, string> = { ONL: 'ONLY', ONS: 'ONLYSONS', NMT: 'NAMEIT' };
export function buyerKey(name: string) {
  const k = String(name || '').toUpperCase().replace(/^(BS|GBX|UTG)\s*-\s*/, '').replace(/[^A-Z0-9]/g, '');
  return ALIAS[k] || k;
}
