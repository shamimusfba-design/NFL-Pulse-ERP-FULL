/**
 * How many days every section needs, for the T&A that is counted back from the ship date. Pure rules, no database.
 * The figures are the medians of the factory's own T&A plans of January to December 2026 (4,867 jobs) and, for brush, peach and AOP,
 * the send and receive dates of the fabric reports. `normal` is what is planned when there is time, `shortest` how far a step may be
 * pressed when the ship date is near (about the quickest tenth of the same jobs). Planning changes them on the T&A page.
 */
export const KG_BANDS = [500, 1000, 2000, 5000, 10000], QTY_BANDS = [3000, 5000, 10000, 15000, 30000];
type Basis = 'kg' | 'qty' | 'one';
/** wait: days from the end of one step to the start of the next, 0 = the same day, minus = they overlap. Otherwise the days the step itself takes. */
export type LeadRow = { key: string; group: string; label: string; basis: Basis; wait?: boolean; normal: number[]; shortest: number[]; jobs?: number };
const row = (key: string, group: string, label: string, basis: Basis, normal: number[], shortest: number[], jobs?: number, wait = false): LeadRow => ({ key, group, label, basis, normal, shortest, ...(jobs ? { jobs } : {}), ...(wait ? { wait } : {}) });
const FAB = 'Fabric', PP = 'Before the PP meeting', GMT = 'Garment', SHIP = 'Finishing to ship date';
export const LEAD_ROWS: LeadRow[] = [
  row('yarnDyeing', FAB, 'Yarn dyeing', 'kg', [7, 8, 10, 11, 15, 15], [5, 6, 7, 7, 12, 13], 407),
  row('yarnToKnit', FAB, 'Yarn dyeing to knitting', 'one', [2], [0], 407, true),
  row('knitting', FAB, 'Knitting', 'kg', [6, 8, 10, 12, 15, 15], [5, 6, 7, 8, 9, 9], 4693),
  row('knitToDye', FAB, 'Knitting to dyeing', 'kg', [5, 5, 3, 2, -2, -3], [1, 1, 1, -2, -4, -5], 4685, true),
  row('dyeing', FAB, 'Dyeing', 'kg', [13, 14, 15, 16, 19, 20], [10, 11, 12, 12, 13, 14], 3145),
  row('dyeingYd', FAB, 'Dyeing, yarn dyed fabric', 'kg', [7, 9, 10, 10, 13, 13], [6, 6, 7, 7, 11, 11], 390),
  row('dyeToFinish', FAB, 'Dyeing to AOP, brush or peach', 'one', [2], [1], 627, true),
  row('aop', FAB, 'AOP', 'kg', [7, 9, 11, 12, 15, 17], [6, 6, 7, 10, 12, 13], 639),
  row('brush', FAB, 'Brush', 'one', [2], [1], 91),
  row('peach', FAB, 'Peach finish', 'one', [2], [1], 13),
  row('fabricToPp', PP, 'Fabric in house', 'one', [10], [7], 3153, true),
  row('trimsToPp', PP, 'Trims in house', 'one', [6], [4], 3178, true),
  row('fileToPp', PP, 'File handover', 'one', [6], [4], 3178, true),
  row('sizeSetToPp', PP, 'Size set', 'one', [3], [2], undefined, true),
  row('ppToCut', GMT, 'PP meeting to cutting', 'one', [2], [1], 3179, true),
  row('cutting', GMT, 'Cutting', 'qty', [2, 3, 4, 5, 7, 9], [1, 2, 3, 4, 5, 7], 4861),
  row('cutToPrint', GMT, 'Cutting to print or embroidery', 'qty', [2, 1, 0, 0, -1, -3], [1, 0, -1, -2, -3, -4], 2057, true),
  row('printing', GMT, 'Print', 'qty', [4, 5, 6, 7, 8, 11], [2, 3, 4, 5, 6, 8], 1418),
  row('printLabel', GMT, 'Print, neck or waist only', 'qty', [2, 3, 4, 5, 7, 8], [1, 2, 3, 4, 5, 7], 640),
  row('stone', GMT, 'Stone, bead or pearl', 'qty', [5, 6, 6, 12, 12, 12], [2, 3, 3, 4, 5, 6], 109),
  row('printToEmb', GMT, 'Print to embroidery', 'qty', [1, 0, 0, -2, -2, -2], [-1, -2, -3, -4, -4, -4], 279, true),
  row('embroidery', GMT, 'Embroidery', 'qty', [5, 6, 6, 8, 8, 12], [2, 3, 4, 5, 7, 9], 591),
  row('printToSew', GMT, 'Print or embroidery to sewing', 'qty', [3, 2, 2, 0, -1, -3], [1, 1, 0, -1, -2, -4], 2647, true),
  row('cutToSew', GMT, 'Cutting to sewing, plain', 'qty', [2, 2, 1, 0, -1, -2], [1, 0, 0, -1, -2, -3], 2447, true),
  row('sewing', GMT, 'Sewing', 'qty', [3, 5, 6, 8, 11, 15], [2, 3, 4, 5, 7, 11], 4861),
  row('sewToWash', GMT, 'Sewing to garment wash', 'one', [0], [-1], 95, true),
  row('garmentWash', GMT, 'Garment wash or dye', 'qty', [6, 6, 9, 11, 15, 15], [3, 3, 4, 6, 10, 11], 96),
  row('sewToFinish', SHIP, 'Last sewing to last finishing', 'one', [2], [1], 4859, true),
  row('finishToPre', SHIP, 'Finishing to pre-final', 'one', [2], [1], 4865, true),
  row('preToFinal', SHIP, 'Pre-final to final', 'one', [2], [1], 4861, true),
];
/** Spare days before ex-factory and days to the ship date differ by buyer. The first line whose words are in the buyer's name counts; the last is for all others. */
export type BuyerLead = { name: string; words: string; finalToEx: number; exToShip: number };
export const BUYER_LEADS: BuyerLead[] = [
  { name: 'Name It', words: 'name it, nameit, nmt', finalToEx: 9, exToShip: 2 }, { name: 'ONLY', words: 'only, onl, only play', finalToEx: 5, exToShip: 2 }, { name: 'Only & Sons', words: 'only & sons, ons', finalToEx: 5, exToShip: 2 },
  { name: 'UTG', words: 'utg', finalToEx: 4, exToShip: 2 }, { name: 'OVS', words: 'ovs', finalToEx: 3, exToShip: 0 }, { name: 'Other buyers', words: '', finalToEx: 2, exToShip: 0 },
];
/** Some fabrics and some prints need more days, some are made outside. `words` are looked for in the fabric or the print and embroidery text of the job. */
export type KindStep = 'knitting' | 'dyeing' | 'aop' | 'printing' | 'stone' | 'embroidery';
export type Kind = { name: string; words: string; step: KindStep; days: number; place: '' | 'IN' | 'OUT' };
const kind = (step: KindStep, name: string, words: string, days = 0, place: Kind['place'] = ''): Kind => ({ name, words, step, days, place });
export const KINDS: Kind[] = [
  kind('knitting', 'Rib', 'rib', 1), kind('knitting', 'Interlock', 'interlock', 3), kind('knitting', 'Pique, jacquard, seersucker, pointelle', 'pique, pk, jacquard, seersucker, pointelle, pointal, waffle', 2), kind('knitting', 'Viscose or modal', 'viscose, vis, modal', 2),
  kind('aop', 'All over print', 'aop, all over print'), kind('aop', 'Brush', 'brush'), kind('aop', 'Peach', 'peach'),
  kind('printing', 'Rubber', 'rubber, rub'), kind('printing', 'Pigment', 'pigment, pig'), kind('printing', 'Puff', 'puff'), kind('printing', 'Photo print', 'photo'), kind('printing', 'Foil', 'foil'), kind('printing', 'Flock', 'flock'), kind('printing', 'High density', 'hd, high density'), kind('printing', 'Glitter', 'glitter'), kind('printing', 'Heat press or heat seal', 'heat press, heat seal, heat transfer'),
  kind('stone', 'Stone, bead or pearl', 'stone, bead, beads, beading, pearl, pearls'),
  kind('embroidery', 'Embroidery', 'embroidery, emb'), kind('embroidery', 'Applique', 'applique'), kind('embroidery', 'Sequin', 'sequin, sequins'),
];
export type LeadTable = { /** the upper limit of each quantity range; what is more falls in the last one */ bands: { kg: number[]; qty: number[] }; days: Record<string, { normal: number[]; shortest: number[] }>; buyers: BuyerLead[]; kinds: Kind[] };
export const DEFAULT_LEAD: LeadTable = { bands: { kg: KG_BANDS, qty: QTY_BANDS }, days: Object.fromEntries(LEAD_ROWS.map((r) => [r.key, { normal: r.normal, shortest: r.shortest }])), buyers: BUYER_LEADS, kinds: KINDS };
/** The table in use now; the server reads it from the database before it makes a T&A. */
let use: LeadTable = DEFAULT_LEAD;
export const leadTable = () => use;
export function setLead(own: Partial<LeadTable> | null | undefined) { use = own ? { bands: own.bands || DEFAULT_LEAD.bands, days: { ...DEFAULT_LEAD.days, ...own.days }, buyers: own.buyers?.length ? own.buyers : DEFAULT_LEAD.buyers, kinds: own.kinds || DEFAULT_LEAD.kinds } : DEFAULT_LEAD; }

const band = (basis: Basis, v: number, t: LeadTable) => { if (basis === 'one') return 0; const i = t.bands[basis].findIndex((x) => v <= x); return i < 0 ? 5 : i; };
const BASIS = Object.fromEntries(LEAD_ROWS.map((r) => [r.key, r.basis])) as Record<string, Basis>;
/** [normal, shortest] days of one row for this order. */
export function daysOf(key: string, kg: number, qty: number, t = use): [number, number] { const i = band(BASIS[key], BASIS[key] === 'kg' ? kg : qty, t), d = t.days[key]; return [d.normal[i], Math.min(d.shortest[i], d.normal[i])]; }
const words = (list: string) => list.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
const safe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A word must stand alone: "rib" is not found in "stripe". */
export const says = (text: string, list: string) => words(list).some((w) => new RegExp(`(^|[^a-z])${safe(w)}($|[^a-z])`, 'i').test(text));
export const kindsOf = (step: KindStep, text: string, t = use) => t.kinds.filter((k) => k.step === step && says(text, k.words));
export const buyerLead = (buyer: string, t = use) => t.buyers.filter((b) => b.words && says(buyer, b.words)).sort((a, b) => Math.max(...words(b.words).filter((w) => says(buyer, w)).map((w) => w.length)) - Math.max(...words(a.words).filter((w) => says(buyer, w)).map((w) => w.length)))[0] || t.buyers.find((b) => !b.words) || BUYER_LEADS[BUYER_LEADS.length - 1];

const whole = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
/** Why a table cannot be saved, or null. */
export function leadProblem(t: LeadTable): string | null {
  for (const [k, name] of [['kg', 'Kg'], ['qty', 'Pieces']] as const) if (t.bands[k].length !== 5 || !t.bands[k].every((v, i, l) => whole(v, 1, 10_000_000) && (!i || v > l[i - 1]))) return `${name}: write five limits, each more than the one before`;
  for (const r of LEAD_ROWS) {
    const d = t.days?.[r.key], n = r.basis === 'one' ? 1 : 6, min = r.wait ? -30 : 1;
    if (!d || d.normal?.length !== n || d.shortest?.length !== n || ![...d.normal, ...d.shortest].every((v) => whole(v, min, 90))) return `${r.label}: write whole days, ${min} to 90`;
    if (d.shortest.some((v, i) => v > d.normal[i])) return `${r.label}: the shortest cannot be more than the normal days`;
  }
  // The owner's rule: no PP meeting without trims, and the fabric a week before it.
  if (t.days.trimsToPp.shortest[0] < 1) return 'Trims in house: at least 1 day before the PP meeting';
  if (t.days.fabricToPp.shortest[0] < 7) return 'Fabric in house: at least 7 days before the PP meeting';
  if (!Array.isArray(t.buyers) || !t.buyers.length || t.buyers.length > 60 || !t.buyers.every((b) => String(b.name || '').trim() && whole(b.finalToEx, 0, 60) && whole(b.exToShip, 0, 30))) return 'Buyers: write a name and whole days';
  if (!t.buyers.some((b) => !b.words)) return 'Buyers: one line must stay for all other buyers';
  if (!Array.isArray(t.kinds) || t.kinds.length > 200 || !t.kinds.every((k) => String(k.name || '').trim() && words(k.words || '').length && ['knitting', 'dyeing', 'aop', 'printing', 'stone', 'embroidery'].includes(k.step) && whole(k.days, 0, 60) && ['', 'IN', 'OUT'].includes(k.place))) return 'Fabric and print types: write a name, the words to look for and whole days';
  return null;
}
export function cleanLead(t: any): LeadTable {
  const text = (v: unknown) => String(v ?? '').trim().slice(0, 200);
  return {
    bands: { kg: [...(t?.bands?.kg || KG_BANDS)], qty: [...(t?.bands?.qty || QTY_BANDS)] },
    days: Object.fromEntries(LEAD_ROWS.map((r) => [r.key, { normal: [...(t?.days?.[r.key]?.normal || [])], shortest: [...(t?.days?.[r.key]?.shortest || [])] }])),
    buyers: (Array.isArray(t?.buyers) ? t.buyers : []).map((b: any) => ({ name: text(b.name), words: text(b.words), finalToEx: b.finalToEx, exToShip: b.exToShip })), kinds: (Array.isArray(t?.kinds) ? t.kinds : []).map((k: any) => ({ name: text(k.name), words: text(k.words), step: k.step, days: k.days, place: k.place || '' })),
  };
}
