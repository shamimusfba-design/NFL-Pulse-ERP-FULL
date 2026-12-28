/**
 * Sample T&A (pure rules): days of every section, counted back from the delivery date of the sample.
 * The days are the medians of the sample section's own monthly reports (October 2026 and January 2027, 1,763 lines):
 * order sheet to dyeing close, dyeing close to sewing start for solid and for printed samples, sewing start to sewing close.
 * ASSUMPTION: the reports give one figure for knitting and dyeing together; it is split in half here. AOP is the bulk figure, embroidery the one of print.
 * Sample Planning and Central Planning change them on the page. Covered by sample-lead.rules.spec.ts.
 */
export const SECTIONS = ['Knitting', 'Dyeing', 'AOP', 'Cutting', 'Print', 'Embroidery', 'Sewing'] as const;
export type Section = (typeof SECTIONS)[number];
export const LEAD_GROUPS = ['SMS', 'PP', 'DEV', 'OTHER'] as const;
export type LeadGroup = (typeof LEAD_GROUPS)[number];
export type SampleLead = Record<LeadGroup, Record<Section, number>>;
export const DEFAULT_SAMPLE_LEAD: SampleLead = {
  SMS: { Knitting: 11, Dyeing: 12, AOP: 7, Cutting: 3, Print: 4, Embroidery: 4, Sewing: 6 },
  PP: { Knitting: 8, Dyeing: 9, AOP: 7, Cutting: 4, Print: 2, Embroidery: 2, Sewing: 3 },
  DEV: { Knitting: 7, Dyeing: 7, AOP: 7, Cutting: 2, Print: 2, Embroidery: 2, Sewing: 3 },
  OTHER: { Knitting: 11, Dyeing: 12, AOP: 7, Cutting: 2, Print: 4, Embroidery: 4, Sewing: 3 },
};
export const SAMPLE_LEAD_KEY = 'SAMPLE_LEAD';
export const MOST_DAYS = 90;
/** The saved table; what is missing or cannot be right keeps the first figure. */
export function cleanSampleLead(raw: unknown): SampleLead {
  const r = (raw || {}) as Record<string, Record<string, unknown>>, out = structuredClone(DEFAULT_SAMPLE_LEAD);
  for (const g of LEAD_GROUPS) for (const s of SECTIONS) { const v = r[g]?.[s]; if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MOST_DAYS) out[g][s] = v; }
  return out;
}

export type Span = { s: string; e: string };
export type Tna = Partial<Record<Section, Span>>;
/** plan: what the sample section's report already says. Its days are kept and only the sections it is silent about are filled in. */
export type TnaAsk = { group: LeadGroup; /** first day the work can begin */ from: string; /** day of the sample order: no section starts before it */ ordered?: string | null; due: string; print: boolean; emb?: boolean; aop: boolean; plan?: { dyeClose?: string | null; sewStart?: string | null; sewClose?: string | null } };
const at = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** The sections of one stretch, the last one ending on `end`. Pressed evenly when there are fewer days than they need. */
function stretch(list: Section[], lead: Record<Section, number>, end: string, from: string | null): { tna: Tna; missing: number } {
  const need = list.reduce((n, s) => n + lead[s], 0), room = from ? Math.max(0, days(from, end)) : need, k = need > room && need ? room / need : 1, tna: Tna = {};
  let left = need;
  for (const s of [...list].reverse()) { const e = at(end, -Math.round((need - left) * k)); left -= lead[s]; tna[s] = { s: at(end, -Math.round((need - left) * k)), e }; }
  return { tna, missing: Math.max(0, need - room) };
}
export function autoTna(ask: TnaAsk, table: SampleLead): { tna: Tna; /** days short of what the sections need */ missing: number } {
  const lead = table[ask.group], fabric: Section[] = ['Knitting', 'Dyeing', ...(ask.aop ? ['AOP' as const] : [])], make: Section[] = ['Cutting', ...(ask.print ? ['Print' as const] : []), ...(ask.emb ? ['Embroidery' as const] : [])], p = ask.plan;
  if (p?.dyeClose && p.sewStart && p.sewClose && p.dyeClose <= p.sewStart && p.sewStart <= p.sewClose) {
    const cloth = stretch(fabric, lead, p.dyeClose, ask.ordered || null);
    return { tna: { ...cloth.tna, ...stretch(make, lead, p.sewStart, p.dyeClose).tna, Sewing: { s: p.sewStart, e: p.sewClose } }, missing: cloth.missing };
  }
  return stretch([...fabric, ...make, 'Sewing'], lead, ask.due, ask.from);
}
/** What is wrong with a T&A before it is approved, or ''. */
export function tnaProblem(tna: Record<string, Partial<Span> | undefined>, due: string): string {
  let last = '';
  const together = (a: string, b: string) => a === 'Print' && b === 'Embroidery'; // some colours go to print, others to embroidery
  for (const k of Object.keys(tna)) if (!(SECTIONS as readonly string[]).includes(k)) return `Unknown activity ${k}`;
  for (const k of SECTIONS) {
    const x = tna[k]; if (!x) continue;
    if (!x.s || !x.e || Number.isNaN(Date.parse(x.s)) || Number.isNaN(Date.parse(x.e))) return `${k}: give the start and the end`;
    if (x.e < x.s) return `${k}: the end is before the start`;
    if (last && !together(last, k) && x.e < tna[last]!.e!) return `${k} ends before ${last}`;
    if (!last || x.e >= tna[last]!.e!) last = k;
  }
  if (!tna.Sewing) return 'Sewing start and end are required, end on or after start';
  return tna.Sewing.e! > due ? 'Sewing ends after the delivery date' : '';
}

/** A section reads its sample work order and accepts it, or sends it back to Planning with the reason. */
export type Answer = { status: 'ACCEPTED' | 'RETURNED'; at: string; by: string | null; note?: string };
export type Answers = Partial<Record<Section, Answer>>;
/** Who answers for a section: each for its own work, the sample section for its cutting and sewing (told on 2026-12-28). */
export const SECTION_ROLES: Record<Section, string[]> = { Knitting: ['KNITTING', 'KNIT_PLANNER', 'KNIT_INCHARGE'], Dyeing: ['DYEING', 'DYEING_PLANNER'], AOP: ['DYEING', 'DYEING_PLANNER'], Cutting: ['SAMPLE'], Print: ['PRINTING'], Embroidery: ['EMBROIDERY'], Sewing: ['SAMPLE'] };
export const sectionsFor = (roles: string[]): Section[] => SECTIONS.filter((s) => roles.some((r) => r === 'ADMIN' || SECTION_ROLES[s].includes(r)));
export type TnaState = '' | 'TO_APPROVE' | 'RETURNED' | 'WITH_SECTIONS' | 'ACCEPTED';
/** Where the T&A of a sample is. Approved long ago, before sections answered: nothing is asked any more once the sample is sewn. */
export function tnaState(x: { approved: boolean; tna: Tna | null; answers: Answers | null }): TnaState {
  if (!x.approved) return 'TO_APPROVE';
  const list = SECTIONS.filter((s) => x.tna?.[s]); if (!list.length) return 'ACCEPTED';
  if (list.some((s) => x.answers?.[s]?.status === 'RETURNED')) return 'RETURNED';
  return list.every((s) => x.answers?.[s]?.status === 'ACCEPTED') ? 'ACCEPTED' : 'WITH_SECTIONS';
}
/** New days ask a section again; a section whose days stay keeps its yes. */
export const keepAnswers = (was: Tna | null, now: Tna, answers: Answers | null): Answers => Object.fromEntries(SECTIONS.filter((s) => now[s] && answers?.[s]?.status === 'ACCEPTED' && was?.[s]?.s === now[s]!.s && was?.[s]?.e === now[s]!.e).map((s) => [s, answers![s]]));
